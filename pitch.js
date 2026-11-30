/*
 * Focus Mode+ Pitch · bootstrap.
 * Waits for the local font so the first frame never re-flows, decides about recovery (reload,
 * ?resume=1, ?reset=1), then starts the controller, overlays and input.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch;
  let started = false;

  function start() {
    if (started) return;
    started = true;
    Pitch.modes.init();
    const rec = Pitch.recovery.decide();
    const opts = { scene: Pitch.modes.startScene, beat: Pitch.modes.startBeat };
    if (rec.action === 'restore') {
      opts.scene = null;
      opts.sceneId = rec.saved.sceneId;
      opts.beat = rec.saved.beat;
      opts.started = rec.saved.started;
    } else if (rec.action === 'reset') {
      opts.scene = null;
      opts.beat = null;
    }
    Pitch.controller.init(opts);
    Pitch.recovery.attach();
    Pitch.rehearsal.init();
    Pitch.input.init();
    document.documentElement.classList.add('is-ready');
    global.__pitchReady = true;
  }

  const fonts = document.fonts;
  if (fonts && fonts.load) {
    Promise.race([
      Promise.all([fonts.load('900 100px "Inter Pitch"'), fonts.load('600 30px "Inter Pitch"')]),
      new Promise(function (resolve) { global.setTimeout(resolve, 1500); })
    ]).then(start, start);
  } else {
    start();
  }
})(window);
