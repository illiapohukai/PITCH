/*
 * Focus Mode+ Pitch · unified clicker / keyboard / pointer input adapter.
 *
 * One mental model: every forward input = exactly one beat forward, every backward input = exactly
 * one beat back. No ordinary input jumps a scene or a chapter.
 *
 *   Weiter   Space · Enter · → · ↓ · PageDown · MediaTrackNext · (touch: tap right 60 %)
 *            · (mouse primary click only with ?click=1, for clickers that act as a mouse)
 *   Zurück   Shift+Space · Backspace · ← · ↑ · PageUp · MediaTrackPrevious · (touch: tap left 40 %)
 *            · (right click only with ?click=1)
 *   Utility  R restart scene · F fullscreen · P pause · T timer (Shift+T reset) · N notes · H help ·
 *            E evidence appendix · Esc close overlays / leave fullscreen. Utility keys never navigate.
 *
 * Protection against one physical press producing two beats:
 *   - auto-repeat (event.repeat) never navigates, so holding a button cannot rush the pitch;
 *   - the same key pressed again without a keyup within 500 ms counts as held;
 *   - any two navigation inputs closer than 260 ms (keyboard, touch, click in any mix) count as one
 *     press: the second is ignored. Deliberate fast navigation (≈ 4 presses per second) still works;
 *   - the browser default of every navigation key is prevented (no scrolling, no Backspace history
 *     navigation, no focused-button activation, no focus movement), on keydown and keyup.
 * If a beat is still animating when forward arrives, the controller settles it and then advances
 * exactly one beat.
 *
 * Also blocked on stage (not in review mode for F5): F5 / Shift+F5 (the „start slideshow" button
 * of many clickers would otherwise reload the page), Alt/Cmd + ←/→ (browser history), Tab,
 * drag, text selection, double-click zoom, pull-to-refresh and overscroll.
 *
 * The last 20 inputs (key, code, repeat, modifiers, button, interpreted action, time since the
 * previous input) are kept in memory for the rehearsal clicker diagnostic (?mode=rehearsal&
 * clickerTest=1). They are never stored or sent anywhere.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const DEBOUNCE_MS = 260;
  const HELD_MS = 500;
  const LOG_MAX = 20;

  const FORWARD = { ' ': 1, Spacebar: 1, Enter: 1, ArrowRight: 1, Right: 1, ArrowDown: 1, Down: 1, PageDown: 1, MediaTrackNext: 1, MediaNextTrack: 1 };
  const BACK = { Backspace: 1, ArrowLeft: 1, Left: 1, ArrowUp: 1, Up: 1, PageUp: 1, MediaTrackPrevious: 1, MediaPreviousTrack: 1 };
  const LABEL = { next: 'Nächster Beat', prev: 'Vorheriger Beat', end: 'Nächster Beat · Ende erreicht', start: 'Vorheriger Beat · schon am Anfang', busy: 'Ignoriert · Übergang läuft' };

  let lastNavAt = -Infinity;
  let lastInputAt = 0;
  const held = new Map(); // key id -> time of its keydown (until keyup)
  const log = [];
  const logListeners = [];

  function nowMs() { return performance.now(); }

  function mods(e) {
    const m = [];
    if (e.shiftKey) m.push('Shift');
    if (e.ctrlKey) m.push('Ctrl');
    if (e.altKey) m.push('Alt');
    if (e.metaKey) m.push('Cmd');
    return m.join('+');
  }

  function record(entry) {
    const t = nowMs();
    entry.dt = lastInputAt ? Math.round(t - lastInputAt) : null;
    entry.at = t;
    lastInputAt = t;
    log.push(entry);
    while (log.length > LOG_MAX) log.shift();
    logListeners.forEach(function (fn) { try { fn(entry, log); } catch (_) {} });
  }

  function keyId(e) { return (e.code || '') + '|' + (e.key || ''); }

  /* Classify one keydown without side effects: 'next' | 'prev' | 'utility:x' | 'block' | null. */
  function classify(e) {
    const key = e.key;
    const isSpace = key === ' ' || key === 'Spacebar' || e.code === 'Space';
    if ((e.altKey || e.metaKey) && (key === 'ArrowLeft' || key === 'ArrowRight' || key === '[' || key === ']')) return 'block:history';
    if (e.ctrlKey || e.metaKey || e.altKey) return null; // browser shortcuts stay with the browser
    if (isSpace) return e.shiftKey ? 'prev' : 'next';
    if (FORWARD[key]) return 'next';
    if (BACK[key]) return 'prev';
    if (key === 'F5') return 'block:reload';
    if (key === 'Tab') return 'block:focus';
    switch (key) {
      case 'r': case 'R': return 'utility:restart';
      case 'f': case 'F': return 'utility:fullscreen';
      case 'p': case 'P': return 'utility:pause';
      case 't': return 'utility:timer';
      case 'T': return 'utility:timer-reset';
      case 'n': case 'N': return 'utility:notes';
      case 'h': case 'H': return 'utility:help';
      case 'e': case 'E': return 'utility:appendix';
      case 'Escape': case 'Esc': return 'utility:escape';
      case 'b': case 'B': case '.': case 'w': case 'W': return 'ignore:blackout';
      default: return null;
    }
  }

  /* The single navigation gate for every input source. */
  function navigate(dir, entry) {
    const t = nowMs();
    if (t - lastNavAt < DEBOUNCE_MS) {
      entry.action = 'Ignoriert · Doppelauslösung (' + Math.round(t - lastNavAt) + ' ms)';
      entry.kind = 'ignored';
      return false;
    }
    lastNavAt = t;
    const C = Pitch.controller;
    const r = dir > 0 ? C.next() : C.prev();
    entry.action = LABEL[r] || (dir > 0 ? LABEL.next : LABEL.prev);
    entry.kind = r === 'busy' ? 'ignored' : (dir > 0 ? 'next' : 'prev');
    return true;
  }

  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }

  function toggleFullscreen() {
    const d = document, el = d.documentElement;
    try {
      if (fsElement()) {
        const exit = d.exitFullscreen || d.webkitExitFullscreen;
        const p = exit && exit.call(d);
        if (p && p.catch) p.catch(function () {});
      } else {
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        const p = req && req.call(el, { navigationUI: 'hide' });
        if (p && p.catch) p.catch(function () {});
      }
    } catch (_) {}
  }

  /* After fullscreen changes or the window regains focus: no element keeps focus, so the next
     clicker press reaches the presentation and never activates a control. */
  function refocus() {
    held.clear();
    const a = document.activeElement;
    if (a && a !== document.body && a.blur) a.blur();
    try { global.focus(); } catch (_) {}
  }

  function utility(name, e) {
    const C = Pitch.controller, R = Pitch.rehearsal;
    switch (name) {
      case 'restart': C.restart(); return 'Utility · Szene neu starten';
      case 'fullscreen': toggleFullscreen(); return 'Utility · Vollbild';
      case 'pause': C.togglePause(); return 'Utility · Pause';
      case 'timer': R.togglePresenter(); return 'Utility · Timer';
      case 'timer-reset': R.resetClock(); return 'Utility · Timer zurücksetzen';
      case 'notes': R.toggleNotes(); return 'Utility · Notizen';
      case 'help': R.toggleHelp(); return 'Utility · Hilfe';
      case 'appendix': R.toggleAppendix(); return 'Utility · Quellen';
      case 'escape':
        if (!R.closeAll() && fsElement()) toggleFullscreen();
        return 'Utility · Esc';
      default: return 'Utility';
    }
  }

  function onKeyDown(e) {
    if (Pitch.modes.isPdf) return;
    const kind = classify(e);
    const entry = { type: 'keydown', key: e.key, code: e.code, repeat: Boolean(e.repeat), mods: mods(e), button: null, kind: 'ignored', action: 'Ignoriert' };
    const stop = function () { e.preventDefault(); e.stopPropagation(); };
    if (!kind) {
      entry.action = 'Ignoriert · nicht belegt';
      if (Pitch.modes.isClean && e.key === 'ContextMenu') stop();
      record(entry);
      return;
    }
    if (kind === 'next' || kind === 'prev') {
      stop();
      const id = keyId(e);
      const t = nowMs();
      if (e.repeat) { entry.action = 'Ignoriert · gehalten (Auto-Repeat)'; record(entry); return; }
      if (held.has(id) && t - held.get(id) < HELD_MS) { entry.action = 'Ignoriert · gehalten (kein keyup)'; record(entry); return; }
      held.set(id, t);
      navigate(kind === 'next' ? 1 : -1, entry);
      record(entry);
      return;
    }
    if (kind.indexOf('block:') === 0) {
      const what = kind.slice(6);
      if (what === 'reload' && Pitch.modes.mode === 'review') { entry.action = 'Ignoriert · Neuladen erlaubt (Review)'; record(entry); return; }
      stop();
      entry.action = what === 'reload' ? 'Blockiert · F5 würde neu laden' : (what === 'history' ? 'Blockiert · Browser-Verlauf' : 'Blockiert · Fokuswechsel');
      record(entry);
      return;
    }
    if (kind.indexOf('ignore:') === 0) {
      stop();
      entry.action = 'Ignoriert · Blackout-Taste (nicht belegt)';
      record(entry);
      return;
    }
    // Utility keys never navigate and ignore auto-repeat.
    if (kind === 'utility:escape') { if (!e.repeat) { entry.kind = 'utility'; entry.action = utility('escape', e); } record(entry); return; }
    stop();
    if (e.repeat) { entry.action = 'Ignoriert · gehalten (Auto-Repeat)'; record(entry); return; }
    entry.kind = 'utility';
    entry.action = utility(kind.slice(8), e);
    record(entry);
  }

  function onKeyUp(e) {
    if (Pitch.modes.isPdf) return;
    held.delete(keyId(e));
    const kind = classify(e);
    if (kind === 'next' || kind === 'prev' || (kind && kind.indexOf('block:') === 0 && Pitch.modes.mode !== 'review')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onPointerUp(e) {
    if (Pitch.modes.isPdf) return;
    if (e.target && e.target.closest && e.target.closest('.ov')) return;
    const entry = { type: 'pointer', key: e.pointerType || 'mouse', code: '', repeat: false, mods: mods(e), button: e.button, kind: 'ignored', action: 'Ignoriert' };
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      const x = e.clientX / Math.max(1, global.innerWidth);
      navigate(x > 0.4 ? 1 : -1, entry);
    } else if (!Pitch.modes.clickAdvance) {
      entry.action = 'Ignoriert · Mausklick aus (?click=1 aktiviert)';
    } else if (e.button === 0) {
      navigate(1, entry);
    } else if (e.button === 2) {
      navigate(-1, entry);
    } else entry.action = 'Ignoriert · Maustaste ' + e.button;
    record(entry);
  }

  function guardBrowser() {
    const clean = Pitch.modes.isClean;
    const prevent = function (e) { if (!(e.target && e.target.closest && e.target.closest('.ov'))) e.preventDefault(); };
    document.addEventListener('dragstart', function (e) { e.preventDefault(); });
    document.addEventListener('selectstart', prevent);
    document.addEventListener('dblclick', prevent);
    // Pull-to-refresh and overscroll would reload or move the stage on touch screens.
    document.addEventListener('touchmove', prevent, { passive: false });
    if (clean || Pitch.modes.clickAdvance) document.addEventListener('contextmenu', prevent);
    document.addEventListener('fullscreenchange', refocus);
    document.addEventListener('webkitfullscreenchange', refocus);
    global.addEventListener('focus', function () { held.clear(); });
    global.addEventListener('blur', function () { held.clear(); });
    document.addEventListener('visibilitychange', function () { held.clear(); });
  }

  Pitch.input = Object.freeze({
    DEBOUNCE_MS: DEBOUNCE_MS,
    init: function () {
      if (Pitch.modes.isPdf) return;
      global.addEventListener('keydown', onKeyDown, true);
      global.addEventListener('keyup', onKeyUp, true);
      global.addEventListener('pointerup', onPointerUp, { passive: true });
      guardBrowser();
    },
    log: function () { return log.slice(); },
    clearLog: function () { log.length = 0; lastInputAt = 0; logListeners.forEach(function (fn) { try { fn(null, log); } catch (_) {} }); },
    onLog: function (fn) { logListeners.push(fn); },
    classify: classify,
    toggleFullscreen: toggleFullscreen,
    isFullscreen: function () { return Boolean(fsElement()); }
  });
})(window);
