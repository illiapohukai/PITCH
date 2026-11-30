/*
 * Scene 7 · Final CTA. One presenter press reveals the complete closing composition; its short
 * entry sequence (≈ 3 s) then plays on its own:
 *   the dark stage, the Cosmic Core forming as the portal (orbits, dust, stars), the kicker
 *   „Nächster Schritt · Android-Pilot", the closing statement
 *   „Nicht die nächsten Features. / Die ersten echten Nutzer." and the astronaut floating in near
 *   the portal.
 * No QR code, no pilot percentages or interview targets, no fixed number of pilot places and no
 * fixed pilot duration are shown.
 */
(function (global) {
  'use strict';

  const Pitch = global.Pitch, ui = Pitch.ui, esc = Pitch.dom.esc, C = Pitch.content.data;

  const PORTAL = { x: 1400, y: 572, R: 236 };

  function build(ctx) {
    Pitch.dom.mount(ctx.root, [
      '<div class="pl-bg"></div>',
      '<canvas class="pl-backdrop"></canvas>',
      '<canvas class="pl-core"></canvas>',
      '<span class="pl-astro-wrap">' + ui.astronaut('h146 pl-astro') + '</span>',
      '<div class="pl-close on-dark">' + ui.kicker(C.closingKicker || 'Nächster Schritt · Android-Pilot') +
        '<h2 class="display pl-final"><span>' + esc(C.closingLineA || 'Nicht die nächsten Features.') + '</span>' +
        '<span class="pl-final-b">' + esc(C.closingLineB || 'Die ersten echten Nutzer.') + '</span></h2></div>'
    ].join(''));
    ctx.core = Pitch.FocusCore.create(ctx.q('.pl-core'), ctx.q('.pl-backdrop'), { seed: 7, density: 0.85 });
  }

  function coreOpts(ctx) { return { w: 1920, h: 1080, dpr: Pitch.quality.canvasDpr(ctx.stageScale()), cx: PORTAL.x, cy: PORTAL.y, R: PORTAL.R }; }

  function resize(ctx) {
    ctx.core.layout(coreOpts(ctx));
    ctx.core.render(Pitch.timeline.now() / 1000);
  }

  function run(ctx) {
    ctx.stopLoops();
    if (ctx.reduced()) { ctx.core.render(7.4); return; }
    ctx.loop(function (time) { ctx.core.tick(time / 1000); });
  }

  const ON = { core: 1, g: 1, detail: 1, orbit: 1, dust: 1, stars: 1, seed: 0, alpha: 1, inflow: 0, tempo: 0.8 };

  function apply(ctx, beat, opts) {
    if (beat === 0 && !opts.instant && !ctx.reduced()) {
      ctx.core.set({ core: 1, g: 0, detail: 0, orbit: 0, dust: 0, stars: 0, seed: 0, alpha: 1, inflow: 0, tempo: 0.8 });
      run(ctx);
      ctx.tween({ delay: 250, dur: 700, ease: 'out', update: function (e) { ctx.core.set({ seed: e, g: 0.2 * e }); } });
      ctx.tween({ delay: 800, dur: 1300, ease: 'out', update: function (e) { ctx.core.set({ g: 0.2 + 0.8 * e, detail: e, seed: 1 - e }); } });
      ctx.tween({ delay: 1200, dur: 1700, ease: 'out', update: function (e) { ctx.core.set({ orbit: e, dust: e, stars: e }); } });
    } else {
      ctx.core.set(ON);
      ctx.core.render(Pitch.timeline.now() / 1000);
      run(ctx);
    }
  }

  function reset(ctx) {
    ctx.stopLoops();
    ctx.core.set({ core: 0, g: 0, detail: 0, orbit: 0, dust: 0, stars: 0, seed: 0 });
    ctx.core.render(0);
  }

  Pitch.registerScene({
    id: 'pilot', number: 7, title: 'Finaler Aufruf', beats: ['close'],
    assets: ['./assets/operator/orbit-standing.png'],
    cores: function (ctx) { return [ctx.core]; },
    tone: function () { return 'aubergine'; },
    build: build, apply: apply, reset: reset, resize: resize,
    prewarm: function (ctx) { return ctx.core.prepare(coreOpts(ctx)); },
    exit: function (ctx) { ctx.stopLoops(); }
  });
})(window);
