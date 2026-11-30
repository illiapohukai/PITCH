#!/usr/bin/env node
/*
 * Focus Mode+ Pitch · live-presentation reliability tests (clicker, navigation, recovery, stress).
 *
 *   node tools/live-test.js           # full run, writes review/live-test-report.json
 *   node tools/live-test.js --quick   # skips the long stress and memory blocks
 *
 * Needs only Node and Playwright with Chromium. Serves the pitch folder on 127.0.0.1 and never
 * contacts any other host. What it checks:
 *   1. clicker matrix      every forward key alone (Space, Enter, →, ↓, PageDown, MediaTrackNext)
 *                          visits every beat exactly once and reaches the final CTA;
 *   2. backward matrix     every back key alone (←, ↑, PageUp, Backspace, Shift+Space,
 *                          MediaTrackPrevious) walks back through every beat to the standby;
 *   3. determinism         each beat reached forward (animated and settled), backward, by yo-yo
 *                          navigation and by deep link has the same DOM/Core fingerprint;
 *   4. mixed input         Space, →, PageDown, Enter, ↓ in turn behaves like a forward-only run;
 *   5. duplicates          double keydown, auto-repeat, held key, touch+key, click policy, rapid
 *                          input, focused buttons, utility keys, F5 / history keys;
 *   6. recovery            reload restores the settled beat, fresh open starts clean, resume=1,
 *                          reset=1 (and its removal from the URL), stale state, rehearsal clock;
 *   7. fullscreen, pause, hidden tab, reduced motion, mobile (DPR 3, touch), offline playback;
 *   8. stress + memory     100 forward/back operations, 20 full runs, 20 launch/result cycles,
 *                          pause/fullscreen loops; DOM nodes, listeners, animations, timeline
 *                          jobs, rAF chains, canvas backing and heap before/after;
 *   9. content audit       pilot QR inside the Core, no pilot percentages, no 20-user or 14-day limit;
 *  10. network            every request local; no review image loaded at runtime.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, ROOT } = require('./serve');

const QUICK = process.argv.includes('--quick');
const REPORT = path.join(ROOT, 'review', 'live-test-report.json');
const PORT = 4700 + Math.floor(Math.random() * 300);
const STEP = 300; // ms between presses (> the 260 ms input debounce)

const results = [];
const problems = [];
const requests = new Set();
let base = '';

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail === undefined ? null : detail });
  if (!ok) problems.push(name + (detail !== undefined ? ' · ' + JSON.stringify(detail).slice(0, 400) : ''));
  process.stdout.write((ok ? '  ok   ' : '  FAIL ') + name + '\n');
}

async function open(browser, opts) {
  opts = opts || {};
  const context = await browser.newContext(Object.assign({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }, opts.context || {}));
  await context.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
    const pending = new Set();
    window.requestAnimationFrame = function (cb) { const id = raf(function (t) { pending.delete(id); cb(t); }); pending.add(id); return id; };
    window.cancelAnimationFrame = function (id) { pending.delete(id); caf(id); };
    window.__rafPending = function () { return pending.size; };
  });
  const page = await context.newPage();
  page.__errors = [];
  page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /\[pitch/.test(m.text()))) page.__errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => page.__errors.push('pageerror: ' + e.message));
  page.on('request', r => { const u = r.url(); requests.add(u); });
  page.on('requestfailed', r => page.__errors.push('request failed: ' + r.url()));
  page.on('response', r => { if (r.status() >= 400) page.__errors.push('http ' + r.status() + ' ' + r.url()); });
  return { context, page };
}

async function go(page, query) {
  await page.goto(base + 'index.html' + (query || ''), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__pitchReady === true, null, { timeout: 10000 });
  await page.waitForTimeout(200);
}

const pos = page => page.evaluate(() => { const s = Pitch.controller.snapshot(); return s.sceneNumber + '.' + (s.beatId || 'standby'); });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function expected(page) {
  return page.evaluate(() => {
    const list = ['1.standby'];
    Pitch.controller.scenes().forEach(d => d.beats.forEach(b => list.push(d.number + '.' + b)));
    return list;
  });
}

async function settled(page, timeout) {
  await page.waitForFunction(() => !Pitch.controller.inspect().running, null, { timeout: timeout || 9000, polling: 100 });
}

/* DOM + Core fingerprint of the active scene: everything that defines its visual settled state. */
async function fingerprint(page) {
  return page.evaluate(() => {
    const C = Pitch.controller, s = C.snapshot(), info = C.inspect();
    const root = document.querySelector('.scene.is-active');
    const html = document.documentElement;
    const out = { id: s.sceneNumber + '.' + (s.beatId || 'standby'), tone: html.dataset.tone, letterbox: html.style.getPropertyValue('--letterbox').trim(), cls: '', els: [], cores: null, loop: false };
    if (!root) return out;
    out.cls = Array.from(root.classList).filter(c => !/^(is-active|is-mounted|blend-in|blend-out|is-instant|is-leaving)$/.test(c)).sort().join(' ');
    const n2 = v => String(Math.round(parseFloat(v) * 100) / 100);
    const nums = t => String(t).replace(/-?\d+(\.\d+)?(e-?\d+)?/g, m => n2(m));
    const all = root.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const animated = el.getAnimations ? el.getAnimations().some(a => typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation) : false;
      const cs = getComputedStyle(el);
      const row = [i, cs.display, cs.visibility, nums(cs.clipPath), nums(cs.strokeDashoffset), cs.color, cs.backgroundColor, nums(cs.rotate), nums(cs.getPropertyValue('--dm-r'))];
      if (!animated) row.push(n2(cs.opacity), nums(cs.transform), nums(cs.translate), nums(cs.scale));
      if (el.tagName.toLowerCase() === 'ellipse') ['cx', 'cy', 'rx', 'ry'].forEach(a => row.push(Math.round(parseFloat(el.getAttribute(a)) || 0)));
      if (!el.classList.contains('dm-digits')) {
        let own = '';
        el.childNodes.forEach(c => { if (c.nodeType === 3) own += c.textContent; });
        if (own.trim()) row.push(own.trim());
      }
      out.els.push(row.join('|'));
    }
    const cores = info.cores[s.sceneId];
    if (cores) out.cores = cores.map(c => {
      const f = c.fx;
      const visible = f.alpha > 0.01 && (f.core > 0.01 || f.orbit > 0.01 || f.seed > 0.01 || f.stars > 0.01);
      return visible ? ['core', 'g', 'detail', 'orbit', 'dust', 'stars', 'seed', 'alpha', 'shiftX', 'shiftY', 'shiftS', 'inflow'].map(k => k + '=' + n2(f[k])).join(',') : 'hidden';
    }).join(';');
    out.loop = Object.keys(info.timeline).some(k => k === s.sceneId + ':loop:frame');
    return out;
  });
}

