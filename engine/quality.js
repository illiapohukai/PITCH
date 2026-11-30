/*
 * Focus Mode+ Pitch · adaptive rendering quality.
 *
 * Three tiers. They change only decorative cost, never content, timing, beats or presenter controls:
 *
 *   high      Desktop High (default on laptops and desktops, the MacBook stage target): full
 *             particle count, Core canvas up to 2x device pixels, every frame rendered.
 *   balanced  Slightly fewer decorative dust particles, canvas up to 1.5x. Same Core identity, same
 *             transition timing, same key visual moments.
 *   mobile    Mobile Safe (touch-first devices): canvas backing capped at 1x for full-stage canvases
 *             (1.5x for the small scene-3 Core), fewer decorative dust particles, the Core canvas
 *             redrawn at up to ~30 fps. The primary orbit, the timer and all scene content stay.
 *
 * Start tier: ?quality=high|balanced|mobile pins a tier (no adaptation). Otherwise a touch-first
 * device (coarse pointer, no hover) starts in mobile, a device reporting <= 2 GB memory in balanced,
 * everything else in high. Only these two coarse signals are read; nothing is stored or sent.
 *
 * Adaptation: while a canvas loop runs, sustained slow frames (average frame interval > 40 ms over
 * 2 s, i.e. below ~25 fps, ignoring single stalls and the first 1.2 s after a beat change) step the
 * tier down once per 6 s. It never steps up during a run. Particle share and frame pacing change at
 * once; a new canvas resolution applies at the next canvas layout (next scene entry or resize), so a
 * quality change never resets a scene, a sequence or the timer.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const params = new URLSearchParams(global.location.search);

  const TIERS = {
    high: { id: 'high', label: 'Desktop High', dprCap: 2, smallDprCap: 2, dust: 1, inflow: 1, frameMs: 0 },
    balanced: { id: 'balanced', label: 'Balanced', dprCap: 1.5, smallDprCap: 2, dust: 0.8, inflow: 0.9, frameMs: 0 },
    mobile: { id: 'mobile', label: 'Mobile Safe', dprCap: 1, smallDprCap: 1.5, dust: 0.55, inflow: 0.7, frameMs: 31 },
    print: { id: 'print', label: 'PDF / Druck', dprCap: 1.5, smallDprCap: 2, dust: 1, inflow: 1, frameMs: 0 }
  };
  const ORDER = ['high', 'balanced', 'mobile'];

  const SLOW_AVG_MS = 40;
  const WINDOW_MS = 2000;
  const STALL_MS = 250;
  const SETTLE_MS = 1200;
  const COOLDOWN_MS = 6000;

  function mq(q) { return Boolean(global.matchMedia && global.matchMedia(q).matches); }

  function initialTier() {
    const mode = (params.get('mode') || '').toLowerCase();
    if (mode === 'pdf') return { tier: 'print', pinned: true, reason: 'PDF-Modus' };
    const forced = (params.get('quality') || '').toLowerCase();
    if (TIERS[forced] && forced !== 'print') return { tier: forced, pinned: true, reason: 'per URL festgelegt' };
    if (mq('(pointer: coarse)') && !mq('(hover: hover)')) return { tier: 'mobile', pinned: false, reason: 'Touch-Gerät' };
    const mem = global.navigator && global.navigator.deviceMemory;
    if (typeof mem === 'number' && mem > 0 && mem <= 2) return { tier: 'balanced', pinned: false, reason: 'wenig Arbeitsspeicher' };
    return { tier: 'high', pinned: false, reason: 'Standard' };
  }

  const start = initialTier();
  const state = {
    tier: start.tier,
    pinned: start.pinned,
    reason: start.reason,
    steps: [],
    quietUntil: 0,
    cooldownUntil: 0,
    win: { start: -1, frames: 0, sum: 0 }
  };
  const listeners = [];

  function t() { return TIERS[state.tier]; }

  /* Canvas backing ratio for a canvas laid out in stage pixels: the device pixels it actually
     covers (stage scale x devicePixelRatio), capped by the tier and quantized up to 0.25 steps so
     small viewport changes (a mobile URL bar) never re-allocate the canvas. Never below 0.5. */
  function canvasDpr(stageScale, kind) {
    const dev = global.devicePixelRatio || 1;
    const cap = kind === 'small' ? t().smallDprCap : t().dprCap;
    if (state.tier === 'print') return cap; // print pages are sharper than any screen preview
    const want = Math.max(0.5, (stageScale || 1) * dev);
    return Math.min(cap, Math.ceil(want * 4 - 1e-6) / 4);
  }

  function stepDown(reason) {
    if (state.pinned) return false;
    const i = ORDER.indexOf(state.tier);
    if (i < 0 || i >= ORDER.length - 1) return false;
    const from = state.tier;
    state.tier = ORDER[i + 1];
    state.steps.push({ from: from, to: state.tier, reason: reason || '' });
    state.reason = 'herabgestuft: ' + (reason || '');
    listeners.forEach(function (fn) { fn(info()); });
    return true;
  }

  /* Called by the timeline once per frame while a canvas loop runs (dt in ms, now = performance.now()). */
  function sample(dt, now) {
    if (state.pinned || now < state.quietUntil || now < state.cooldownUntil) { state.win.start = -1; return; }
    if (dt > STALL_MS) return; // one stall (screenshot, decode, tab switch) is not a slow device
    const w = state.win;
    if (w.start < 0) { w.start = now; w.frames = 0; w.sum = 0; return; }
    w.frames += 1;
    w.sum += dt;
    if (now - w.start < WINDOW_MS) return;
    const avg = w.sum / Math.max(1, w.frames);
    w.start = -1;
    if (w.frames >= 20 && avg > SLOW_AVG_MS) {
      if (stepDown('Ø ' + avg.toFixed(0) + ' ms pro Frame')) state.cooldownUntil = now + COOLDOWN_MS;
    }
  }

  /* A beat or scene change bakes canvases and starts transitions: do not judge those frames. */
  function quiet() { state.quietUntil = performance.now() + SETTLE_MS; state.win.start = -1; }

  function info() {
    return { tier: state.tier, label: t().label, pinned: state.pinned, reason: state.reason, steps: state.steps.slice(), dprCap: t().dprCap, dust: t().dust, frameMs: t().frameMs };
  }

  document.documentElement.dataset.quality = state.tier;
  listeners.push(function (i) { document.documentElement.dataset.quality = i.tier; });

  Pitch.quality = Object.freeze({
    TIERS: TIERS,
    canvasDpr: canvasDpr,
    dust: function () { return t().dust; },
    inflow: function () { return t().inflow; },
    frameMs: function () { return t().frameMs; },
    tier: function () { return state.tier; },
    sample: sample,
    quiet: quiet,
    stepDown: stepDown,
    info: info,
    on: function (fn) { listeners.push(fn); }
  });
})(window);
