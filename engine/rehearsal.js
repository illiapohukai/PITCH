/*
 * Focus Mode+ Pitch · rehearsal overlays.
 *
 * Presenter overlay (T), speaker notes (N), controls help (H), the evidence appendix (E) and, with
 * ?mode=rehearsal&clickerTest=1, the clicker diagnostic panel. All overlays sit outside the stage in
 * #overlay-root (position: fixed), so they never change the stage layout. None of them exists in
 * live or recording mode (nothing is even built there), and none in PDF mode.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch = global.Pitch || {};
  const esc = function (s) { return Pitch.dom.esc(s); };
  const NOTES = global.PITCH_NOTES || {};
  const SOURCES = global.PITCH_SOURCES || [];
  const LIMIT = 300;

  const ui = {};
  const clock = { startedAt: 0, pausedAt: 0, pausedTotal: 0, running: false };
  let tickId = 0;
  let built = false;

  function markers() {
    return Pitch.controller.scenes().map(function (d) { return (NOTES[d.id] || {}).end || 0; }).filter(Boolean);
  }
  function target() { const m = markers(); return m.length ? m[m.length - 1] : 285; }

  function fmt(sec) {
    const s = Math.max(0, Math.round(sec));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function fmtDiff(sec) {
    const sign = sec > 0 ? '+' : (sec < 0 ? '−' : '±');
    return sign + fmt(Math.abs(sec));
  }

  function elapsed() {
    if (!clock.running) return 0;
    const end = clock.pausedAt || performance.now();
    return (end - clock.startedAt - clock.pausedTotal) / 1000;
  }

  function startClock() {
    if (clock.running) return;
    clock.running = true;
    clock.startedAt = performance.now();
    clock.pausedTotal = 0;
    clock.pausedAt = 0;
  }
  function resetClock() {
    clock.running = false;
    clock.startedAt = 0;
    clock.pausedAt = 0;
    clock.pausedTotal = 0;
    render();
  }
  /* Wall-clock start of the running timer (for recovery after a reload), or null. */
  function clockEpoch() {
    if (!clock.running) return null;
    return Math.round(Date.now() - elapsed() * 1000);
  }

  function helpMarkup() {
    return [
      '<aside class="ov ov-help" id="ovHelp" hidden aria-label="Steuerung">',
      '  <h2>Steuerung</h2>',
      '  <p class="ovh-main"><b>Weiter:</b> Space · Enter · → · ↓ · PageDown</p>',
      '  <p class="ovh-main"><b>Zurück:</b> Shift+Space · Backspace · ← · ↑ · PageUp</p>',
      '  <p class="ovh-main"><b>F:</b> Vollbild · <b>P:</b> Pause · <b>R:</b> Szene neu starten</p>',
      '  <p class="ovh-sub">Jede Taste = genau ein Beat. Keine Taste springt eine ganze Szene. Die Szene wechselt nur nach ihrem letzten Beat (vorwärts) bzw. vor ihrem ersten Beat (zurück).</p>',
      '  <dl>',
      '   <dt>T</dt><dd>Probe-Timer (Umschalt + T: zurücksetzen)</dd>',
      '   <dt>N</dt><dd>Sprechernotizen</dd>',
      '   <dt>E</dt><dd>Quellen-Anhang (nicht Teil der Aufnahme)</dd>',
      '   <dt>H</dt><dd>diese Hilfe</dd>',
      '   <dt>Esc</dt><dd>Overlays schließen, dann Vollbild verlassen</dd>',
      '  </dl>',
      '  <p>Live: <code>?mode=live</code> · Aufnahme: <code>?mode=recording</code> · Probe: <code>?mode=rehearsal</code> · Pulttest: <code>?mode=rehearsal&amp;clickerTest=1</code></p>',
      '</aside>'
    ].join('');
  }

  function build() {
    const root = document.getElementById('overlay-root');
    root.innerHTML = [
      '<aside class="ov ov-presenter" id="ovPresenter" hidden aria-label="Presenter">',
      '  <div class="ovp-top"><b class="ovp-time" data-k="time">0:00</b><span class="ovp-limit" data-k="limit"></span><span class="ovp-paused" data-k="paused">Pausiert</span></div>',
      '  <div class="ovp-bar" data-k="bar"><i data-k="fill"></i></div>',
      '  <div class="ovp-row"><span data-k="scene"></span><span data-k="beat"></span></div>',
      '  <div class="ovp-row"><span>Szenenziel <b data-k="target"></b></span><span data-k="diff"></span></div>',
      '  <p class="ovp-cue" data-k="cue"></p>',
      '  <p class="ovp-next"><span>Als Nächstes</span> <b data-k="next"></b></p>',
      '  <div class="ovp-rec" data-k="rec"><span data-k="recText"></span><button type="button" tabindex="-1" data-k="restartBtn">Präsentation von Anfang starten</button></div>',
      '  <p class="ovp-q" data-k="quality"></p>',
      '  <ul class="ovp-warn" data-k="warn"></ul>',
      '</aside>',
      '<aside class="ov ov-notes" id="ovNotes" hidden aria-label="Sprechernotizen">',
      '  <p class="ovn-kicker" data-k="nkicker"></p><p class="ovn-say" data-k="say"></p><p class="ovn-note" data-k="note"></p>',
      '</aside>',
      helpMarkup(),
      '<section class="ov ov-appendix" id="ovAppendix" hidden aria-label="Quellen-Anhang">',
      '  <h2>Quellen-Anhang <small>nur Probe/Review · nicht Teil der Aufnahme</small></h2>',
      '  <div class="ova-grid">' + SOURCES.map(function (s) {
        return '<article><h3>' + esc(s.title) + '</h3><p class="ova-fig">' + s.figures.map(esc).join('<br>') + '</p>' +
          '<p><b>Population:</b> ' + esc(s.population) + ' · <b>Stichprobe:</b> ' + esc(s.sample) + '</p>' +
          '<p>' + esc(s.meaning) + '</p><ul>' + s.limitations.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></article>';
      }).join('') + '</div>',
      '</section>',
      Pitch.modes.clickerTest ? [
        '<aside class="ov ov-clicker" id="ovClicker" aria-label="Pulttest">',
        '  <div class="ovc-head"><h2>Pulttest</h2><span>letzte 20 Eingaben · nur im Speicher dieses Tabs</span>',
        '  <button type="button" tabindex="-1" data-k="clearLog">Protokoll leeren</button></div>',
        '  <p class="ovc-help">Jede Pult-Taste einmal drücken. Erwartet: <b>Weiter</b> = „Nächster Beat", <b>Zurück</b> = „Vorheriger Beat", ein Druck = genau eine Zeile mit Aktion.</p>',
        '  <table><thead><tr><th>key</th><th>code</th><th>rep.</th><th>Mod.</th><th>Btn</th><th>Aktion</th><th>Δ ms</th></tr></thead><tbody data-k="clog"></tbody></table>',
        '</aside>'
      ].join('') : ''
    ].join('');
    ['ovPresenter', 'ovNotes', 'ovHelp', 'ovAppendix', 'ovClicker'].forEach(function (id) { ui[id] = document.getElementById(id); });
    root.querySelectorAll('[data-k]').forEach(function (el) { ui[el.dataset.k] = el; });
    markers().forEach(function (m, i, arr) {
      const tick = document.createElement('b');
      tick.style.left = (m / LIMIT * 100) + '%';
      tick.title = fmt(m);
      tick.textContent = i === arr.length - 1 ? fmt(m) : '';
      ui.bar.appendChild(tick);
    });
    ui.limit.textContent = '/ ' + fmt(target()) + ' Ziel · 5:00 Limit';
    ui.restartBtn.addEventListener('click', function () {
      ui.restartBtn.blur();
      Pitch.recovery.clear();
      resetClock();
      Pitch.controller.resetToStart();
      recoveryNote = 'Neu gestartet · Szene 1 bereit';
      render();
    });
    if (ui.clearLog) {
      ui.clearLog.addEventListener('click', function () { ui.clearLog.blur(); Pitch.input.clearLog(); });
      Pitch.input.onLog(renderLog);
    }
    built = true;
  }

  let recoveryNote = '';

  function renderLog() {
    if (!ui.clog) return;
    const rows = Pitch.input.log().slice().reverse();
    ui.clog.innerHTML = rows.map(function (r) {
      const cls = r.kind === 'next' ? 'is-next' : (r.kind === 'prev' ? 'is-prev' : (r.kind === 'utility' ? 'is-util' : 'is-ign'));
      return '<tr class="' + cls + '"><td>' + esc(r.key === ' ' ? 'Space' : r.key) + '</td><td>' + esc(r.code || '') + '</td><td>' + (r.repeat ? 'ja' : '') + '</td><td>' + esc(r.mods || '') +
        '</td><td>' + (r.button == null ? '' : esc(r.button)) + '</td><td>' + esc(r.action) + '</td><td>' + (r.dt == null ? '–' : r.dt) + '</td></tr>';
    }).join('');
  }

  function noteFor(snap, offset) {
    const scenes = Pitch.controller.scenes();
    let index = snap.index, beat = snap.beat + (offset || 0);
    if (beat >= scenes[index].beats.length) { index += 1; beat = 0; }
    if (index >= scenes.length) return null;
    if (beat < 0) beat = 0;
    const def = scenes[index];
    const sn = NOTES[def.id] || {};
    const bn = (sn.beats || {})[def.beats[beat]] || {};
    return { def: def, beat: beat, sceneNote: sn, note: bn };
  }

  function recoveryText() {
    if (recoveryNote) return recoveryNote;
    const d = Pitch.recovery.decision();
    const name = function (v) { return 'Szene ' + v.scene + ' · Beat ' + (v.beat < 0 ? 'Bereit' : v.beat + 1); };
    if (d.action === 'restore') return 'Wiederhergestellt nach ' + (d.why === 'resume' ? '?resume=1' : 'Neuladen') + ': ' + name(d.saved);
    if (d.action === 'available') return 'Gespeicherte Position vorhanden: ' + name(d.saved) + ' (Neuladen stellt sie wieder her)';
    if (d.action === 'reset') return 'Gespeicherte Position gelöscht (?reset=1)';
    return 'Wiederherstellung aktiv: Neuladen stellt den letzten Beat wieder her';
  }

  function render() {
    if (!ui.time) return;
    const snap = Pitch.controller.snapshot();
    const sec = elapsed();
    const goal = target();
    ui.time.textContent = fmt(sec);
    ui.time.classList.toggle('is-over', sec > goal);
    ui.fill.style.width = Math.min(100, sec / LIMIT * 100) + '%';
    ui.paused.hidden = !snap.paused;
    const cur = noteFor(snap, 0);
    const nxt = noteFor(snap, 1);
    if (!cur) return;
    const end = cur.sceneNote.end || 0;
    ui.scene.textContent = 'Szene ' + snap.sceneNumber + '/' + snap.sceneCount + ' · ' + snap.sceneTitle;
    ui.beat.textContent = snap.beat < 0 ? 'Bereit (Weiter startet)' : 'Beat ' + (snap.beat + 1) + '/' + snap.beatCount + ' · ' + snap.beatId;
    ui.target.textContent = fmt(end);
    const diff = clock.running ? sec - end : 0;
    ui.diff.textContent = clock.running ? fmtDiff(diff) + (diff > 0 ? ' über Ziel' : ' Reserve') : 'Timer startet mit dem ersten Weiter';
    ui.diff.className = clock.running && diff > 0 ? 'is-over' : 'is-ok';
    ui.cue.textContent = snap.beat < 0 ? 'Kurz vorstellen, dann Weiter.' : (cur.note.cue || '');
    ui.next.textContent = snap.atEnd ? 'Ende' : (nxt ? (nxt.note.cue || nxt.def.title) : 'Ende');
    ui.nkicker.textContent = (snap.beat < 0 ? 'Vor dem Start' : snap.sceneTitle + ' · ' + snap.beatId) + ' · Ziel ' + fmt(end);
    ui.say.textContent = snap.beat < 0 ? 'Begrüßung, Name, dann Szene 1.' : (cur.note.say || '');
    ui.note.textContent = snap.beat < 0 ? '' : (cur.note.note || '');
    ui.recText.textContent = recoveryText();
    const q = Pitch.quality.info();
    ui.quality.textContent = 'Qualität: ' + q.label + (q.pinned ? ' (fest)' : '') + ' · Canvas ≤ ' + q.dprCap + '× · ' + (q.reason || '');
    const warns = Pitch.content.unresolved().map(function (w) { return 'Platzhalter offen: ' + w; });
    ui.warn.innerHTML = warns.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('');
  }

  function loop() {
    render();
    tickId = global.setTimeout(loop, 250);
  }

  function toggle(id, force) {
    const el = ui[id];
    if (!el) return;
    el.hidden = force == null ? !el.hidden : !force;
  }

  function closeAll() {
    let closed = false;
    ['ovNotes', 'ovHelp', 'ovAppendix'].forEach(function (id) { if (ui[id] && !ui[id].hidden) { ui[id].hidden = true; closed = true; } });
    return closed;
  }

  function allowed() { return built && !Pitch.modes.isClean && !Pitch.modes.isPdf; }

  function init() {
    if (Pitch.modes.isClean || Pitch.modes.isPdf) return;
    build();
    // Recovery after a reload continues the rehearsal clock where it was.
    const d = Pitch.recovery.decision();
    if (d.action === 'restore' && d.saved.started && typeof d.saved.clockEpoch === 'number') {
      const ago = Date.now() - d.saved.clockEpoch;
      if (ago >= 0 && ago < 6 * 3600 * 1000) { clock.running = true; clock.startedAt = performance.now() - ago; }
    }
    if (Pitch.modes.isRehearsal) {
      toggle('ovPresenter', true);
      loop();
    }
    renderLog();
    Pitch.controller.on(function (type, snap) {
      if (type === 'start') startClock();
      if (type === 'reset') resetClock();
      if (type === 'change' && recoveryNote && snap.started) recoveryNote = '';
      if (type === 'pause') {
        if (snap.paused && clock.running && !clock.pausedAt) clock.pausedAt = performance.now();
        if (!snap.paused && clock.pausedAt) { clock.pausedTotal += performance.now() - clock.pausedAt; clock.pausedAt = 0; }
      }
      render();
    });
    Pitch.quality.on(render);
  }

  Pitch.rehearsal = Object.freeze({
    init: init,
    togglePresenter: function () {
      if (!allowed()) return;
      toggle('ovPresenter');
      if (!tickId) loop();
    },
    toggleNotes: function () { if (allowed()) { toggle('ovNotes'); render(); } },
    toggleHelp: function () { if (allowed()) toggle('ovHelp'); },
    toggleAppendix: function () { if (allowed()) toggle('ovAppendix'); },
    resetClock: function () { if (allowed()) resetClock(); },
    clockEpoch: clockEpoch,
    closeAll: function () { return allowed() ? closeAll() : false; }
  });
})(window);