function diffFp(a, b) {
  if (!a || !b) return 'missing';
  if (a.id !== b.id) return 'id ' + a.id + ' vs ' + b.id;
  for (const k of ['tone', 'letterbox', 'cls', 'cores', 'loop']) if (String(a[k]) !== String(b[k])) return k + ': ' + a[k] + ' ≠ ' + b[k];
  if (a.els.length !== b.els.length) return 'element count ' + a.els.length + ' vs ' + b.els.length;
  for (let i = 0; i < a.els.length; i++) if (a.els[i] !== b.els[i]) return 'element ' + a.els[i] + ' ≠ ' + b.els[i];
  return null;
}

async function synthKey(page, type, init) {
  await page.evaluate(([t, i]) => { window.dispatchEvent(new KeyboardEvent(t, Object.assign({ bubbles: true, cancelable: true }, i))); }, [type, init]);
}

async function metrics(page, cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  await wait(150);
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const dom = await cdp.send('Memory.getDOMCounters');
  const m = await page.evaluate(() => {
    let px = 0, n = 0;
    document.querySelectorAll('canvas').forEach(c => { n++; px += c.width * c.height; });
    const st = Pitch.timeline.stats();
    return { nodes: document.getElementsByTagName('*').length, animations: document.getAnimations().length, jobs: st.jobs, raf: window.__rafPending(), canvases: n, canvasMB: Math.round(px * 4 / 1048576 * 10) / 10, mounted: Pitch.controller.inspect().mounted };
  });
  return Object.assign(m, { heapMB: Math.round(heap.usedSize / 1048576 * 100) / 100, domNodes: dom.nodes, listeners: dom.jsEventListeners, documents: dom.documents });
}

