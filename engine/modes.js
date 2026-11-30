/*
 * Focus Mode+ Pitch · modes.
 *
 *   ?mode=live       Live stage presentation (MacBook, projector, clicker). Identical to recording:
 *                    clean stage, no overlays, no notes, no timer, no labels, no diagnostics; the
 *                    cursor hides after inactivity; overlay keys (T, N, H, E) do nothing.
 *   ?mode=recording  Loom / Meet / OBS capture. Same clean stage as live.
 *   ?mode=rehearsal  Presenter overlay (elapsed time, scene and beat, target, cues, warnings,
 *                    recovery state, quality tier), speaker notes (N) and the camera-safe outline.
 *                    &clickerTest=1 adds the clicker diagnostic panel (rehearsal only).
 *   ?mode=pdf        Static export: one settled representative state per scene, one 16:9 page each,
 *                    no controls, no overlays, no animation (print / „Als PDF sichern").
 *   (none)/review    Clean stage; overlays can be toggled (T, N, H, E).
 *
 * Other parameters: ?scene=4&beat=2 (review deep link: 1-based scene, 0-based beat),
 * ?motion=reduced (force the reduced-motion path), ?safe=show (outline the camera-safe area),
 * ?resume=1 (restore the last saved beat of this tab), ?reset=1 (clear it and start at scene 1),
 * ?click=1 (a primary mouse click advances one beat: for clickers that act as a mouse),
 * ?quality=high|balanced|mobile (pin the rendering tier, see quality.js).
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const params = new URLSearchParams(global.location.search);
  const raw = (params.get('mode') || 'review').toLowerCase();
  const MODES = ['recording', 'live', 'rehearsal', 'pdf'];
  const mode = MODES.indexOf(raw) >= 0 ? raw : 'review';
  const html = document.documentElement;
  const flag = function (k) { const v = params.get(k); return v === '1' || v === 'true' || v === ''; };

  const mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const forced = (params.get('motion') || '').toLowerCase() === 'reduced';
  const isPdf = mode === 'pdf';

  const modes = {
    mode: mode,
    isRecording: mode === 'recording',
    isLive: mode === 'live',
    isClean: mode === 'recording' || mode === 'live', // nothing but the stage, ever
    isRehearsal: mode === 'rehearsal',
    isPdf: isPdf,
    // PDF renders settled states only: it takes the reduced-motion path (no loops, no travel).
    reducedMotion: isPdf || forced || Boolean(mq && mq.matches),
    startScene: params.has('scene') ? parseInt(params.get('scene'), 10) || 1 : null,
    startBeat: params.has('beat') ? parseInt(params.get('beat'), 10) : null,
    showSafe: params.get('safe') === 'show',
    clickerTest: mode === 'rehearsal' && params.has('clickerTest') && flag('clickerTest'),
    clickAdvance: params.has('click') && flag('click'),
    resume: params.has('resume') && flag('resume'),
    reset: params.has('reset') && flag('reset')
  };
  if (isNaN(modes.startBeat)) modes.startBeat = null;

  html.classList.add('mode-' + mode);
  if (modes.isClean) html.classList.add('mode-clean');
  html.classList.toggle('reduced-motion', modes.reducedMotion);
  if (mq && !forced && !isPdf && mq.addEventListener) {
    mq.addEventListener('change', function (e) {
      modes.reducedMotion = e.matches;
      html.classList.toggle('reduced-motion', e.matches);
    });
  }

  /* Camera-safe area from the content file (stage pixels). */
  function applySafeArea() {
    const safe = (global.PITCH_CONTENT && global.PITCH_CONTENT.cameraSafeArea) || { width: 320, height: 220 };
    html.style.setProperty('--safe-w', safe.width + 'px');
    html.style.setProperty('--safe-h', safe.height + 'px');
    html.classList.toggle('show-safe', !isPdf && (modes.isRehearsal || modes.showSafe));
  }

  /* Live / recording: hide the cursor after 1.5 s without pointer movement; movement shows it again. */
  function cursorHiding() {
    if (!modes.isClean) return;
    let timer = 0;
    function arm() {
      html.classList.remove('cursor-hidden');
      global.clearTimeout(timer);
      timer = global.setTimeout(function () { html.classList.add('cursor-hidden'); }, 1500);
    }
    global.addEventListener('pointermove', arm, { passive: true });
    global.addEventListener('pointerdown', arm, { passive: true });
    arm();
  }

  /* One-shot URL flags must not survive an accidental reload (a kept ?reset=1 would wipe the
     position again), so they are removed from the address bar once read. */
  function stripOneShot() {
    if (!modes.reset || !global.history || !global.history.replaceState) return;
    params.delete('reset');
    const q = params.toString();
    try { global.history.replaceState(null, '', global.location.pathname + (q ? '?' + q : '') + global.location.hash); } catch (_) {}
  }

  modes.init = function () {
    applySafeArea();
    cursorHiding();
    stripOneShot();
  };

  Pitch.modes = modes;
})(window);
