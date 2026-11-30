#!/usr/bin/env node
/*
 * Focus Mode+ Pitch · local performance probe (headless Chromium; indicative numbers only).
 *
 *   node tools/perf.js     # writes review/performance-report.json
 *
 * For each segment it records frame intervals (rAF), long tasks (> 50 ms), heap, canvas backing
 * size and the quality tier: idle scene, scene 1 plan fragmentation, scene 2 combined reveal,
 * scene 3 orbit formation, scene 4 Quick Focus → Cosmic Core, scene 4 active Core, scene 4 result
 * contraction, scene 7 final ambient state. It also replays a mobile URL-bar resize storm and
 * counts how often the Core canvases were re-allocated.
 *
 * Headless Chromium renders in software here: real MacBook GPUs are faster. This probe does not
 * claim real MacBook or real phone performance.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, ROOT } = require('./serve');

const OUT = path.join(ROOT, 'review', 'performance-report.json');

const SEGMENTS = [
  { name: 'idle · scene 5 settled', query: '?mode=live&quality=high&scene=5&beat=2', press: 0, ms: 2500 },
  { name: 'scene 1 · plan fragmentation (drift)', query: '?mode=live&quality=high&scene=1&beat=0', press: 1, ms: 4200 },
  { name: 'scene 2 · combined reveal (one press)', query: '?mode=live&quality=high&scene=1&beat=2', press: 1, ms: 3600 },
  { name: 'scene 3 · orbit + thesis formation', query: '?mode=live&quality=high&scene=3&beat=0', press: 1, ms: 3200 },
  { name: 'scene 4 · Quick Focus → Cosmic Core', query: '?mode=live&quality=high&scene=4&beat=4', press: 1, ms: 5600 },
  { name: 'scene 4 · active Core', query: '?mode=live&quality=high&scene=4&beat=6', press: 0, ms: 3000 },
  { name: 'scene 4 · result contraction', query: '?mode=live&quality=high&scene=4&beat=6', press: 1, ms: 3800 },
  { name: 'scene 7 · final ambient state', query: '?mode=live&quality=high&scene=6&beat=2', press: 1, ms: 5000 }
];

(async () => {
  const srv = await serve(4600 + Math.floor(Math.random() * 90));
  const browser = await chromium.launch();
  const report = { date: new Date().toISOString(), chromium: browser.version(), note: 'Headless Chromium, software rendering, 1920 x 1080 @1x. Indicative only; not a MacBook or phone measurement.', segments: [] };
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    for (const seg of SEGMENTS) {
      await page.goto(srv.base + 'index.html' + seg.query, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__pitchReady === true);
      await page.waitForTimeout(1300);
      await page.evaluate(() => {
        window.__perf = { frames: [], long: [] };
        let last = performance.now();
        const step = t => { window.__perf.frames.push(t - last); last = t; if (window.__perf.on) requestAnimationFrame(step); };
        window.__perf.on = true;
        requestAnimationFrame(step);
        try {
          const po = new PerformanceObserver(list => list.getEntries().forEach(e => window.__perf.long.push(Math.round(e.duration))));
          po.observe({ type: 'longtask', buffered: false });
          window.__perf.po = po;
        } catch (_) {}
      });
      for (let i = 0; i < seg.press; i++) await page.keyboard.press('PageDown');
      await page.waitForTimeout(seg.ms);
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const r = await page.evaluate(() => {
        window.__perf.on = false;
        if (window.__perf.po) window.__perf.po.disconnect();
        const f = window.__perf.frames.slice(1).sort((a, b) => a - b);
        const avg = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length);
        const pct = p => f.length ? f[Math.min(f.length - 1, Math.floor(f.length * p))] : 0;
        const canv = [];
        document.querySelectorAll('canvas').forEach(c => { if (c.width) canv.push(c.className + ' ' + c.width + 'x' + c.height); });
        return {
          frames: f.length, avgMs: Math.round(avg * 10) / 10, fps: Math.round(1000 / Math.max(1, avg)), p95Ms: Math.round(pct(0.95) * 10) / 10, maxMs: Math.round((f[f.length - 1] || 0) * 10) / 10,
          dropped: f.filter(x => x > 25).length, longTasks: window.__perf.long.length, longestTaskMs: Math.max(0, ...window.__perf.long),
          canvases: canv, tier: Pitch.quality.info().label, at: Pitch.controller.snapshot().sceneNumber + '.' + Pitch.controller.snapshot().beatId
        };
      });
      r.heapMB = Math.round(heap.usedSize / 1048576 * 100) / 100;
      report.segments.push(Object.assign({ name: seg.name }, r));
    }

    // Mobile URL-bar resize storm: 30 small height changes on a phone viewport in scene 4.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(srv.base + 'index.html?scene=4&beat=6', { waitUntil: 'load' });
    await pp.waitForFunction(() => window.__pitchReady === true);
    await pp.waitForTimeout(500);
    const before = await pp.evaluate(() => Pitch.controller.inspect().cores.demo[0].stats);
    for (let i = 0; i < 30; i++) { await pp.setViewportSize({ width: 390, height: i % 2 ? 844 : 780 }); await pp.waitForTimeout(40); }
    await pp.waitForTimeout(300);
    const after = await pp.evaluate(() => { const c = Pitch.controller.inspect().cores.demo[0]; return { stats: c.stats, canvas: c.canvas, dpr: c.dpr, tier: Pitch.quality.info().label }; });
    report.resizeStorm = { viewport: '390 x 844/780 @3x, 30 resizes', layoutsBefore: before.layouts, layoutsAfter: after.stats.layouts, skipped: after.stats.skipped - before.skipped, spriteBakes: after.stats.bakes - before.bakes, canvas: after.canvas, dpr: after.dpr, tier: after.tier };
    await phone.close();
    await context.close();
  } finally {
    await browser.close();
    srv.server.close();
  }
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.table(report.segments.map(s => ({ segment: s.name, fps: s.fps, avgMs: s.avgMs, p95Ms: s.p95Ms, dropped: s.dropped, longTasks: s.longTasks, longestMs: s.longestTaskMs, heapMB: s.heapMB, tier: s.tier })));
  console.log('Resize storm:', JSON.stringify(report.resizeStorm));
  console.log('Report: ' + path.relative(process.cwd(), OUT));
})().catch(e => { console.error(e); process.exit(2); });
