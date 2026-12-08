/* Home hero: the photo fades in on load, then becomes a 3D scene pinned
   behind the page: scrolling flies the camera over the hill and up into the sky, which
   stays on as the backdrop for the rest of the page (html.sky). Also drives
   the clear -> frosted navigation bar. Dependency-free. */
(function () {
  var box = document.getElementById('hero-stage');
  var root = document.documentElement;

  /* --- nav: clear over the hero and the sky flight, frosted once the
         first content panel reaches it --- */
  var nav = document.querySelector('.nav.nav-overlay');
  function onScroll() {
    if (!nav) return;
    var limit = 24;
    var panel = root.classList.contains('sky') && document.querySelector('.sky-panel');
    if (panel) limit = panel.getBoundingClientRect().top + window.scrollY - nav.offsetHeight;
    else if (box) limit = box.offsetHeight - nav.offsetHeight - 8;
    nav.classList.toggle('scrolled', window.scrollY > limit);
  }
  if (nav) {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  }

  function noSky() { root.classList.remove('sky'); onScroll(); }

  if (!box) { noSky(); return; }

  var stage = box.querySelector('.hero-stage') || box;   /* what the canvases fill */
  var img = box.querySelector('.hero-photo');

  /* vertical cover-crop of the photo, read from the CSS object-position so
     media-query reframing (very wide screens) keeps the canvases aligned */
  function cropY() {
    var v = parseFloat((getComputedStyle(img).objectPosition || '').split(' ')[1]);
    return isNaN(v) ? 0.7 : v / 100;
  }
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* the sky flight needs WebGL; without it the page stays plain paper */
  var glCanvas = box.querySelector('canvas.parallax');
  var gl = null;
  if (!reduceMotion && glCanvas) {
    gl = glCanvas.getContext('webgl', { antialias: false }) ||
         glCanvas.getContext('experimental-webgl');
  }
  if (!gl) noSky();

  /* photo in (CSS fades it), then the 3D layer takes over from an
     identical first frame */
  function finish() {
    img.style.opacity = 1;
    box.classList.add('ready');
    startParallax();
  }

  /* ==================================================================
     Spatial photo: WebGL depth parallax + scroll-driven camera flight.
     A per-pixel ray-march through the depth map (parallax occlusion
     mapping): near things genuinely slide over far ones instead of the
     whole photo rubber-warping.
       - pointer / device tilt / slow idle orbit: lateral camera moves
       - scroll: the camera dollies forward over the hill (near ground
         rushes past, the house grows) while tilting up and zooming into
         the clouds, which then stay behind the rest of the page;
         scrolling back up flies back out
     Depth maps: Depth Anything V2 (Large), 1 = near, 0 = sky.
     ================================================================== */
  var parallaxStarted = false;

  var OVERSCAN = 1.08;      /* zoom-in that hides the edges the camera reveals */
  var FOCUS = 0.42;         /* depth that stays put: near swings one way, sky the other */
  var AMP_X = 0.064;        /* max lateral camera travel, fraction of width */
  var AMP_Y = 0.036;        /* max vertical camera travel, fraction of height */
  var ASCENT = 0.75;        /* scroll to reach the sky, in hero (screen) heights */
  var DOLLY_MAX = 0.8;      /* how far the camera travels into the scene */
  var ZOOM_END = 1.45;      /* minimum zoom once parked in the sky */

  function startParallax() {
    if (parallaxStarted || !gl) return;
    parallaxStarted = true;
    if (!img.naturalWidth) { noSky(); return; }

    var depthImg = new Image();
    depthImg.onload = function () { initGL(depthImg); };
    depthImg.onerror = function () {
      /* flat fallback: no depth, but the flight still pans and zooms */
      var flat = document.createElement('canvas');
      flat.width = flat.height = 2;
      initGL(flat);
    };
    depthImg.src = /hero-mobile/.test(img.currentSrc)
      ? './assets/img/hero-mobile-depth.png'
      : './assets/img/hero-depth.png';
  }

  /* Where the sky ends and where the hill meets the horizon, read from the
     depth map so the flight adapts if the photo is ever swapped. */
  function analyzeDepth(src) {
    var sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    var cw = 64, ch = Math.max(2, Math.round(64 * sh / sw));
    var c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    var x = c.getContext('2d');
    x.drawImage(src, 0, 0, cw, ch);
    var px = x.getImageData(0, 0, cw, ch).data;
    function near(i, j) { return px[(j * cw + i) * 4] > 30; }
    var top = -1, ground = -1, gi = Math.round(cw * 0.6);
    for (var j = 0; j < ch && top < 0; j++)
      for (var i = Math.round(cw * 0.1); i < Math.round(cw * 0.9); i++)
        if (near(i, j)) { top = j; break; }
    for (var k = 0; k < ch; k++) if (near(gi, k)) { ground = k; break; }
    return {
      limit: top < 0 ? 0.5 : top / ch,          /* first non-sky row, as a fraction */
      cx: 0.6,
      cy: ground < 0 ? 0.66 : ground / ch       /* the point the camera flies toward */
    };
  }

  function initGL(depthSrc) {
    var sky = analyzeDepth(depthSrc);

    var vsrc =
      'attribute vec2 aPos;varying vec2 vUv;' +
      'void main(){vUv=aPos*0.5+0.5;gl_Position=vec4(aPos,0.,1.);}';
    var fsrc =
      '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
      'varying vec2 vUv;' +
      'uniform sampler2D uTex;uniform sampler2D uDepth;' +
      'uniform vec2 uScale;uniform vec2 uShift;' +   /* screen uv -> photo uv (camera crop) */
      'uniform vec2 uOff;uniform vec2 uC;uniform float uDolly;' +
      'uniform float uFocus;uniform float uSteps;' +
      /* where a surface at depth z, seen at photo uv b, comes from:
         dolly magnifies about the target C by 1/(1-dolly*z) (near grows
         fastest, sky not at all); the lateral camera shifts by off*(z-focus) */
      'vec2 src(vec2 b,vec2 off,float z){return uC+(b-uC)*(1.0-uDolly*z)-off*(z-uFocus);}' +
      'void main(){' +
      '  vec2 b=vUv*uScale+uShift;' +
      '  vec2 off=uOff*uScale;' +
      /* march from the nearest layer back; the first surface hit is visible */
      '  vec2 pc=src(b,off,1.0);' +
      '  float pd=texture2D(uDepth,pc).r-1.0;' +
      '  vec2 hit=pc;' +
      '  if(pd<0.0){' +
      '    for(int i=1;i<=80;i++){' +
      '      float fi=float(i);' +
      '      if(fi>uSteps)break;' +
      '      float z=1.0-fi/uSteps;' +
      '      vec2 c=src(b,off,z);' +
      '      float d=texture2D(uDepth,c).r-z;' +
      '      hit=c;' +
      '      if(d>=0.0){hit=mix(pc,c,pd/(pd-d));break;}' +   /* refine between layers */
      '      pc=c;pd=d;' +
      '    }' +
      '  }' +
      '  gl_FragColor=texture2D(uTex,hit);' +
      '}';

    function shader(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, vsrc));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fsrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { noSky(); return; }
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    function texture(unit, image) {
      var t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    texture(0, img);
    texture(1, depthSrc);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.uniform1i(gl.getUniformLocation(prog, 'uDepth'), 1);
    gl.uniform1f(gl.getUniformLocation(prog, 'uFocus'), FOCUS);
    /* uv space is bottom-left; image measurements are from the top */
    gl.uniform2f(gl.getUniformLocation(prog, 'uC'), sky.cx, 1 - sky.cy);

    var uOff = gl.getUniformLocation(prog, 'uOff');
    var uDolly = gl.getUniformLocation(prog, 'uDolly');
    var uSteps = gl.getUniformLocation(prog, 'uSteps');
    var uScale = gl.getUniformLocation(prog, 'uScale');
    var uShift = gl.getUniformLocation(prog, 'uShift');

    var W = 1, H = 1, CROP = 0.7;
    function fit() {
      W = stage.clientWidth; H = stage.clientHeight;
      CROP = cropY();
      /* the photo is ~1.2k px; rendering far past that only costs GPU */
      var dpr = Math.min(window.devicePixelRatio || 1, 2,
        Math.max(1, 1.5 * img.naturalWidth / W));
      glCanvas.width = Math.round(W * dpr);
      glCanvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    }
    fit();
    window.addEventListener('resize', fit);

    function ease(k) { return k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k); }

    /* camera crop for flight progress pe: from the cover-fit hero framing
       to a zoomed window parked entirely inside the sky */
    function camera(pe, intro) {
      var iw = img.naturalWidth, ih = img.naturalHeight;
      var s = Math.max(W / iw, H / ih);
      var sw0 = W / s, sh0 = H / s;
      var skyBottom = ih * (sky.limit - 0.03);
      var zEnd = Math.max(ZOOM_END, sh0 / skyBottom);
      var zoom = 1 + (OVERSCAN - 1) * intro + (zEnd - OVERSCAN) * ease(pe);
      var sw = sw0 / zoom, sh = sh0 / zoom;
      var y0 = (ih - sh0) * CROP + sh0 / 2;
      var y1 = skyBottom - sh / 2;
      /* tilt up only once the camera is well into the scene */
      var y = y0 + (y1 - y0) * ease((pe - 0.32) / 0.68);
      y = Math.max(sh / 2, Math.min(ih - sh / 2, y));
      gl.uniform2f(uScale, sw / iw, sh / ih);
      gl.uniform2f(uShift, (iw - sw) / 2 / iw, 1 - (y + sh / 2) / ih);
    }

    /* --- inputs, each normalized to -1..1 --- */
    var px = 0, py = 0, lastPointer = -1e9;
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      px = (e.clientX / window.innerWidth) * 2 - 1;
      py = (e.clientY / window.innerHeight) * 2 - 1;
      lastPointer = performance.now();
    }, { passive: true });

    var tiltX = 0, tiltY = 0, lastTilt = -1e9, tilt0 = null;
    window.addEventListener('deviceorientation', function (e) {
      if (e.gamma == null || e.beta == null) return;
      if (!tilt0) tilt0 = { g: e.gamma, b: e.beta };   /* how the phone is held now = neutral */
      tiltX = Math.max(-1, Math.min(1, (e.gamma - tilt0.g) / 18));
      tiltY = Math.max(-1, Math.min(1, (e.beta - tilt0.b) / 18));
      lastTilt = performance.now();
    }, { passive: true });

    glCanvas.style.opacity = 1;

    var t0 = performance.now(), prev = t0;
    var cx = 0, cy = 0, idleW = 0, flight = 0, lastAscend = '';

    function tick(now) {
      now = now || performance.now();
      var dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      var t = (now - t0) / 1000;
      /* settle in: start pixel-identical to the static photo, then ease
         into the overscan, the motion and (if scrolled) the flight */
      var intro = ease(t / 1.6);

      /* source: pointer, else tilt, else a slow Lissajous orbit */
      var tx, ty, active;
      if (now - lastPointer < 2500) { tx = px; ty = py; active = true; }
      else if (now - lastTilt < 1000) { tx = tiltX; ty = tiltY; active = true; }
      else { tx = cx; ty = cy; active = false; }
      idleW += ((active ? 0 : 1) - idleW) * (1 - Math.exp(-dt * 0.8));
      var ox = Math.sin(t * 0.32) * 0.75, oy = Math.sin(t * 0.21 + 1.3) * 0.55;
      tx += (ox - tx) * idleW;
      ty += (oy - ty) * idleW;
      var k = 1 - Math.exp(-dt * 3.2);               /* weighty, frame-rate independent */
      cx += (tx - cx) * k;
      cy += (ty - cy) * k;

      /* flight progress from scroll: up into the sky over the first ASCENT
         screens, then the sky stays for the rest of the page, footer
         included. Smoothed so wheel steps glide. */
      var up = Math.min(1, Math.max(0,
        window.scrollY / (Math.max(1, box.offsetHeight) * ASCENT)));
      flight += (up - flight) * (1 - Math.exp(-dt * 5));
      if (Math.abs(up - flight) < 1e-3) flight = up;
      var pe = flight * intro;
      /* content fades in as the sky takes over (CSS reads --ascend) */
      var a = pe.toFixed(3);
      if (a !== lastAscend) { root.style.setProperty('--ascend', a); lastAscend = a; }

      var calm = 1 - 0.65 * pe;                       /* gentler drift behind content */
      var offX = -cx * AMP_X * intro * calm;           /* camera follows the pointer */
      var offY = cy * AMP_Y * intro * calm;
      var dolly = DOLLY_MAX * ease(pe / 0.55);         /* fly forward first */

      camera(pe, intro);
      gl.uniform2f(uOff, offX, offY);
      gl.uniform1f(uDolly, dolly);
      /* march resolution scales with how far the layers are spread, in pixels */
      var spread = Math.abs(offX) * W + Math.abs(offY) * H + dolly * 0.8 * Math.max(W, H);
      gl.uniform1f(uSteps, Math.max(8, Math.min(80, Math.ceil(spread / 3))));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    /* next frame, so the photo's fade-in always plays */
    requestAnimationFrame(function () { requestAnimationFrame(finish); });
  }
  if (img.complete && img.naturalWidth) start();
  else {
    img.addEventListener('load', start);
    img.addEventListener('error', start);
  }
})();
