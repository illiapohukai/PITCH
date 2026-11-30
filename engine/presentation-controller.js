/*
 * Focus Mode+ Pitch · presentation controller (the single authority for the presentation state).
 *
 * State: scene index, beat index, transition generation, paused, started. Nothing else keeps its own
 * scene/beat counter: input, rehearsal overlay, URL handling and recovery all read snapshot() and
 * call next() / prev() / goTo().
 *
 * One mental model for the presenter: next() = exactly one beat forward, prev() = exactly one beat
 * back. A scene changes only as the consequence of leaving its last beat (forward) or its first
 * beat (back). There is no scene-jump command in the presentation controls.
 *
 * Determinism
 *   - Every navigation increments the generation; scheduled steps and tweens created through the
 *     scene context check it, so a callback of an abandoned beat can never touch the screen (on top
 *     of the scope cancellation).
 *   - Forward: if the current beat is still running (timeline jobs or CSS transitions), it is first
 *     settled to its exact final state, then the next beat animates from that clean state. The same
 *     happens before a scene is left forward, so the leaving scene fades from a settled state.
 *   - Back: the target beat is reconstructed instantly in its stable final state (timeline cancelled,
 *     the scene's sub-step classes cleared and rebuilt, canvases re-set); nothing is reversed frame
 *     by frame.
 *   - Hidden tab: a running beat is settled, so CSS (wall clock) and the timeline (play time) can
 *     never drift apart.
 *
 * Lifecycle: only the active scene (plus the one fading out for ≤ 0.94 s) is mounted. On unmount the
 * scene's timeline scope and loops are cancelled, exit() and reset() run, transient classes are
 * cleared and its large canvas buffers are released (re-allocated on the next entry).
 *
 * Scene contract (see scenes/*.js):
 *   { id, number, title, beats: [ids], tone(beat) -> 'light'|'dark'|'aubergine', steps: [classes],
 *     cores(ctx) -> [FocusCore], pdfBeat | pdfBeats, build(ctx), enter(ctx), apply(ctx, beat, { instant }),
 *     reset(ctx), exit(ctx), resize(ctx) }
 * apply() must bring the scene to the exact final state of `beat`. When it animates, it starts from
 * the settled state of beat - 1. `steps` lists every sub-step class a beat may add; the controller
 * removes them before each apply(), so apply() always rebuilds exactly the target beat.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const T = Pitch.timeline;
  const STAGE_W = 1920, STAGE_H = 1080;
  const LEAVE_MS = 940;
  const TONES = { light: '#F6F1E7', dark: '#07091B', aubergine: '#160D1B' };

  const defs = [];
  const ctxs = [];
  const listeners = [];
  const state = { index: -1, beat: -1, gen: 0, paused: false, started: false, pausedAnims: [], busy: false };
  const leaving = new Map(); // scene index -> timeline step id
  const life = {}; // scene id -> { enters, exits }
  let stageEl = null;
  let scale = 1;

  function registerScene(def) { defs.push(def); }

  function emit(type) {
    const snap = snapshot();
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](type, snap); } catch (e) { console.error('[pitch] listener failed', e); }
    }
  }
  function on(fn) { listeners.push(fn); }

  function snapshot() {
    const def = defs[state.index];
    return {
      index: state.index,
      beat: state.beat,
      gen: state.gen,
      sceneId: def ? def.id : null,
      sceneNumber: def ? def.number : 0,
      sceneTitle: def ? def.title : '',
      beatId: def && state.beat >= 0 ? def.beats[state.beat] : null,
      beatCount: def ? def.beats.length : 0,
      sceneCount: defs.length,
      paused: state.paused,
      started: state.started,
      atEnd: Boolean(def) && state.index === defs.length - 1 && state.beat === def.beats.length - 1
    };
  }

  function reflow(el) { return el.offsetWidth; }

  /* Cumulative beat classes: beat-0 … beat-k. Instant changes never start CSS transitions. */
  function setBeatClasses(ctx, beat, instant) {
    const root = ctx.root, n = ctx.def.beats.length;
    if (instant) { root.classList.add('is-instant'); reflow(root); }
    if (beat >= 0) root.dataset.beat = String(beat); else delete root.dataset.beat;
    for (let i = 0; i < n; i++) root.classList.toggle('beat-' + i, i <= beat);
    if (instant) {
      reflow(root);
      root.classList.remove('is-instant');
      reflow(root);
    }
  }

  function makeCtx(def, root) {
    const scope = def.id, loopScope = def.id + ':loop';
    /* A callback runs only if no navigation happened since it was scheduled. */
    function guard(fn) {
      if (!fn) return fn;
      const g = state.gen;
      return function () { if (g === state.gen) return fn.apply(null, arguments); };
    }
    return {
      def: def,
      root: root,
      scope: scope,
      data: global.PITCH_CONTENT,
      after: function (ms, fn) { return T.after(scope, reducedScale(ms), guard(fn)); },
      tween: function (o) {
        o.dur = reducedScale(o.dur || 0); o.delay = reducedScale(o.delay || 0);
        o.update = guard(o.update); if (o.done) o.done = guard(o.done);
        return T.tween(scope, o);
      },
      loop: function (fn) { return T.frame(loopScope, fn); },
      stopLoops: function () { T.cancel(loopScope); },
      reduced: function () { return Boolean(Pitch.modes && Pitch.modes.reducedMotion); },
      stageScale: function () { return scale; },
      q: function (sel) { return root.querySelector(sel); },
      qa: function (sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); },
      settle: function (beat) { setBeatClasses(this, beat, true); }
    };
  }

  /* Reduced motion keeps sequences but compresses their timing. */
  function reducedScale(ms) {
    return Pitch.modes && Pitch.modes.reducedMotion ? Math.min(ms, ms * 0.25) : ms;
  }

  function coresOf(ctx) { return ctx.def.cores ? ctx.def.cores(ctx).filter(Boolean) : []; }

  /* Decode only the current and the next scene's assets before their beats need them (never review
     images). A few seconds after the start the later scenes' few small files are fetched without
     decoding (no image memory), so a dropped connection mid-pitch on a hosted URL cannot leave a
     blank beat. */
  const preloaded = new Map();
  const decoded = new Set();
  function fetchAsset(src) {
    let img = preloaded.get(src);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.src = src;
      preloaded.set(src, img);
    }
    return img;
  }
  function preload(index) {
    const def = defs[index];
    if (!def || !def.assets) return;
    def.assets.forEach(function (src) {
      const img = fetchAsset(src);
      if (decoded.has(src)) return;
      decoded.add(src);
      if (img.decode) img.decode().catch(function () {});
    });
  }
  function warmLater() {
    defs.forEach(function (def) { (def.assets || []).forEach(fetchAsset); });
  }

  /* Bake every Core's reusable sprites and deep-field haze while the standby screen is static, so a
     scene entry during the pitch only allocates and draws (no long task inside a crossfade). It
     runs again after a resize (e.g. entering fullscreen) only before the presentation started;
     after that a changed backing ratio is baked lazily at the next scene entry. */
  let prewarmTimer = 0;
  function prewarm() {
    prewarmTimer = 0;
    ctxs.forEach(function (ctx) {
      if (!ctx.def.prewarm || ctx.root.classList.contains('is-mounted')) return;
      try { ctx.def.prewarm(ctx); } catch (e) { console.error('[pitch] prewarm failed', e); }
    });
  }
  function schedulePrewarm(ms) {
    if (state.started) return;
    global.clearTimeout(prewarmTimer);
    prewarmTimer = global.setTimeout(prewarm, ms);
  }

  function updateTone() {
    const def = defs[state.index];
    if (!def) return;
    const tone = typeof def.tone === 'function' ? def.tone(state.beat) : (def.tone || 'light');
    document.documentElement.style.setProperty('--letterbox', TONES[tone] || tone);
    document.documentElement.dataset.tone = tone === 'light' ? 'light' : 'dark';
  }

  function mount(index) {
    const ctx = ctxs[index];
    const pendingLeave = leaving.get(index);
    if (pendingLeave) { T.cancelId(pendingLeave); leaving.delete(index); finishLeave(index); }
    ctx.root.classList.add('is-mounted');
    ctx.root.removeAttribute('aria-hidden');
    reflow(ctx.root);
    ctx.root.classList.add('is-active');
    if (ctx.def.resize) ctx.def.resize(ctx);
    if (ctx.def.enter) ctx.def.enter(ctx);
    (life[ctx.def.id] = life[ctx.def.id] || { enters: 0, exits: 0 }).enters += 1;
  }

  function leave(index) {
    const ctx = ctxs[index];
    T.cancel(ctx.scope);
    ctx.root.classList.remove('is-active');
    ctx.root.classList.add('is-leaving');
    ctx.root.setAttribute('aria-hidden', 'true');
    leaving.set(index, T.after('controller', LEAVE_MS, function () {
      leaving.delete(index);
      finishLeave(index);
    }));
  }

  /* After the crossfade: stop everything, reset to the pre-state, release buffers, unmount. */
  function finishLeave(index) {
    const ctx = ctxs[index];
    T.cancel(ctx.scope);
    ctx.stopLoops();
    if (ctx.def.exit) ctx.def.exit(ctx);
    if (ctx.def.reset) ctx.def.reset(ctx);
    if (ctx.def.steps) Pitch.seq.clear(ctx.root, ctx.def.steps);
    setBeatClasses(ctx, -1, true);
    ctx.root.classList.remove('is-leaving', 'is-mounted', 'is-active', 'blend-in', 'blend-out');
    coresOf(ctx).forEach(function (c) { c.release(); });
    (life[ctx.def.id] = life[ctx.def.id] || { enters: 0, exits: 0 }).exits += 1;
    // Lifecycle assertion: an unmounted scene owns no timeline job of any kind.
    const counts = T.debugCounts();
    Object.keys(counts).forEach(function (k) {
      if (k.indexOf(ctx.def.id + ':') === 0) console.error('[pitch lifecycle] ' + k + ' still scheduled after ' + ctx.def.id + ' unmounted');
    });
  }

  /* An instant beat keeps transitions off while the scene's own apply() adds its classes too, so
     every class that belongs to the settled state lands without animating. */
  function applyBeat(ctx, beat, instant) {
    const root = ctx.root;
    T.cancel(ctx.scope);
    if (instant) { root.classList.add('is-instant'); reflow(root); }
    setBeatClasses(ctx, beat, false);
    if (ctx.def.steps) Pitch.seq.clear(root, ctx.def.steps);
    if (beat < 0) { if (ctx.def.reset) ctx.def.reset(ctx); }
    else if (ctx.def.apply) ctx.def.apply(ctx, beat, { instant: Boolean(instant) });
    if (instant) {
      reflow(root);
      root.classList.remove('is-instant');
      reflow(root);
    }
  }

  /* Is the current beat still moving? Timeline steps/tweens or CSS transitions (ambient infinite
     CSS animations and canvas loops do not count). */
  function transitionsRunning(root) {
    if (!root.getAnimations) return false;
    const list = root.getAnimations({ subtree: true });
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const isTransition = typeof global.CSSTransition !== 'undefined' ? a instanceof global.CSSTransition : Boolean(a.transitionProperty);
      if (isTransition && (a.playState === 'running' || a.pending)) return true;
    }
    return false;
  }
  function isRunning(ctx) { return T.pending(ctx.scope) > 0 || transitionsRunning(ctx.root); }

  /* Bring the running beat to its final state so the next beat animates from a clean state. */
  function settleCurrent() {
    const ctx = ctxs[state.index];
    if (!ctx || state.beat < 0 || !isRunning(ctx)) return false;
    applyBeat(ctx, state.beat, true);
    return true;
  }

  function minBeat(index, opts) { return (opts && opts.allowStandby) || index === 0 ? -1 : 0; }

  function goTo(index, beat, opts) {
    opts = opts || {};
    if (state.busy || index < 0 || index >= defs.length) return false;
    const def = defs[index];
    beat = Math.max(minBeat(index, opts), Math.min(def.beats.length - 1, beat));
    if (index === state.index && beat === state.beat && !opts.replay) return false;
    state.busy = true;
    try {
      resume();
      state.gen += 1;
      if (Pitch.quality) Pitch.quality.quiet();
      if (index !== state.index) {
        const from = state.index;
        if (from >= 0) {
          if (index > from) settleCurrent();
          const blend = Boolean(def.blendIn) && from === index - 1;
          ctxs[from].root.classList.toggle('blend-out', blend);
          leave(from);
        }
        const ctx = ctxs[index];
        ctx.root.classList.toggle('blend-in', Boolean(def.blendIn) && from === index - 1);
        if (ctx.def.reset) ctx.def.reset(ctx);
        if (ctx.def.steps) Pitch.seq.clear(ctx.root, ctx.def.steps);
        setBeatClasses(ctx, -1, true);
        state.index = index;
        state.beat = -1;
        preload(index);
        preload(index + 1);
        mount(index);
        if (beat >= 0) {
          if (opts.instant) applyBeat(ctx, beat, true);
          else {
            // Settle every beat before the target, then animate the target beat.
            if (beat > 0) applyBeat(ctx, beat - 1, true);
            applyBeat(ctx, beat, false);
          }
        } else applyBeat(ctx, -1, true);
        state.beat = beat;
      } else {
        const ctx = ctxs[index];
        if (opts.instant || beat < state.beat) applyBeat(ctx, beat, true);
        else {
          settleCurrent();
          if (beat > state.beat + 1) applyBeat(ctx, beat - 1, true);
          applyBeat(ctx, beat, false);
        }
        state.beat = beat;
      }
    } finally {
      state.busy = false;
    }
    updateTone();
    emit('change');
    return true;
  }

  function markStarted() {
    if (!state.started) { state.started = true; emit('start'); }
  }

  /* Forward: exactly one beat; after a scene's last beat, the next scene's first beat. Returns what
     happened ('next' | 'end' | 'busy'), for the clicker diagnostic. */
  function next() {
    if (state.busy || state.index < 0) return 'busy';
    markStarted();
    const def = defs[state.index];
    if (state.beat < def.beats.length - 1) { goTo(state.index, state.beat + 1); return 'next'; }
    if (state.index < defs.length - 1) { goTo(state.index + 1, 0); return 'next'; }
    settleCurrent();
    return 'end';
  }

  /* Back: exactly one beat, reconstructed in its settled state; before a scene's first beat, the
     previous scene's last beat; before scene 1's first beat, the standby. */
  function prev() {
    if (state.busy || state.index < 0) return 'busy';
    if (state.beat > minBeat(state.index)) { goTo(state.index, state.beat - 1, { instant: true }); return 'prev'; }
    if (state.index > 0) { goTo(state.index - 1, defs[state.index - 1].beats.length - 1, { instant: true }); return 'prev'; }
    return 'start';
  }

  /* R: replay the current scene from its pre-state (first beat animates again). */
  function restart() {
    if (state.busy || state.index < 0 || state.beat < 0) return; // standby has nothing to replay
    const ctx = ctxs[state.index];
    resume();
    state.gen += 1;
    if (Pitch.quality) Pitch.quality.quiet();
    T.cancel(ctx.scope);
    ctx.stopLoops();
    if (ctx.def.exit) ctx.def.exit(ctx);
    if (ctx.def.reset) ctx.def.reset(ctx);
    if (ctx.def.steps) Pitch.seq.clear(ctx.root, ctx.def.steps);
    setBeatClasses(ctx, -1, true);
    state.beat = -1;
    if (ctx.def.enter) ctx.def.enter(ctx);
    applyBeat(ctx, 0, false);
    state.beat = 0;
    updateTone();
    emit('change');
  }

  /* Rehearsal „Präsentation von Anfang starten": scene 1 standby, not started. */
  function resetToStart() {
    goTo(0, -1, { instant: true, allowStandby: true, replay: true });
    state.started = false;
    emit('reset');
  }

  /* P: pause every timeline job and every running CSS transition/animation. */
  function pause() {
    if (state.paused || Pitch.modes.isPdf) return;
    state.paused = true;
    T.pause();
    // Flush pending style changes first, so transitions triggered in this frame exist and pause too.
    reflow(stageEl);
    state.pausedAnims = document.getAnimations().filter(function (a) { return a.playState === 'running' || a.pending; });
    state.pausedAnims.forEach(function (a) { a.pause(); });
    document.documentElement.classList.add('is-paused');
    emit('pause');
  }
  function resume() {
    if (!state.paused) return;
    state.paused = false;
    state.pausedAnims.forEach(function (a) { try { a.play(); } catch (_) {} });
    state.pausedAnims = [];
    T.resume();
    document.documentElement.classList.remove('is-paused');
    emit('pause');
  }
  function togglePause() { if (state.paused) resume(); else pause(); }

  /* Fit the fixed 1920 x 1080 stage into the viewport (letterboxed, centred). */
  function fit() {
    if (Pitch.modes.isPdf) return fitPdf();
    const vw = global.innerWidth, vh = global.innerHeight;
    if (!vw || !vh) return;
    scale = Math.min(vw / STAGE_W, vh / STAGE_H);
    stageEl.style.setProperty('--stage-scale', String(scale));
    stageEl.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
    for (let i = 0; i < ctxs.length; i++) {
      const ctx = ctxs[i];
      if (ctx.root.classList.contains('is-mounted') && ctx.def.resize) ctx.def.resize(ctx);
    }
    if (ctxs.length && state.index >= 0) schedulePrewarm(1200);
    emit('resize');
  }

  /* PDF mode on screen: the stacked pages scaled to the window width (print uses 1:1 pages). */
  function fitPdf() {
    const s = Math.min(1, (global.innerWidth - 32) / STAGE_W);
    const pages = Math.max(1, stageEl ? stageEl.querySelectorAll('.scene').length : defs.length);
    document.documentElement.style.setProperty('--pdf-scale', String(Math.max(0.1, s)));
    document.documentElement.style.setProperty('--pdf-height', Math.ceil(pages * (STAGE_H + 24) * s + 32) + 'px');
  }

  /* The beats a scene contributes to the PDF: def.pdfBeats (several pages), else def.pdfBeat,
     else its last beat. */
  function pdfBeatsOf(def) {
    if (Array.isArray(def.pdfBeats) && def.pdfBeats.length) return def.pdfBeats.slice();
    return [def.pdfBeat != null ? def.pdfBeat : def.beats.length - 1];
  }

  /* PDF mode: one page per listed beat, every page mounted at once in its settled state, no loops.
     A scene with several PDF beats gets one extra section per beat (a fresh build of the same
     scene, so pages never share DOM or canvases). Pages carry data-pdf-page (1-based) for
     tools/export-pdf.js, which screenshots each page and assembles the PDF from those images. */
  function initPdf() {
    scale = 1;
    let pageNo = 0;
    ctxs.forEach(function (base, i) {
      const def = base.def;
      let anchor = base.root;
      pdfBeatsOf(def).forEach(function (beat, k) {
        let ctx = base;
        if (k > 0) {
          const root = base.root.cloneNode(false);
          root.id = base.root.id + '-b' + beat;
          root.innerHTML = '';
          anchor.parentNode.insertBefore(root, anchor.nextSibling);
          anchor = root;
          ctx = makeCtx(def, root);
          if (def.build) def.build(ctx);
        }
        pageNo += 1;
        ctx.root.dataset.pdfPage = String(pageNo);
        ctx.root.dataset.pdfBeat = def.beats[beat] || String(beat);
        ctx.root.classList.add('is-instant');
        ctx.root.classList.add('is-mounted', 'is-active');
        ctx.root.removeAttribute('aria-hidden');
        if (def.reset) def.reset(ctx);
        if (def.resize) def.resize(ctx);
        if (def.enter) def.enter(ctx);
        state.index = i;
        applyBeat(ctx, beat, true);
        state.beat = beat;
        ctx.stopLoops();
        T.cancel(ctx.scope);
        reflow(ctx.root);
        ctx.root.classList.remove('is-instant');
      });
    });
    fitPdf();
    global.addEventListener('resize', fitPdf);
    document.documentElement.classList.add('pdf-ready');
  }

  function init(opts) {
    opts = opts || {};
    stageEl = document.getElementById('stage');
    defs.sort(function (a, b) { return a.number - b.number; });
    defs.forEach(function (def) {
      const root = document.getElementById('scene-' + def.id);
      const ctx = makeCtx(def, root);
      ctxs.push(ctx);
      root.setAttribute('aria-hidden', 'true');
      if (def.build) def.build(ctx);
    });
    if (Pitch.modes.isPdf) { initPdf(); return; }
    fit();
    let resizeQueued = false;
    global.addEventListener('resize', function () {
      if (resizeQueued) return;
      resizeQueued = true;
      global.requestAnimationFrame(function () { resizeQueued = false; fit(); });
    });
    // A hidden tab must not let CSS (wall clock) run ahead of the paused timeline.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && !state.paused) settleCurrent();
    });
    let startIndex = Math.max(0, Math.min(defs.length - 1, (opts.scene || 1) - 1));
    if (opts.sceneId) {
      const found = defs.findIndex(function (d) { return d.id === opts.sceneId; });
      if (found >= 0) startIndex = found;
    }
    if (opts.beat != null) goTo(startIndex, opts.beat, { instant: true, allowStandby: true });
    else goTo(startIndex, startIndex === 0 ? -1 : 0, { instant: true, allowStandby: true });
    if (opts.started) state.started = true;
    global.setTimeout(warmLater, 2500);
    global.setTimeout(prewarm, 450);
  }

  /* Read-only diagnostics for rehearsal and the automated review (no side effects). */
  function inspect() {
    return {
      state: snapshot(),
      scale: scale,
      mounted: ctxs.filter(function (c) { return c.root.classList.contains('is-mounted'); }).map(function (c) { return c.def.id; }),
      leaving: Array.from(leaving.keys()).map(function (i) { return defs[i].id; }),
      lifecycle: JSON.parse(JSON.stringify(life)),
      cores: ctxs.reduce(function (o, c) {
        const list = coresOf(c);
        if (list.length) o[c.def.id] = list.map(function (core) { const m = core.memory(); m.fx = Object.assign({}, core.fx); return m; });
        return o;
      }, {}),
      running: state.index >= 0 ? isRunning(ctxs[state.index]) : false,
      timeline: T.debugCounts()
    };
  }

  Pitch.registerScene = registerScene;
  Pitch.controller = Object.freeze({
    init: init,
    on: on,
    snapshot: snapshot,
    goTo: goTo,
    next: next,
    prev: prev,
    restart: restart,
    resetToStart: resetToStart,
    settle: settleCurrent,
    togglePause: togglePause,
    pause: pause,
    resume: resume,
    refit: fit,
    inspect: inspect,
    scenes: function () { return defs.slice(); },
    scale: function () { return scale; },
    beatTotal: function () { return defs.reduce(function (n, d) { return n + d.beats.length; }, 0); }
  });
})(window);