(async () => {
  const srv = await serve(PORT);
  base = srv.base;
  const browser = await chromium.launch();
  const report = { date: new Date().toISOString(), chromium: browser.version(), sections: {} };
  try {
    const { context, page } = await open(browser);
    const cdp = await context.newCDPSession(page);
    await go(page, '?mode=live&reset=1');
    const EXP = await expected(page);
    const LAST = EXP.length - 1;
    report.beats = { total: LAST, states: EXP };
    console.log('Beats: ' + LAST + ' presses from standby to the final CTA');
    check('scene 2 has exactly one beat', EXP.filter(x => x.startsWith('2.')).length === 1, EXP.filter(x => x.startsWith('2.')));
    check('scene 3 has exactly two beats', EXP.filter(x => x.startsWith('3.')).length === 2, EXP.filter(x => x.startsWith('3.')));
    check('scene 7 has exactly one beat', EXP.filter(x => x.startsWith('7.')).length === 1, EXP.filter(x => x.startsWith('7.')));

    /* ------------------------------------------------------------ deep-link reference states */
    console.log('\n[determinism] reference fingerprints (deep links)');
    const deep = {};
    for (let i = 0; i <= LAST; i++) {
      const [sc, id] = EXP[i].split('.');
      const beat = id === 'standby' ? -1 : (await page.evaluate(([s, b]) => Pitch.controller.scenes()[s - 1].beats.indexOf(b), [Number(sc), id]));
      await go(page, '?mode=live&scene=' + sc + '&beat=' + beat);
      await wait(150);
      deep[EXP[i]] = await fingerprint(page);
    }
    check('deep links reach every state', Object.keys(deep).every(k => deep[k].id === k), Object.keys(deep).filter(k => deep[k].id !== k));

    /* ------------------------------------------------------------ 1. clicker matrix */
    console.log('\n[clicker] forward keys, one key per run');
    report.sections.forward = {};
    const forwardKeys = ['Space', 'Enter', 'ArrowRight', 'ArrowDown', 'PageDown', 'MediaTrackNext'];
    for (const key of forwardKeys) {
      await go(page, '?mode=live&reset=1');
      const h0 = await page.evaluate(() => history.length);
      const seq = [await pos(page)];
      for (let i = 0; i < LAST + 2; i++) {
        if (key === 'MediaTrackNext') { await synthKey(page, 'keydown', { key, code: key }); await synthKey(page, 'keyup', { key, code: key }); }
        else await page.keyboard.press(key);
        await wait(STEP);
        seq.push(await pos(page));
      }
      const got = seq.slice(0, LAST + 1);
      const env = await page.evaluate(() => ({ x: scrollX, y: scrollY, top: document.scrollingElement.scrollTop, h: history.length, href: location.href }));
      report.sections.forward[key] = { ok: JSON.stringify(got) === JSON.stringify(EXP), end: seq[seq.length - 1] };
      check('forward ' + key + ': every beat once, in order', JSON.stringify(got) === JSON.stringify(EXP), got.join(' '));
      check('forward ' + key + ': stays on the final CTA after the end', seq[LAST + 1] === EXP[LAST] && seq[LAST + 2] === EXP[LAST], seq.slice(LAST));
      check('forward ' + key + ': no scroll, no history navigation', env.x === 0 && env.y === 0 && env.top === 0 && env.h === h0 && !/reset=/.test(env.href), env);
    }

    /* ------------------------------------------------------------ 2. backward matrix */
    console.log('\n[clicker] back keys, one key per run (fingerprints compared with deep links)');
    report.sections.backward = {};
    const backKeys = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'Shift+Space', 'MediaTrackPrevious'];
    for (const key of backKeys) {
      await go(page, '?mode=live&scene=7&beat=0');
      const h0 = await page.evaluate(() => history.length);
      const seq = [await pos(page)];
      let firstDiff = null;
      for (let i = 0; i < LAST + 1; i++) {
        if (key === 'MediaTrackPrevious') { await synthKey(page, 'keydown', { key, code: key }); await synthKey(page, 'keyup', { key, code: key }); }
        else await page.keyboard.press(key);
        await wait(STEP);
        const p = await pos(page);
        seq.push(p);
        if (!firstDiff) { const d = diffFp(await fingerprint(page), deep[p]); if (d) firstDiff = p + ': ' + d; }
      }
      const want = EXP.slice().reverse();
      const env = await page.evaluate(() => ({ y: scrollY, h: history.length }));
      report.sections.backward[key] = { ok: JSON.stringify(seq.slice(0, LAST + 1)) === JSON.stringify(want), firstDiff };
      check('back ' + key + ': every beat once, in reverse', JSON.stringify(seq.slice(0, LAST + 1)) === JSON.stringify(want), seq.join(' '));
      check('back ' + key + ': stays at standby before the start', seq[LAST + 1] === '1.standby', seq[LAST + 1]);
      check('back ' + key + ': reconstructed states equal deep links', !firstDiff, firstDiff);
      check('back ' + key + ': no history navigation or scroll', env.y === 0 && env.h === h0, env);
    }

    /* ------------------------------------------------------------ 3. determinism: forward animated -> settled */
    console.log('\n[determinism] forward, waiting for every beat to finish on its own');
    {
      await go(page, '?mode=live&reset=1');
      let firstDiff = null;
      for (let i = 1; i <= LAST; i++) {
        await page.keyboard.press('PageDown');
        await settled(page, 10000);
        await wait(120);
        let d = diffFp(await fingerprint(page), deep[EXP[i]]);
        // The operator's one-shot success animation (a canvas-free sprite loop) may still be
        // finishing its last frames; it stops on its own and holds the same final frame.
        for (let k = 0; d && /^loop:/.test(d) && k < 12; k++) { await wait(250); d = diffFp(await fingerprint(page), deep[EXP[i]]); }
        if (d && !firstDiff) firstDiff = EXP[i] + ': ' + d;
      }
      check('animated beats settle exactly into their deep-link state', !firstDiff, firstDiff);
    }
    console.log('\n[determinism] yo-yo: back, forward, forward at every position (settled instantly)');
    {
      await go(page, '?mode=live&reset=1');
      await page.keyboard.press('Space'); await wait(STEP);
      let firstDiff = null, i = 1, ops = 0;
      while (i < LAST) {
        for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowRight']) {
          await page.keyboard.press(k); await wait(STEP); ops++;
          await page.evaluate(() => Pitch.controller.settle());
          const p = await pos(page);
          const d = diffFp(await fingerprint(page), deep[p]);
          if (d && !firstDiff) firstDiff = 'after ' + k + ' at ' + p + ': ' + d;
        }
        i++;
        const p = await pos(page);
        if (p !== EXP[i] && !firstDiff) firstDiff = 'position ' + p + ' expected ' + EXP[i];
      }
      check('back then forward again recreates every state (' + ops + ' operations)', !firstDiff, firstDiff);
    }

    /* ------------------------------------------------------------ 4. mixed input */
    console.log('\n[clicker] mixed forward keys');
    {
      await go(page, '?mode=live&reset=1');
      const keys = ['Space', 'ArrowRight', 'PageDown', 'Enter', 'ArrowDown'];
      const seq = [await pos(page)];
      for (let i = 0; i < LAST; i++) { await page.keyboard.press(keys[i % keys.length]); await wait(STEP); seq.push(await pos(page)); }
      check('mixed Space/→/PageDown/Enter/↓ equals a forward-only run', JSON.stringify(seq) === JSON.stringify(EXP), seq.join(' '));
    }

    /* ------------------------------------------------------------ 5. duplicates and input policy */
    console.log('\n[clicker] duplicate events, held keys, click policy');
    {
      await go(page, '?mode=live&reset=1');
      await page.keyboard.press('PageDown'); await wait(400);
      const idx = async () => EXP.indexOf(await pos(page));
      let a = await idx();
      await page.evaluate(() => {
        const fire = (t) => window.dispatchEvent(new KeyboardEvent(t, { key: 'PageDown', code: 'PageDown', bubbles: true, cancelable: true }));
        fire('keydown'); fire('keyup'); setTimeout(() => { fire('keydown'); fire('keyup'); }, 40);
      });
      await wait(400);
      check('two keydowns 40 ms apart advance one beat', (await idx()) === a + 1, [a, await idx()]);
      a = await idx();
      await synthKey(page, 'keydown', { key: 'ArrowRight', code: 'ArrowRight', repeat: true });
      await wait(STEP);
      check('auto-repeat keydown never navigates', (await idx()) === a);
      a = await idx();
      await page.keyboard.down('ArrowRight');
      for (let i = 0; i < 6; i++) { await wait(60); await page.keyboard.down('ArrowRight'); }
      await page.keyboard.up('ArrowRight');
      await wait(STEP);
      check('holding a key (auto-repeat) advances exactly one beat', (await idx()) === a + 1, [a, await idx()]);
      a = await idx();
      await synthKey(page, 'keydown', { key: 'PageDown', code: 'PageDown' });
      await wait(320);
      await synthKey(page, 'keydown', { key: 'PageDown', code: 'PageDown' });
      await wait(100);
      await synthKey(page, 'keyup', { key: 'PageDown', code: 'PageDown' });
      await wait(STEP);
      check('second keydown without keyup (< 500 ms) counts as held', (await idx()) === a + 1, [a, await idx()]);
      a = await idx();
      await page.evaluate(() => {
        window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: innerWidth * 0.8, clientY: 300, bubbles: true }));
        setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })), 80);
      });
      await wait(400);
      check('touch tap plus a key 80 ms later advance one beat', (await idx()) === a + 1, [a, await idx()]);
      a = await idx();
      await page.mouse.click(1500, 500); await wait(STEP);
      check('mouse click does not navigate without ?click=1', (await idx()) === a);
      a = await idx();
      await page.keyboard.press('ArrowLeft'); await wait(STEP);
      await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: 50, clientY: 300, bubbles: true })));
      await wait(STEP);
      check('touch tap on the left 40 % goes one beat back', (await idx()) === a - 2, [a, await idx()]);
      a = await idx();
      for (let i = 0; i < 30; i++) { await synthKey(page, 'keydown', { key: 'ArrowRight', code: 'ArrowRight' }); await synthKey(page, 'keyup', { key: 'ArrowRight', code: 'ArrowRight' }); await wait(40); }
      await wait(STEP);
      const rapid = (await idx()) - a;
      await page.evaluate(() => Pitch.controller.settle());
      const dRapid = diffFp(await fingerprint(page), deep[await pos(page)]);
      check('rapid input (30 presses in 1.2 s) is debounced, not lost or doubled', rapid >= 3 && rapid <= 6, rapid);
      check('rapid input leaves a deterministic state', !dRapid, dRapid);
      // Utility keys never navigate.
      a = await idx();
      for (const k of ['f', 'p', 'p', 't', 'n', 'h', 'e', 'b', '.', 'Tab', 'Escape', 'F5', 'Alt+ArrowLeft', 'Meta+ArrowLeft', 'Alt+ArrowRight']) { await page.keyboard.press(k); await wait(120); }
      await wait(STEP);
      await page.evaluate(() => { const d = document; if (d.fullscreenElement && d.exitFullscreen) return d.exitFullscreen().catch(() => {}); });
      const after = await page.evaluate(() => ({ marker: window.__pitchReady === true, h: history.length, paused: Pitch.controller.snapshot().paused, overlays: document.querySelectorAll('#overlay-root .ov').length }));
      check('utility, blackout, Tab, F5 and history keys never navigate', (await idx()) === a && after.marker && !after.paused, [a, await idx(), after]);
      check('live mode builds no overlay at all', after.overlays === 0, after.overlays);
    }
    {
      await go(page, '?mode=live&reset=1&click=1');
      await page.mouse.click(1500, 500); await wait(STEP);
      await page.mouse.click(1500, 500); await wait(STEP);
      check('?click=1: each primary click advances one beat', (await pos(page)) === EXP[2], await pos(page));
      await page.mouse.click(1500, 500, { button: 'right' }); await wait(STEP);
      check('?click=1: right click goes one beat back', (await pos(page)) === EXP[1], await pos(page));
      await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', code: 'PageDown', bubbles: true, cancelable: true })); });
      await page.mouse.click(1500, 500); await wait(STEP);
      check('?click=1: key plus click within the debounce count once', (await pos(page)) === EXP[2], await pos(page));
    }
    {
      await go(page, '?mode=rehearsal&reset=1');
      await page.keyboard.press('Space'); await wait(STEP);
      await page.evaluate(() => document.querySelector('[data-k="restartBtn"]').focus());
      await page.keyboard.press('Enter'); await wait(STEP);
      const p1 = await pos(page);
      await page.evaluate(() => document.querySelector('[data-k="restartBtn"]').focus());
      await page.keyboard.press('Space'); await wait(STEP);
      const p2 = await pos(page);
      check('Enter / Space on a focused button navigate and never activate it', p1 === EXP[2] && p2 === EXP[3], [p1, p2]);
      const help = await page.evaluate(() => document.getElementById('ovHelp').textContent.replace(/\s+/g, ' '));
      check('help shows the simplified clicker model', /Weiter: Space · Enter · → · ↓ · PageDown/.test(help) && /Zurück: Shift\+Space · Backspace · ← · ↑ · PageUp/.test(help) && /F: Vollbild · P: Pause · R: Szene neu starten/.test(help), help.slice(0, 200));
      check('help never calls arrows scene navigation', !/nächste \/ vorherige Szene/.test(help));
    }

    /* ------------------------------------------------------------ clicker diagnostic */
    console.log('\n[clicker] diagnostic mode');
    {
      await go(page, '?mode=rehearsal&clickerTest=1&reset=1');
      for (const k of ['PageDown', 'PageUp', 'b', 'p', 'p']) { await page.keyboard.press(k); await wait(STEP); }
      await page.keyboard.down('PageDown'); await page.keyboard.down('PageDown'); await page.keyboard.up('PageDown');
      await wait(200);
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[data-k="clog"] tr')).map(r => Array.from(r.cells).map(c => c.textContent)));
      check('diagnostic lists key, code, repeat, action, Δt (newest first)', rows.length >= 7 && rows[rows.length - 1][0] === 'PageDown' && /Nächster Beat/.test(rows[rows.length - 1][5]) && rows.some(r => /Vorheriger Beat/.test(r[5])) && rows.some(r => /Blackout/.test(r[5])) && rows.some(r => r[2] === 'ja' && /gehalten/.test(r[5])), rows.slice(0, 8));
      for (let i = 0; i < 25; i++) { await page.keyboard.press('x'); }
      const n = await page.evaluate(() => document.querySelectorAll('[data-k="clog"] tr').length);
      check('diagnostic keeps only the last 20 inputs', n === 20, n);
      await page.click('[data-k="clearLog"]');
      const n2 = await page.evaluate(() => document.querySelectorAll('[data-k="clog"] tr').length);
      check('diagnostic reset clears the log', n2 === 0, n2);
      for (const m of ['live', 'recording']) {
        await go(page, '?mode=' + m + '&clickerTest=1');
        const has = await page.evaluate(() => Boolean(document.getElementById('ovClicker')) || document.querySelectorAll('#overlay-root *').length);
        check('diagnostic never appears in ' + m + ' mode', !has, has);
      }
    }

    /* ------------------------------------------------------------ 6. recovery */
    console.log('\n[recovery] reload, resume, reset');
    {
      await go(page, '?mode=live&reset=1');
      check('reset=1 is removed from the address bar after use', !(await page.evaluate(() => /reset=/.test(location.search))));
      for (let i = 0; i < 10; i++) { await page.keyboard.press('PageDown'); await wait(STEP); }
      const before = await pos(page);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => window.__pitchReady === true);
      await wait(150);
      const restored = await pos(page);
      const fpR = await fingerprint(page);
      const run = await page.evaluate(() => Pitch.timeline.pending('demo'));
      check('reload in live mode restores the last beat', restored === before, [before, restored]);
      check('restored beat is settled (no replay, no timeline job pending)', !diffFp(fpR, deep[restored]) && run === 0, [diffFp(fpR, deep[restored]), run]);
      await page.keyboard.press('PageDown'); await wait(STEP);
      check('navigation continues after the restore', (await pos(page)) === EXP[EXP.indexOf(before) + 1], await pos(page));
      await page.keyboard.press('PageUp'); await wait(STEP);
      await go(page, '?mode=live');
      check('a fresh open starts at the standby (no stale surprise)', (await pos(page)) === '1.standby', await pos(page));
      await go(page, '?mode=live&resume=1');
      check('resume=1 restores the saved beat on a fresh open', (await pos(page)) === before, await pos(page));
      await go(page, '?mode=live&reset=1');
      check('reset=1 starts at the standby', (await pos(page)) === '1.standby');
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__pitchReady === true);
      check('reload after reset stays at the standby', (await pos(page)) === '1.standby', await pos(page));
      await page.evaluate(() => sessionStorage.setItem(Pitch.recovery.KEY, JSON.stringify({ v: 1, sceneId: 'market', scene: 6, beat: 1, started: true, mode: 'live', t: Date.now() - 7 * 3600 * 1000 })));
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__pitchReady === true);
      check('saved state older than 6 h is ignored', (await pos(page)) === '1.standby', await pos(page));
      await page.evaluate(() => sessionStorage.setItem(Pitch.recovery.KEY, '{broken'));
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__pitchReady === true);
      check('corrupt saved state is ignored', (await pos(page)) === '1.standby', await pos(page));
      // Pause is never restored.
      await go(page, '?mode=live&reset=1');
      for (let i = 0; i < 3; i++) { await page.keyboard.press('PageDown'); await wait(STEP); }
      await page.keyboard.press('p');
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__pitchReady === true);
      const paused = await page.evaluate(() => Pitch.controller.snapshot().paused || document.documentElement.classList.contains('is-paused'));
      check('pause is never restored after a reload', !paused);
      // Rehearsal: clock continues, saved position is announced, restart button clears.
      await go(page, '?mode=rehearsal&reset=1');
      for (let i = 0; i < 3; i++) { await page.keyboard.press('PageDown'); await wait(STEP); }
      await wait(2100);
      await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => window.__pitchReady === true);
      await wait(300);
      const r1 = await page.evaluate(() => ({ t: document.querySelector('[data-k="time"]').textContent, rec: document.querySelector('[data-k="recText"]').textContent }));
      check('rehearsal reload: clock continues and recovery is shown', /^0:0[2-9]$/.test(r1.t) && /Wiederhergestellt/.test(r1.rec), r1);
      await go(page, '?mode=rehearsal');
      const r2 = await page.evaluate(() => document.querySelector('[data-k="recText"]').textContent);
      check('rehearsal fresh open announces the saved position', /Gespeicherte Position vorhanden/.test(r2), r2);
      await page.click('[data-k="restartBtn"]'); await wait(200);
      const r3 = await page.evaluate(() => ({ p: Pitch.controller.snapshot(), saved: Pitch.recovery.read() }));
      check('„Präsentation von Anfang starten" returns to the standby', r3.p.index === 0 && r3.p.beat === -1 && !r3.p.started, r3.p);
      await page.keyboard.press('PageDown'); await wait(STEP);
      check('after restart the first press starts scene 1', (await pos(page)) === EXP[1]);
    }

    /* ------------------------------------------------------------ 7a. fullscreen */
    console.log('\n[browser] fullscreen');
    {
      await go(page, '?mode=live&reset=1');
      const supported = await page.evaluate(() => Boolean(document.documentElement.requestFullscreen));
      let entered = 0, navOk = true;
      for (let i = 0; i < (QUICK ? 3 : 10); i++) {
        const p0 = EXP.indexOf(await pos(page));
        await page.keyboard.press('f'); await wait(350);
        if (await page.evaluate(() => Boolean(document.fullscreenElement))) entered++;
        await page.keyboard.press('PageDown'); await wait(STEP);
        await page.keyboard.press('f'); await wait(350);
        await page.keyboard.press('PageDown'); await wait(STEP);
        if (EXP.indexOf(await pos(page)) !== Math.min(LAST, p0 + 2)) navOk = false;
      }
      const fsEnd = await page.evaluate(() => Boolean(document.fullscreenElement));
      report.sections.fullscreen = { supported, entered };
      check('fullscreen toggles with F (headless: ' + entered + ' entries)', supported && entered > 0, { supported, entered });
      check('navigation works in and after fullscreen', navOk);
      check('fullscreen can always be left again', !fsEnd);
    }

    /* ------------------------------------------------------------ 7b. pause, hidden tab */
    console.log('\n[browser] pause and hidden tab');
    {
      await go(page, '?mode=live&scene=4&beat=4');
      await page.keyboard.press('PageDown'); // launch transformation
      for (let i = 0; i < 20; i++) { await wait(90); await page.keyboard.press('p'); }
      const pausedNow = await page.evaluate(() => Pitch.controller.snapshot().paused);
      await settled(page, 10000);
      const d = diffFp(await fingerprint(page), deep['4.launch']);
      check('20 × pause/resume during the launch ends in the exact launch state', !pausedNow && !d, [pausedNow, d]);
      await page.keyboard.press('p');
      await page.keyboard.press('PageDown'); await wait(STEP);
      check('a forward press while paused resumes and advances one beat', (await pos(page)) === '4.active' && !(await page.evaluate(() => Pitch.controller.snapshot().paused)));
      await go(page, '?mode=live&scene=4&beat=4');
      await page.keyboard.press('PageDown'); await wait(700);
      const runningBefore = await page.evaluate(() => Pitch.controller.inspect().running);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const afterHide = await page.evaluate(() => Pitch.controller.inspect().running);
      await wait(400);
      await page.evaluate(() => {
        delete document.hidden; delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const dH = diffFp(await fingerprint(page), deep['4.launch']);
      check('hidden tab settles the running beat (CSS and timeline stay in sync)', runningBefore && !afterHide && !dH, [runningBefore, afterHide, dH]);
      await page.keyboard.press('PageDown'); await wait(STEP);
      check('navigation continues after the tab is visible again', (await pos(page)) === '4.active');
    }

    /* ------------------------------------------------------------ 9. content audit */
    console.log('\n[content] scene 7 and the whole document');
    {
      await go(page, '?mode=live&scene=7&beat=0');
      await wait(2500);
      const all = await page.evaluate(() => document.getElementById('stage').textContent.replace(/\s+/g, ' '));
      const s7 = await page.evaluate(() => document.getElementById('scene-pilot').textContent.replace(/\s+/g, ' ').trim());
      const banned = [/Pilot-Link/, /Testnutzer/, /14 Tage/, /\b20 (Android|Nutzer)/, /60 %|40 %|30 %/, /5–8/, /Interviews/, /Interne Pilotziele/];
      check('scene 7 shows only the kicker, the closing statement and the QR caption', s7 === 'Nächster Schritt · Android-PilotNicht die nächsten Features.Die ersten echten Nutzer.WhatsApp-Gruppe', s7);
      check('no pilot percentage, interview target, 20-user or 14-day limit anywhere on stage', !banned.some(r => r.test(all)), banned.filter(r => r.test(all)).map(String));
      const qr = await page.evaluate(() => {
        const C = window.PITCH_CONTENT, card = document.querySelector('#scene-pilot .pl-qr'), img = card && card.querySelector('img');
        if (!card || !img) return null;
        const st = document.getElementById('stage').getBoundingClientRect(), k = st.width / 1920, r = card.getBoundingClientRect();
        const corners = [[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]].map(p => Math.hypot((p[0] - st.left) / k - 1400, (p[1] - st.top) / k - 572));
        return { src: img.getAttribute('src'), asset: C.pilotQrAsset, url: C.pilotQrUrl, loaded: img.complete && img.naturalWidth > 0, opacity: +getComputedStyle(card).opacity, maxCorner: Math.max.apply(null, corners), link: Boolean(card.closest('a')) };
      });
      check('scene 7 shows the pilot QR from the content file, loaded and fully visible', qr && qr.src === qr.asset && qr.loaded && qr.opacity === 1, qr);
      check('the QR card lies inside the Core sphere (R 236) and is not a link on stage', qr && qr.maxCorner < 236 && !qr.link, qr && [qr.maxCorner, qr.link]);
      const svg = fs.readFileSync(path.join(ROOT, 'assets', 'pilot-qr.svg'), 'utf8');
      check('the QR asset is the generated code for pilotQrUrl (tools/make-qr.py)', qr && svg.indexOf(qr.url) >= 0 && /<path fill="#1D1A17" d="M/.test(svg), qr && qr.url);
      check('final statement unchanged', /Nicht die nächsten Features\.Die ersten echten Nutzer\./.test(s7.replace(/ /g, ' ')));
      const ev = await page.evaluate(() => [document.getElementById('scene-problem').textContent, document.getElementById('scene-thesis').textContent, document.getElementById('scene-market').textContent].join(' '));
      check('approved evidence still on stage (44 %, JIM, 46,5 %, 81 %, CHE, 2,9 Mio., Destatis)', ['44', 'JIM-Studie 2025', '46,5', '81 %', 'CHE DatenCHECK 9/2026', '2,9', 'Mio.', 'Destatis'].every(s => ev.indexOf(s) >= 0), ['44', 'JIM-Studie 2025', '46,5', '81 %', 'CHE DatenCHECK 9/2026', '2,9', 'Mio.', 'Destatis'].filter(s => ev.indexOf(s) < 0));
    }

    if (page.__errors.length) report.sections.errorsMain = page.__errors.slice();
    check('no console error, page error or failed request (main run)', page.__errors.length === 0, page.__errors.slice(0, 5));

    /* ------------------------------------------------------------ 8. stress + memory */
    if (!QUICK) {
      console.log('\n[stress] bounded local stress, memory trend');
      await go(page, '?mode=live&reset=1');
      for (let i = 0; i < 6; i++) { await page.keyboard.press('PageDown'); await wait(STEP); }
      await settled(page); await wait(1200);
      const ref = await pos(page);
      const m0 = await metrics(page, cdp);
      const trend = [{ step: 'baseline', ...m0 }];
      // 100 forward/back operations through the real input path (seeded mix).
      let seed = 7;
      const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < 100; i++) { await page.keyboard.press(rnd() < 0.62 ? 'PageDown' : 'PageUp'); await wait(270); }
      trend.push({ step: '100 forward/back', ...(await metrics(page, cdp)) });
      // 20 complete presentation runs (controller API, fast).
      for (let r = 0; r < 20; r++) {
        await page.evaluate(() => Pitch.controller.resetToStart());
        for (let i = 0; i < LAST; i++) { await page.evaluate(() => Pitch.controller.next()); await wait(35); }
        if ((await pos(page)) !== EXP[LAST]) { check('stress run ' + r + ' reaches the end', false, await pos(page)); break; }
      }
      trend.push({ step: '20 full runs', ...(await metrics(page, cdp)) });
      // 20 Scene 4 launch/result cycles (3 at full length, the rest interrupted mid-sequence).
      for (let c = 0; c < 20; c++) {
        const full = c < 3;
        await page.evaluate(() => Pitch.controller.goTo(3, 4, { instant: true }));
        await wait(full ? 400 : 120);
        await page.evaluate(() => Pitch.controller.next()); await wait(full ? 5400 : 700);
        await page.evaluate(() => Pitch.controller.next()); await wait(full ? 900 : 200);
        await page.evaluate(() => Pitch.controller.next()); await wait(full ? 3900 : 600);
      }
      check('20 launch/result cycles end on the result', (await pos(page)) === '4.result', await pos(page));
      trend.push({ step: '20 launch/result cycles', ...(await metrics(page, cdp)) });
      for (let i = 0; i < 20; i++) { await page.keyboard.press('p'); await wait(60); }
      for (let i = 0; i < 6; i++) { await page.keyboard.press('f'); await wait(300); }
      // Back to the reference state, let every crossfade finish, measure again.
      const target = EXP.indexOf(ref);
      const [sc, id] = ref.split('.');
      await page.evaluate(([s, b]) => { const d = Pitch.controller.scenes()[s - 1]; Pitch.controller.goTo(s - 1, d.beats.indexOf(b), { instant: true }); }, [Number(sc), id]);
      await wait(1600);
      const m1 = await metrics(page, cdp);
      trend.push({ step: 'back at ' + ref, ...m1 });
      report.sections.stress = { reference: ref, target, trend };
      console.table(trend.map(t => ({ step: t.step, heapMB: t.heapMB, nodes: t.domNodes, listeners: t.listeners, anims: t.animations, jobs: t.jobs, raf: t.raf, canvasMB: t.canvasMB, mounted: t.mounted.join(',') })));
      // Live elements must be identical; the engine-wide node counter may still hold a few detached
      // text nodes (textContent updates) that the collector frees later: bounded, never a trend.
      const peakNodes = Math.max.apply(null, trend.map(t => t.domNodes));
      check('DOM: live elements unchanged, node counter bounded (no growth trend)', m1.nodes === m0.nodes && m1.domNodes <= Math.max(m0.domNodes + 20, peakNodes) && m1.domNodes < m0.domNodes + 50, [m0.nodes, m1.nodes, m0.domNodes, m1.domNodes, peakNodes]);
      check('event listeners unchanged after stress', m1.listeners <= m0.listeners + 2, [m0.listeners, m1.listeners]);
      check('running animations unchanged after stress', m1.animations <= m0.animations, [m0.animations, m1.animations]);
      check('timeline jobs unchanged after stress', m1.jobs <= m0.jobs, [m0.jobs, m1.jobs]);
      check('at most one rAF chain pending', m1.raf <= 1, m1.raf);
      check('canvas backing bounded (only the active scene holds buffers)', m1.canvasMB <= m0.canvasMB + 0.1, [m0.canvasMB, m1.canvasMB]);
      check('heap shows no unbounded growth (< 4 MB over the whole stress)', m1.heapMB - m0.heapMB < 4, [m0.heapMB, m1.heapMB]);
      check('only the active scene is mounted after stress', m1.mounted.length === 1, m1.mounted);
      if (page.__errors.length) report.sections.errorsStress = page.__errors.slice();
      check('no console error during stress', page.__errors.length === 0, page.__errors.slice(0, 5));
      // Canvas lifecycle per scene.
      const life = await page.evaluate(() => Pitch.controller.inspect());
      report.sections.lifecycle = { lifecycle: life.lifecycle, cores: life.cores };
      check('every unmount released its canvas buffers', Object.keys(life.cores).every(k => k === life.state.sceneId || life.cores[k].every(c => c.released)), Object.keys(life.cores).map(k => k + ':' + life.cores[k].map(c => c.released)));
    }
    await context.close();

    /* ------------------------------------------------------------ 7c. reduced motion */
    console.log('\n[browser] reduced motion');
    {
      const { context: c2, page: p2 } = await open(browser, { context: { reducedMotion: 'reduce' } });
      await go(p2, '?mode=live&reset=1');
      const seq = [await pos(p2)];
      for (let i = 0; i < LAST; i++) { await p2.keyboard.press('Space'); await wait(STEP); seq.push(await pos(p2)); }
      check('reduced motion: forward run visits every beat', JSON.stringify(seq) === JSON.stringify(EXP), seq.join(' '));
      for (let i = 0; i < LAST; i++) { await p2.keyboard.press('ArrowLeft'); await wait(STEP); }
      check('reduced motion: back to the standby', (await pos(p2)) === '1.standby');
      check('reduced motion: no errors', p2.__errors.length === 0, p2.__errors.slice(0, 5));
      await c2.close();
    }

    /* ------------------------------------------------------------ 7d. mobile + DPR */
    console.log('\n[mobile] 390 × 844 @3x touch, 844 × 390 @3x, desktop @2x and @3x');
    report.sections.devices = {};
    for (const dev of [
      { name: 'phone portrait 390x844@3 touch', context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, touch: true },
      { name: 'phone landscape 844x390@3 touch', context: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, touch: true },
      { name: 'MacBook-like 1512x982@2', context: { viewport: { width: 1512, height: 982 }, deviceScaleFactor: 2 } },
      { name: 'desktop 1920x1080@3 (DPR 3 simulation)', context: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 3 } }
    ]) {
      const { context: c3, page: p3 } = await open(browser, { context: dev.context });
      await go(p3, '?reset=1');
      const vp = dev.context.viewport;
      let peak = 0, peakAt = '';
      for (let i = 0; i < LAST; i++) {
        if (dev.touch) await p3.touchscreen.tap(Math.round(vp.width * 0.8), Math.round(vp.height * 0.5));
        else await p3.keyboard.press('PageDown');
        await wait(STEP);
        const mb = await p3.evaluate(() => { let px = 0; document.querySelectorAll('canvas').forEach(c => { px += c.width * c.height; }); return px * 4 / 1048576; });
        if (mb > peak) { peak = mb; peakAt = await pos(p3); }
      }
      const info = await p3.evaluate(() => ({ q: Pitch.quality.info(), pos: Pitch.controller.snapshot(), cores: Pitch.controller.inspect().cores, scale: Pitch.controller.scale(), scroll: [scrollX, scrollY] }));
      const s4 = await p3.evaluate(() => { Pitch.controller.goTo(3, 6, { instant: true }); return Pitch.controller.inspect().cores.demo[0]; });
      report.sections.devices[dev.name] = { tier: info.q.tier, stageScale: Math.round(info.scale * 1000) / 1000, demoCanvas: s4.canvas, demoDpr: s4.dpr, peakCanvasMB: Math.round(peak * 10) / 10, peakAt };
      check(dev.name + ': all beats reached', info.pos.atEnd, info.pos);
      check(dev.name + ': no page scroll', info.scroll[0] === 0 && info.scroll[1] === 0, info.scroll);
      check(dev.name + ': no errors', p3.__errors.length === 0, p3.__errors.slice(0, 4));
      if (dev.touch) check(dev.name + ': Mobile Safe tier, canvas ≤ 1x stage', info.q.tier === 'mobile' && s4.canvas[0] <= 1920, [info.q.tier, s4.canvas]);
      else check(dev.name + ': Desktop High tier (no visual downgrade)', info.q.tier === 'high', info.q.tier);
      await c3.close();
    }

    /* ------------------------------------------------------------ 7e. offline playback */
    console.log('\n[network] offline after load');
    {
      const { context: c4, page: p4 } = await open(browser);
      await go(p4, '?mode=live&reset=1');
      await wait(3200); // idle warm-up of later scene assets
      await c4.setOffline(true);
      for (let i = 0; i < LAST; i++) { await p4.keyboard.press('PageDown'); await wait(STEP); }
      const imgOk = await p4.evaluate(() => Array.from(document.images).every(i => i.complete && i.naturalWidth > 0));
      check('offline after load: whole pitch plays, every image decoded', (await pos(p4)) === EXP[LAST] && imgOk && p4.__errors.length === 0, [await pos(p4), imgOk, p4.__errors.slice(0, 3)]);
      await c4.close();
    }

    /* ------------------------------------------------------------ PDF mode */
    console.log('\n[pdf] static export');
    {
      const { context: c5, page: p5 } = await open(browser);
      await go(p5, '?mode=pdf');
      await p5.waitForFunction(() => document.documentElement.classList.contains('pdf-ready'));
      await wait(600);
      const st = await p5.evaluate(() => ({
        scenes: Array.from(document.querySelectorAll('.scene')).map(s => ({ id: s.id, h: s.getBoundingClientRect().height, beat: s.dataset.beat, page: s.dataset.pdfPage, pdfBeat: s.dataset.pdfBeat })),
        qr: (function () { const q = document.querySelector('.scene[data-pdf-page="15"] .pl-qr'); return q ? q.getAttribute('data-href') : null; })(),
        overlays: document.querySelectorAll('#overlay-root *').length,
        jobs: Pitch.timeline.stats().jobs,
        s7: document.getElementById('scene-pilot').textContent.replace(/\s+/g, ' ').trim()
      }));
      const plan = ['hook:plan', 'hook:drift', 'hook:reveal', 'problem:stat', 'thesis:stat', 'thesis:thesis', 'demo:create', 'demo:generate', 'demo:route', 'demo:next', 'demo:protect', 'demo:active', 'progress:prove', 'market:model', 'pilot:close'];
      const got = st.scenes.map(s => s.id.replace(/^scene-/, '').replace(/-b\d+$/, '') + ':' + s.pdfBeat);
      check('pdf: the 15 planned pages in order, numbered, no overlays, no running jobs', JSON.stringify(got) === JSON.stringify(plan) && st.scenes.every((s, i) => s.page === String(i + 1) && Math.abs(s.h - st.scenes[0].h) < 0.5) && st.overlays === 0 && st.jobs === 0, { got, overlays: st.overlays, jobs: st.jobs });
      check('pdf: the last page carries the QR with its link target', st.qr === 'https://chat.whatsapp.com/HBv28D91Nbq2Sr1cpPxAlZ', st.qr);
      const tmp = path.join(require('os').tmpdir(), 'pitch-pdf-check-' + PORT + '.pdf');
      await p5.pdf({ path: tmp, preferCSSPageSize: true, printBackground: true });
      const pdf = fs.readFileSync(tmp, 'latin1');
      const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
      const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(pdf);
      fs.unlinkSync(tmp);
      report.sections.pdf = { pages, mediaBox: box ? [Number(box[1]), Number(box[2])] : null };
      check('pdf: print layout gives exactly 15 pages of 16:9', pages === 15 && box && Math.abs(Number(box[1]) / Number(box[2]) - 16 / 9) < 0.01, report.sections.pdf);
      check('pdf: no errors', p5.__errors.length === 0, p5.__errors.slice(0, 3));
      await c5.close();
    }
  } finally {
    await browser.close();
    srv.server.close();
  }

  /* ------------------------------------------------------------ 10. network audit */
  const remote = Array.from(requests).filter(u => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
  const local = Array.from(new Set(srv.requested));
  check('zero external requests', remote.length === 0, remote);
  check('no review screenshot or contact sheet loaded at runtime', !local.some(p => /^review\//.test(p)), local.filter(p => /^review\//.test(p)));
  report.requestedFiles = local.sort();

  const failed = results.filter(r => !r.ok);
  report.summary = { checks: results.length, passed: results.length - failed.length, failed: failed.length };
  report.results = results;
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log('\n' + (failed.length ? 'FAILED ' + failed.length + ' of ' + results.length + ':\n- ' + problems.join('\n- ') : 'All ' + results.length + ' live-presentation checks passed.'));
  console.log('Report: ' + path.relative(process.cwd(), REPORT));
  process.exitCode = failed.length ? 1 : 0;
})().catch(e => { console.error(e); process.exit(2); });
