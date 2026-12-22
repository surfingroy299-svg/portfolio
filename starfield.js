/* ════════════════════════════════════════════════════════════════════════════
   STARFIELD — night-sky background
   ────────────────────────────────────────────────────────────────────────────
   Opt-in per page: runs only when <body> carries data-starfield, and only this
   file and that one attribute are involved — removing either reverts the page
   with no other change.

   Two intensities, set by that attribute's value:

     data-starfield           full — the homepage, where the sky is part of what
                              the page is showing you.
     data-starfield="quiet"   the same sky one stop down — every other page,
                              where the work is the subject and the background's
                              only job is to stay out of its way. Identical seed,
                              layout and depths: leaving the homepage reads as
                              the same sky dimmed, not as a different one.

   Touch phones and tablets then take the page's intensity down a further step
   (see DEVICE below); desktop, at any window width, is left exactly as is.

   Three behaviours, in order of how often they are seen:

   1. AT REST the field is completely still. No drift, no twinkle. A background
      that moves while you read steals attention, which is the one thing this
      must not do.
   2. ON SCROLL three depth layers slide at different fractions of the scroll
      distance (0.05 / 0.12 / 0.26). Near stars travel further than far ones,
      which is what reads as depth — a telescope panning across the sky.
   3. ON FAST SCROLL each star pulls a trail along the scroll axis, its length
      set by scroll velocity: the same smear a camera records of a night sky or
      a lit highway. The trail thins out sharply as it lengthens and the star
      stays a point at its head, so the field reads as moving light rather than
      as falling rain. CFG.maxStreak caps the length, so a flick — or the long
      programmatic scroll behind every "Contact" click — stays a smear instead
      of turning into a hyperspace jump.

   Velocity has a fast attack and a slow release, so the field reacts at once
   and then settles over ~250ms rather than snapping back to dots.

   Cost: one fixed canvas, a few hundred dots. rAF runs only while the field is
   moving and stops once it settles; nothing runs on a hidden tab. With JS off,
   or prefers-reduced-motion, the page is a plain dark surface (reduced-motion
   still gets the sky — just no travel and no streaks).
   ════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  if (!document.body || !document.body.hasAttribute('data-starfield')) return;

  var canvas = document.createElement('canvas');
  var ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;                                   // no 2d context → dark surface, nothing broken

  // ── Tuning ────────────────────────────────────────────────────────────────
  // Every number that decides how the sky feels lives here.
  var CFG = {
    density:   1 / 5600,   // stars per px² of field — ~240 visible on a 1440×900 window
    minStars:  55,
    maxStars:  900,
    layers: [              // depth = fraction of the scroll distance the layer travels
      { depth: 0.05, r: [0.45, 0.80], a: [0.18, 0.34], share: 0.46 },   // far
      { depth: 0.12, r: [0.60, 1.05], a: [0.28, 0.52], share: 0.34 },   // mid
      { depth: 0.26, r: [0.80, 1.45], a: [0.40, 0.74], share: 0.20 }    // near
    ],
    beacons:    0.05,      // share of the stars that carry a soft halo — a few points of
                           // focus, scaled to the field so a phone gets 5 and not 7
    beaconR:    [1.30, 1.90],
    beaconA:    [0.72, 0.92],
    beaconGlow: [0.09, 0.14],
    exposure:  1.35,       // shutter exaggeration: streak length per px of travel
    maxStreak: 26,         // px — the ceiling that keeps a fast flick tasteful
    tailScale: 5,          // px — how fast a lengthening trail gives up its light
    tailCurve: 1.15,       // the falloff's steepness — see the note at the draw call
    maxDelta:  150,        // px/frame — velocity clamp, so a jump cannot spike the streaks
    attackMs:  45,         // velocity low-pass, speeding up — a time constant, not a
    releaseMs: 95,         // per-frame factor, so a 30fps phone settles in the same
                           // quarter-second a 120Hz laptop does. The attack is
                           // deliberately not instant: one wheel notch is a single
                           // 100px frame, and at a shorter constant that lone jolt
                           // alone would throw two thirds of the full trail across
                           // the screen while someone is just reading. Sustained
                           // speed still saturates within a few frames, so the
                           // effect answers to travel rather than to a twitch.
    restVel:   0.5,        // px/frame — below this a trail is sub-pixel: stop the loop
    starColor: '#eef3ff'   // near-white with a cold cast; all colour comes from the base
  };

  // ── Page intensity ────────────────────────────────────────────────────────
  // Quiet mode scales the light and leaves the composition alone. Halos take the
  // deepest cut of all: a halo exists to be a point of focus, and a point of
  // focus is the one thing a case-study page must not spend on its background.
  // Trails get shorter as well as fainter — the tail falloff makes a short trail
  // brighter per pixel, so length and alpha together are what actually lower the
  // total light thrown: ~18px at 0.6 alpha is 59% of the homepage's 26px.
  var QUIET = (document.body.getAttribute('data-starfield') || '').trim() === 'quiet';
  var PAGE = QUIET
    ? { a: 0.60, glow: 0.35, exposure: 0.80, streak: 18 / 26, density: 1 }
    : { a: 1,    glow: 1,    exposure: 1,    streak: 1,       density: 1 };

  // ── Device intensity ──────────────────────────────────────────────────────
  // On a phone the sky sits beside smaller text, and touch momentum keeps the
  // scroll fast for whole seconds, so trails stay lit far longer than under a
  // wheel. Touch devices get the same sky turned down: dimmer, fewer stars and,
  // above all, shorter trails. Parallax is left alone — that is the quiet,
  // atmospheric movement worth keeping. Gated on a coarse pointer without hover,
  // so a narrow desktop window keeps the desktop sky exactly as it is.
  // These multiply on top of PAGE, so the homepage stays brighter than the rest.
  var DEVICE = {
    desktop: { a: 1,    glow: 1,   exposure: 1,    streak: 1,   density: 1   },
    tablet:  { a: 0.82, glow: 0.7, exposure: 0.85, streak: 0.8, density: 1   },
    mobile:  { a: 0.65, glow: 0.5, exposure: 0.7,  streak: 0.6, density: 0.8 }
  };
  // On a touch device no star drops below this, so quiet pages, already one
  // stop down, keep a visible far layer instead of fading to nothing. It sits
  // under every desktop value, so desktop is never touched by it.
  var TOUCH_MIN_A = 0.10;

  var touchMQ  = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : null;
  var mobileMQ = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  function deviceTier() {
    if (!touchMQ || !touchMQ.matches) return 'desktop';
    return mobileMQ && mobileMQ.matches ? 'mobile' : 'tablet';
  }

  // Every tuned value is rebuilt from the untouched originals, so a rotation
  // from phone to tablet width never compounds one reduction on another.
  var BASE = JSON.parse(JSON.stringify(CFG));
  var tier = '';
  function tune(t) {
    var d = DEVICE[t];
    var k = PAGE.a * d.a;
    for (var i = 0; i < CFG.layers.length; i++) {
      var ba = BASE.layers[i].a;
      CFG.layers[i].a = [ba[0] * k, ba[1] * k];
    }
    CFG.beaconA    = [BASE.beaconA[0] * k, BASE.beaconA[1] * k];
    CFG.beaconGlow = [BASE.beaconGlow[0] * PAGE.glow * d.glow, BASE.beaconGlow[1] * PAGE.glow * d.glow];
    CFG.exposure   = BASE.exposure  * PAGE.exposure * d.exposure;
    CFG.maxStreak  = BASE.maxStreak * PAGE.streak   * d.streak;
    CFG.density    = BASE.density   * PAGE.density  * d.density;
    CFG.minA       = t === 'desktop' ? 0 : TOUCH_MIN_A;
    tier = t;
  }

  var TAU = Math.PI * 2;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // Seeded PRNG — the layout is identical on every load, so the composition is
  // a deliberate one rather than a new roll of the dice each visit.
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // ── State ─────────────────────────────────────────────────────────────────
  var stars = [];
  var fieldW = 0, fieldH = 0;      // the star field's own coordinate space; stars wrap inside it
  var builtW = 0, builtH = 0;      // the viewport the field was built for
  var vw = 0, vh = 0, dpr = 1;
  var scrollY = 0, lastY = 0, vel = 0;
  var raf = 0, running = false, lastT = 0;
  var halo = null;                 // pre-rendered glow sprite for the beacons
  var MARGIN = CFG.maxStreak + 24; // draw-skip slack, so streaks and halos never clip at the edges

  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function stillMode() { return !!(reduce && reduce.matches); }

  function scrollTop() {
    return window.pageYOffset || document.documentElement.scrollTop || 0;
  }

  // ── Field ─────────────────────────────────────────────────────────────────
  // The field is built a little larger than the viewport. That margin is what
  // absorbs iOS showing and hiding its address bar: the viewport grows by ~80px
  // without leaving an empty band, and without rebuilding — a rebuild would
  // visibly reshuffle every star mid-scroll.
  function buildField() {
    fieldW = vw + 120;
    fieldH = vh + 240;
    builtW = vw; builtH = vh;

    var rnd = mulberry32(0x5EED57A4);
    var total = Math.round(clamp(fieldW * fieldH * CFG.density, CFG.minStars, CFG.maxStars));
    stars = [];

    // Placement is stratified, not uniformly random: each layer gets a grid and
    // one star lands at a random point inside each cell. Pure randomness clumps —
    // it leaves a cluster in one corner and a bare patch in another, which reads
    // as a mistake rather than as a sky. A jittered grid stays even at a glance
    // and still irregular close up, which is how a real sky reads.
    function scatter(n, place) {
      var cols = Math.max(1, Math.round(Math.sqrt(n * fieldW / fieldH)));
      var rows = Math.max(1, Math.ceil(n / cols));
      var cw = fieldW / cols, ch = fieldH / rows;
      for (var i = 0; i < n; i++) {
        place(((i % cols) + rnd()) * cw, (Math.floor(i / cols) + rnd()) * ch);
      }
    }

    for (var li = 0; li < CFG.layers.length; li++) {
      (function (L) {
        scatter(Math.round(total * L.share), function (x, y) {
          stars.push({
            x: x, y: y,
            r: lerp(L.r[0], L.r[1], rnd()),
            a: Math.max(CFG.minA, lerp(L.a[0], L.a[1], rnd())),
            d: L.depth,
            glow: 0
          });
        });
      })(CFG.layers[li]);
    }

    // Beacons sit on the near layer: slightly larger, brighter, with a halo.
    // Spread across their own coarse grid so they never bunch into one corner.
    scatter(Math.max(3, Math.round(total * CFG.beacons)), function (x, y) {
      stars.push({
        x: x, y: y,
        r: lerp(CFG.beaconR[0], CFG.beaconR[1], rnd()),
        a: lerp(CFG.beaconA[0], CFG.beaconA[1], rnd()),
        d: CFG.layers[2].depth,
        glow: lerp(CFG.beaconGlow[0], CFG.beaconGlow[1], rnd())
      });
    });
  }

  // One halo sprite, drawn scaled per beacon — cheaper and smoother than a
  // fresh radial gradient (or shadowBlur) every frame.
  function buildHalo() {
    var size = 64;
    halo = document.createElement('canvas');
    halo.width = halo.height = size;
    var hctx = halo.getContext('2d');
    var g = hctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0,    'rgba(238, 243, 255, 1)');
    g.addColorStop(0.28, 'rgba(238, 243, 255, 0.34)');
    g.addColorStop(1,    'rgba(238, 243, 255, 0)');
    hctx.fillStyle = g;
    hctx.fillRect(0, 0, size, size);
  }

  // ── Size ──────────────────────────────────────────────────────────────────
  function resize() {
    // Measured from the canvas's own box rather than from window.innerHeight.
    // A fixed element is laid out against the layout viewport, which on iOS is
    // not the same height as the visual viewport while the toolbar is showing —
    // sizing from innerHeight would leave an unpainted, starless strip along the
    // bottom edge exactly when the toolbar retracts.
    var rect = canvas.getBoundingClientRect();
    vw = Math.round(rect.width)  || window.innerWidth;
    vh = Math.round(rect.height) || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);   // capped: a 3× phone gains nothing here

    canvas.width  = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);            // draw in CSS px from here on

    // Rebuild only on a real change of shape — a width shift or a viewport that
    // has outgrown the field. Height alone (the address bar) never rebuilds.
    var t = deviceTier();
    var tierChanged = t !== tier;
    if (tierChanged) tune(t);
    var needsBuild = !stars.length || tierChanged ||
                     Math.abs(vw - builtW) > builtW * 0.18 ||
                     vh > fieldH - 60 ||
                     vh < builtH * 0.55;
    if (needsBuild) buildField();
  }

  // ── Draw ──────────────────────────────────────────────────────────────────
  function draw() {
    ctx.clearRect(0, 0, vw, vh);

    var dir = vel >= 0 ? 1 : -1;      // the trail falls behind the travel
    var speed = Math.abs(vel);
    var fill = CFG.starColor;

    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.lineCap = 'round';

    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];

      if (s.x > vw + MARGIN) continue;                 // off to the right of a narrowed window

      // Parallax: the field slides against the page, scaled by the layer's depth.
      var y = (s.y - scrollY * s.d) % fieldH;
      if (y < 0) y += fieldH;
      if (y > vh + MARGIN) continue;

      var len = speed * s.d * CFG.exposure;
      if (len > CFG.maxStreak) len = CFG.maxStreak;
      var t = len / CFG.maxStreak;

      if (s.glow && halo) {
        var hs = s.r * 11;
        ctx.globalAlpha = s.glow * (1 - 0.6 * t);
        ctx.drawImage(halo, s.x - hs / 2, y - hs / 2, hs, hs);
      }

      if (len < 0.7) {
        ctx.globalAlpha = s.a;
        ctx.beginPath();
        ctx.arc(s.x, y, s.r, 0, TAU);
        ctx.fill();
        continue;
      }

      // A star does not get brighter by moving. The same light spread over a
      // longer path has to thin out, and the honest rate is steep: conserving
      // it exactly puts a 26px trail at roughly 7% of the dot it came from.
      // tailCurve lands just above that — bright enough to read, far below the
      // level where parallel strokes stop being a smear and start being rain.
      ctx.globalAlpha = s.a * Math.pow(1 / (1 + len / CFG.tailScale), CFG.tailCurve);
      ctx.lineWidth = s.r * 1.5;
      ctx.beginPath();
      ctx.moveTo(s.x, y);
      ctx.lineTo(s.x, y + dir * len);
      ctx.stroke();

      // The star itself stays a point at the head of that trail. That is how a
      // moving light actually reads — a bright head pulling a fading tail — and
      // it keeps the field legible as stars however fast the page is moving.
      ctx.globalAlpha = s.a * (1 - 0.25 * t);
      ctx.beginPath();
      ctx.arc(s.x, y, s.r * (1 - 0.2 * t), 0, TAU);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
  }

  // ── Loop ──────────────────────────────────────────────────────────────────
  function frame(now) {
    raf = 0;

    var dt = clamp(now - lastT, 1, 64);   // ms, capped so a stalled tab cannot snap
    lastT = now;

    var y = scrollTop();
    var delta = clamp(y - lastY, -CFG.maxDelta, CFG.maxDelta);
    lastY = y;
    scrollY = y;

    // Fast attack, slow release — the field answers immediately, then settles.
    // Driven by elapsed time rather than frame count, so the settle lasts the
    // same quarter-second whatever rate the device is actually painting at.
    var tau = Math.abs(delta) > Math.abs(vel) ? CFG.attackMs : CFG.releaseMs;
    vel += (delta - vel) * (1 - Math.exp(-dt / tau));

    if (Math.abs(vel) <= CFG.restVel) { vel = 0; running = false; }

    draw();
    if (running) raf = requestAnimationFrame(frame);
  }

  function wake() {
    if (running || document.hidden || stillMode()) return;
    running = true;
    lastT = (window.performance && performance.now()) || Date.now();
    raf = requestAnimationFrame(frame);
  }

  // A restored scroll position (back button, bfcache, #hash load) must not be
  // read as one enormous frame of travel.
  function reseat() {
    lastY = scrollTop();
    // In still mode the field is pinned at offset 0 and must stay there: a
    // Contact click or a return to the tab would otherwise reseat it to the
    // current scroll position and leave every layer parked at a parallax
    // offset, which is travel — exactly what reduced motion asked us not to do.
    scrollY = stillMode() ? 0 : lastY;
    vel = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    running = false;
    draw();
  }

  function onResize() {
    resize();
    if (!running) draw();
  }

  // ── Motion preference ─────────────────────────────────────────────────────
  // Reduced motion keeps the sky and drops the travel: no parallax, no streaks.
  var scrollBound = false;
  function applyMotionPreference() {
    if (stillMode()) {
      if (scrollBound) { window.removeEventListener('scroll', wake); scrollBound = false; }
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      running = false;
      vel = 0; scrollY = 0;
      draw();
    } else {
      if (!scrollBound) { window.addEventListener('scroll', wake, { passive: true }); scrollBound = true; }
      reseat();
    }
  }

  // ── Boot ──────────────────────────────────────────────────────────────────
  canvas.className = 'starfield';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.insertBefore(canvas, document.body.firstChild);

  buildHalo();
  resize();
  applyMotionPreference();

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  window.addEventListener('pageshow', reseat);
  window.addEventListener('hashchange', reseat);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      running = false;
    } else {
      reseat();
    }
  });

  if (reduce) {
    if (reduce.addEventListener) reduce.addEventListener('change', applyMotionPreference);
    else if (reduce.addListener) reduce.addListener(applyMotionPreference);
  }
})();
