/*
 * Focus Mode+ Pitch · live-presentation recovery (accidental reload).
 *
 * After every settled navigation the current position is written to sessionStorage (this browser
 * tab only; it disappears when the tab closes; never sent anywhere): scene id, beat, mode, whether
 * the presentation had started, the rehearsal clock and a timestamp. Nothing else is stored, no
 * notes, no content. Pause is never restored.
 *
 * Policy (explicit, so stale state never surprises the presenter):
 *   reload (F5, Cmd+R, browser crash recovery) in live, recording or rehearsal mode
 *                     -> restore the saved beat in its settled final state (no replay of earlier
 *                        animations, no half-finished transition).
 *   ?resume=1         -> restore the saved beat on any navigation (also review mode).
 *   ?reset=1          -> clear the saved state and start at scene 1 (the flag is then removed from
 *                        the address bar, so a later accidental reload restores instead of wiping).
 *   fresh open        -> start at scene 1 (standby). In rehearsal the overlay says that a saved
 *                        position exists and offers „Präsentation von Anfang starten".
 * Saved state older than six hours is ignored.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const KEY = 'focusModePitch.position.v1';
  const MAX_AGE_MS = 6 * 60 * 60 * 1000;

  let decision = { action: 'none', saved: null };
  let attached = false;

  function storage() {
    try { return global.sessionStorage; } catch (_) { return null; }
  }

  function read() {
    const s = storage();
    if (!s) return null;
    try {
      const raw = s.getItem(KEY);
      if (!raw) return null;
      const v = JSON.parse(raw);
      if (!v || v.v !== 1 || typeof v.sceneId !== 'string' || typeof v.beat !== 'number' || typeof v.t !== 'number') return null;
      if (Date.now() - v.t > MAX_AGE_MS || v.t > Date.now() + 60000) return null;
      return v;
    } catch (_) { return null; }
  }

  function write(snap) {
    const s = storage();
    if (!s || !snap || !snap.sceneId) return;
    const R = Pitch.rehearsal;
    const rec = {
      v: 1,
      sceneId: snap.sceneId,
      scene: snap.sceneNumber,
      beat: snap.beat,
      started: Boolean(snap.started),
      mode: Pitch.modes.mode,
      clockEpoch: R && R.clockEpoch ? R.clockEpoch() : null,
      t: Date.now()
    };
    try { s.setItem(KEY, JSON.stringify(rec)); } catch (_) {}
  }

  function clear() {
    const s = storage();
    if (s) { try { s.removeItem(KEY); } catch (_) {} }
  }

  function navigationType() {
    try {
      const e = global.performance.getEntriesByType && global.performance.getEntriesByType('navigation')[0];
      if (e && e.type) return e.type;
      if (global.performance.navigation) return global.performance.navigation.type === 1 ? 'reload' : 'navigate';
    } catch (_) {}
    return 'navigate';
  }

  /* Decide once, before the controller starts. */
  function decide() {
    const M = Pitch.modes;
    if (M.isPdf) { decision = { action: 'none', saved: null }; return decision; }
    if (M.reset) { clear(); decision = { action: 'reset', saved: null }; return decision; }
    const saved = read();
    if (!saved) { decision = { action: 'none', saved: null }; return decision; }
    if (M.resume) decision = { action: 'restore', saved: saved, why: 'resume' };
    else if (navigationType() === 'reload' && (M.isClean || M.isRehearsal)) decision = { action: 'restore', saved: saved, why: 'reload' };
    else decision = { action: 'available', saved: saved };
    return decision;
  }

  /* Persist every settled position from now on. */
  function attach() {
    if (attached || Pitch.modes.isPdf) return;
    attached = true;
    Pitch.controller.on(function (type, snap) {
      if (type === 'change' || type === 'start' || type === 'reset') write(snap);
    });
  }

  Pitch.recovery = Object.freeze({
    KEY: KEY,
    decide: decide,
    decision: function () { return decision; },
    attach: attach,
    read: read,
    clear: clear,
    navigationType: navigationType
  });
})(window);
