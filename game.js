/* IA — «Road Beast»: سباق موتوسيكلات بمنظر من ورا الدراجة.
   الطريق بيتحسب بإسقاط بسيط (pseudo-3D) على canvas، من غير صور ولا مكتبات،
   وبيشتغل أوفلاين لأن الـservice worker بيخزن الملفات.
   الميل من DeviceOrientationEvent، وفيه أسهم لمس بديلة بتشتغل من غير أي إذن.
   المنطق الصافي (الميل، Speed، الانحناء، المدى) في motocore.js. */
(function () {
  'use strict';

  var C = window.iaMotoCore;
  /* ---------- سبرايتات مظلَّلة (bake) ---------- */
  var SPR = { player: null, rival: null, car: null, ready: false };
  var SPR_SRC = { player: 'assets/player.png', rival: 'assets/rival.png', car: 'assets/car.png' };
  var SPR_FRAME = { player: { w: 240, h: 320, n: 13 }, rival: { w: 200, h: 260, n: 20 }, car: { w: 300, h: 260, n: 9 } };
  var FRAMES = { player: [], rival: [], car: [] };
  function sliceSheet(k, im) {
    var f = SPR_FRAME[k];
    for (var i = 0; i < f.n; i++) {
      var cv2 = document.createElement('canvas');
      cv2.width = f.w; cv2.height = f.h;
      cv2.getContext('2d').drawImage(im, i * f.w, 0, f.w, f.h, 0, 0, f.w, f.h);
      FRAMES[k].push(cv2);
    }
  }
  function loadSprites() {
    var keys = Object.keys(SPR_SRC), left = keys.length;
    keys.forEach(function (k) {
      var im = new Image();
      im.onload = function () { sliceSheet(k, im); SPR[k] = im; if (--left === 0) SPR.ready = true; };
      im.onerror = function () { if (--left === 0) SPR.ready = false; };
      im.src = SPR_SRC[k];
    });
  }
  window.__sprDebug = function () { return { ready: SPR.ready, p: SPR.player && SPR.player.naturalWidth, r: SPR.rival && SPR.rival.naturalWidth, c: SPR.car && SPR.car.naturalWidth }; };
  function hashIdx(str, n) {
    var h = 0;
    for (var i = 0; i < String(str).length; i++) h = (h * 31 + String(str).charCodeAt(i)) & 0xffff;
    return h % n;
  }
  /* يرسم فريم من شيت، والقاعدة تحت-النص */
  function drawFrame(which, idx, x, y, targetH, rot) {
    var list = FRAMES[which];
    if (!list || !list.length) return false;
    var cv2 = list[Math.max(0, Math.min(list.length - 1, idx))];
    var f = SPR_FRAME[which];
    var scale = targetH / f.h;
    var w = f.w * scale, h = f.h * scale;
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(cv2, 0, 0, f.w, f.h, -w / 2, -h, w, h);
    ctx.restore();
    return true;
  }

  var canvas = document.getElementById('game');
  var stage = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var scoreEl = document.getElementById('score');
  var speedEl = document.getElementById('speed');
  var heartsEl = document.getElementById('hearts');
  var overlay = document.getElementById('overlay');
  var ovTitle = document.getElementById('ovTitle');
  var ovText = document.getElementById('ovText');
  var ovScore = document.getElementById('ovScore');
  var ovSub = document.getElementById('ovSub');
  var ovBtn = document.getElementById('ovBtn');
  var permBtn = document.getElementById('permBtn');
  var permNote = document.getElementById('permNote');
  var tiltBox = document.getElementById('tiltBox');
  var tiltDot = document.getElementById('tiltDot');
  var btnPause = document.getElementById('btnPause');
  var toastEl = document.getElementById('toast');
  var hudEl = document.querySelector('.hud');
  var stickEl = document.getElementById('stick');
  var knobEl = document.getElementById('stickKnob');
  var rpad = document.getElementById('rpad');
  var punchBtn = document.getElementById('punchBtn');
  var kickBtn = document.getElementById('kickBtn');
  var ovExit = document.getElementById('ovExit');
  var btnCal = document.getElementById('btnCal');
  var btnTiltToggle = document.getElementById('btnTiltToggle');
  var ctlRow = null;
  var btnPerm = document.getElementById('btnPerm');
  var tiltTrack = document.getElementById('tiltTrack');
  var toastEl = document.getElementById('toast');

  /* ---------- ثوابت ---------- */
  var Z_NEAR = 1.2, Z_FAR = 175, SAMPLES = 58;
  var ROAD_HALF = 4.6;        // نص عرض الطريق بالمتر
  var CAM_H = 1.6;            // ارتفاع الكاميرا
  var CAM_BACK = 2.6;         // الكاميرا ورا الدراجة بكام متر
  var BIKE_M = 1.8;          // طول الدراجة والراكب بالمتر
  var CURVE_K = 0.0072;       // قوة انحناء الطريق
  var MAX_X = 1.35;           // أقصى مسافة عن نص الطريق (١ = حدود الطريق)
  var STEER_RATE = 1.05;      // وحدة/ثانية عند توجيه كامل (أثقل من الأول زي الريفرنس)
  var DRIFT = 0.18;           // الطريق بيزقّك لبره في اللفة
  var CRASH_T = 1.5;
  var RAMP_KMH_S = 60;
  var BEST_KEY = 'ia.moto.best.v1';
  var PERM_KEY = 'ia.moto.perm.v1';
  var CAL_KEY = 'ia.moto.cal.v1';
  var TILT_ON_KEY = 'ia.moto.tiltenabled.v1';
  var CAR_COLORS = ['#6d3b34', '#3f4a63', '#4a4a46', '#5c4a2e', '#3c4f49'];

  /* ---------- حالة ---------- */
  var W = 0, H = 0, dpr = 1, cx = 0, horizon = 0, focal = 900;
  var skyGrad = null, groundGrad = null, vignette = null;
  var state = 'ready';          // ready | playing | crash | over | paused
  var distance = 0, speedKmh = 0, targetKmh = C.START_KMH;
  var playerX = 0, steer = 0, touchSteer = 0, tiltSteer = 0;
  var hearts = 3, knockouts = 0, score = 0, best = 0;
  var objects = [], nextSpawnAt = 20;
  var crashT = 0, shake = 0, flash = 0, punchT = 0, punchCd = 0;
  var lean = 0, leanVel = 0, wheel = 0, grade = 0, susp = 0;
  var LIFT = 90;    // الراكب بيقف 90px فوق قاع الكانفس عشان الدايرتين يبقى لهم مساحة
  var graceT = 0;              // ثواني حصانة بعد الخبطة: مفيش تصادم تاني على طول
  var gasOn = false, brakeOn = false;     // للتوافق: أي بنزين/فرامل أصلًا
  var gasAmt = 0, brakeAmt = 0;           // 0..1 تناظري من الجويستيك
  var punchCdL = 0, punchCdR = 0, punchDir = 1;
  /* إحساس Road Rash: زخم جانبي بدل ما البايك يتنقل فجأة، وترنّح بعد الخبطة */
  var pushVel = 0, wobble = 0, staggerT = 0, bumpCd = 0;
  var crashSpeed = 0, crashRot = 0, crashSpin = 0, crashX = 0, bonus = 0;
  var kickCdL = 0, kickCdR = 0, kickT = 0, kicks = 0;
  /* scoreOf بتحسب 150 لكل خصم، والرفسة بـ100: كل رفسة بتنقص 50 */
  function recalcScore() { score = C.scoreOf(distance, knockouts) - 50 * kicks + bonus; }
  var popups = [];
  var t = 0, lastTs = 0, rafId = null, running = false;
  var frames = 0, fpsT = 0, fps = 0;
  var roadPts = [];
  var hudCache = { score: -1, speed: -1, hearts: -1, punch: null };

  try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { best = 0; }

  /* ---------- أدوات رسم ---------- */
  function quad(x1, y1, x2, y2, x3, y3, x4, y4) {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath(); ctx.fill();
  }
  function roundRect(x, y, w, h, r) {
    if (w <= 0 || h <= 0) return;
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath(); ctx.fill();
  }

  /* ---------- المقاس ---------- */
  /* التوست لازم يقف في مساحة فاضية: تحت كروت الـHUD بالظبط، في العمودي والأفقي */
  function placeToast() {
    if (!toastEl) return;
    /* التوست تحت أعمق عنصر ظاهر فوق الكانفس: الـHUD أو صف الميل (slider/Tilt/Calibrate) أو زرار الوقفة */
    var row = [hudEl, document.getElementById('tiltBox'), document.getElementById('btnPause')];
    var bottom = 0;
    for (var i = 0; i < row.length; i++) {
      var el = row[i];
      if (!el || el.hidden || !el.getBoundingClientRect) continue;
      var b = el.getBoundingClientRect();
      if (b.height > 0 && b.bottom > bottom) bottom = b.bottom;
    }
    if (bottom > 0) toastEl.style.top = Math.round(bottom + 8) + 'px';
  }

  function resize() {
    var r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(240, Math.round(r.width));
    H = Math.max(200, Math.round(r.height));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = W / 2;
    horizon = Math.round(H * 0.36);
    focal = Math.round(H * 0.55);
    skyGrad = ctx.createLinearGradient(0, 0, 0, horizon + 4);
    skyGrad.addColorStop(0, '#5f9fd0');
    skyGrad.addColorStop(0.55, '#a8d2e8');
    skyGrad.addColorStop(0.86, '#dbe8e2');
    skyGrad.addColorStop(1, '#f4e3b8');
    groundGrad = ctx.createLinearGradient(0, horizon, 0, H);
    groundGrad.addColorStop(0, '#6f8f62');
    groundGrad.addColorStop(0.35, '#54763f');
    groundGrad.addColorStop(1, '#3c5a2c');
    vignette = ctx.createRadialGradient(cx, H * 0.55, H * 0.22, cx, H * 0.55, H * 0.92);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.34)');
    draw();
    placeToast();
  }

  /* ---------- الطريق ---------- */
  function buildRoad() {
    roadPts.length = 0;
    var X = 0, hd = 0, prevD = 0;
    var pX = playerX * ROAD_HALF;
    var camH = C.hillAt(distance - CAM_BACK);
    for (var i = 0; i < SAMPLES; i++) {
      var f = i / (SAMPLES - 1);
      var d = Z_NEAR * Math.pow(Z_FAR / Z_NEAR, f);
      var ds = d - prevD;
      prevD = d;
      var s0 = distance - CAM_BACK + d;
      hd += C.curveAt(s0) * CURVE_K * ds;
      X += hd * ds;
      var sc = focal / d;
      var h = C.hillAt(s0) - camH;
      roadPts.push({
        d: d, X: X, s: sc, h: h,
        x: cx + (X - pX) * sc,
        y: horizon + (CAM_H - h) * sc,
        w: ROAD_HALF * sc
      });
    }
  }

  /* انحناء الطريق عند مسافة معيّنة قدام اللاعب (بين نقطتين محسوبتين) */
  function roadAt(dz) {
    var i = 1;
    while (i < roadPts.length - 1 && roadPts[i].d < dz) i++;
    var a = roadPts[i - 1], b = roadPts[i];
    var k = (dz - a.d) / (b.d - a.d || 1);
    k = k < 0 ? 0 : (k > 1 ? 1 : k);
    return { X: a.X + (b.X - a.X) * k, h: a.h + (b.h - a.h) * k, s: focal / dz };
  }
  function project(dz, lateral) {
    var dCam = dz + CAM_BACK;
    if (dCam < Z_NEAR) dCam = Z_NEAR;
    var r = roadAt(dCam);
    var s = focal / dCam;
    return {
      x: cx + (r.X + lateral * ROAD_HALF - playerX * ROAD_HALF) * s,
      y: horizon + (CAM_H - r.h) * s,
      s: s
    };
  }

  /* ---------- جانب الطريق: تراب + جاردريل بأعمدة + حبيبات أسفلت ---------- */
  function drawRoadside() {
    var z, pp;
    /* حبيبات الأسفلت (تكستشر) */
    for (var g = 0; g < 130; g++) {
      var dz = 4 + ((g * 29 + Math.floor(distance * 3)) % 120);
      var lat = ((g * 53) % 190) / 100 - 0.95;
      pp = project(dz, lat);
      var sz = C.clamp(1 + pp.s * 2, 0.6, 2.6);
      ctx.fillStyle = (g % 2 ? 'rgba(226,226,234,.05)' : 'rgba(12,12,18,.07)');
      ctx.fillRect(pp.x, pp.y, sz, sz * 0.7);
    }

    /* الجاردريل على الشمال: شريطين معدنيين رفيعين + أعمدة رفيعة.
       سماكة الشريط والعمود متقفولة في مساحة الشاشة — قبل كده كانت بتكبر
       مع القرب لحد ما تبقى كتل رمادية كبيرة على الطريق */
    for (z = 6; z < 170; z += 8) {
      var b0 = project(z, -1.10), b1 = project(z + 8.6, -1.10);
      var fog2 = C.clamp(1 - (z - 18) / 160, 0.05, 1);
      var th = C.clamp(b0.s * 1.2, 1.1, 3.0);
      var ph0 = C.clamp(b0.s * 0.70, 2.0, 11);
      var ph1 = C.clamp(b1.s * 0.70, 2.0, 11);
      ctx.globalAlpha = fog2;
      /* العمود */
      ctx.fillStyle = '#77766d';
      ctx.fillRect(b0.x - th * 0.45, b0.y - ph0, th * 0.9, ph0);
      /* الشريطين */
      ctx.fillStyle = '#d3d1c6';
      quad(b0.x, b0.y - ph0 * 0.92, b0.x + th, b0.y - ph0 * 0.92, b1.x + th, b1.y - ph1 * 0.92, b1.x, b1.y - ph1 * 0.92);
      ctx.fillStyle = '#b3b1a6';
      quad(b0.x, b0.y - ph0 * 0.56, b0.x + th, b0.y - ph0 * 0.56, b1.x + th, b1.y - ph1 * 0.56, b1.x, b1.y - ph1 * 0.56);
    }
    ctx.globalAlpha = 1;
  }

  function drawHills(off, amp, base, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, base);
    for (var x = 0; x <= W; x += 10) {
      var h = amp * (0.55 + 0.45 * Math.sin((x + off) * 0.011)) + amp * 0.45 * Math.sin((x + off) * 0.029 + 1.7);
      ctx.lineTo(x, base - h);
    }
    ctx.lineTo(W, base);
    ctx.closePath();
    ctx.fill();
  }

  var STARS = null;
  function seedStars() {
    STARS = [];
    var n = 34, seed = 12345;
    for (var i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      var x = (seed % 1000) / 1000;
      seed = (seed * 1103515245 + 12345) % 2147483648;
      var y = (seed % 1000) / 1000;
      STARS.push({ x: x, y: y, r: 0.6 + (seed % 10) / 10 });
    }
  }

  var CLOUDS = null, SKYLINE = null;
  function seedScenery() {
    CLOUDS = []; SKYLINE = [];
    var seed = 987654321;
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed % 100000) / 100000; }
    for (var i = 0; i < 9; i++) CLOUDS.push({ x: rnd(), y: 0.10 + rnd() * 0.44, w: 0.16 + rnd() * 0.30, a: 0.04 + rnd() * 0.07 });
    for (var j = 0; j < 26; j++) SKYLINE.push({ x: j / 26 + rnd() * 0.012, w: 0.018 + rnd() * 0.030, h: 0.25 + rnd() * 0.85 });
  }

  function renderRoad() {
    ctx.globalAlpha = 1;
    if (!STARS) seedStars();
    if (!CLOUDS) seedScenery();

    var sunX = cx + Math.sin(distance / 2400) * W * 0.22;
    var sunY = horizon - H * 0.07;

    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, horizon + 2);

    var g = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, H * 0.45);
    g.addColorStop(0, 'rgba(255,248,214,.55)');
    g.addColorStop(0.35, 'rgba(255,226,150,.20)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon + 2);

    for (var st = 0; st < STARS.length; st++) {
      var s2 = STARS[st];
      ctx.globalAlpha = (0.10 + 0.18 * (0.5 + 0.5 * Math.sin(t * 1.7 + s2.x * 30))) * 0.7;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(s2.x * W, s2.y * (horizon - 16), s2.r, s2.r);
    }
    ctx.globalAlpha = 1;

    for (var c = 0; c < CLOUDS.length; c++) {
      var cl = CLOUDS[c];
      var cxp = ((cl.x + distance / 9000) % 1) * W;
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.55, cl.a * 3.2).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(cxp, cl.y * horizon, cl.w * W, Math.max(2, H * 0.011), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    var sunR = Math.max(10, H * 0.05);
    var sg = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
    sg.addColorStop(0, 'rgba(255,255,248,.98)');
    sg.addColorStop(0.55, 'rgba(255,238,170,.85)');
    sg.addColorStop(1, 'rgba(255,232,150,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2); ctx.fill();

    for (var k = 0; k < SKYLINE.length; k++) {
      var b = SKYLINE[k];
      var bw = b.w * W, bh = b.h * H * 0.055;
      var bx = ((b.x + distance / 26000) % 1) * W;
      ctx.fillStyle = 'rgba(120,142,162,.62)';
      ctx.fillRect(bx, horizon - bh, bw, bh);
      ctx.fillStyle = 'rgba(255,255,255,.30)';
      ctx.fillRect(bx + bw * 0.32, horizon - bh * 0.72, Math.max(1, bw * 0.16), Math.max(1, bh * 0.10));
    }

    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizon, W, H - horizon);
    /* سلسلة جبال بعيدة ورا التلال — بتدي عمق من غير أي تكلفة تقريبًا */
    drawHills(distance * 0.22, 46, horizon + 1, 'rgba(126,148,166,.45)');
    drawHills(distance * 0.55, 30, horizon + 2, '#7d9a80');
    drawHills(distance * 0.85, 22, horizon + 2.5, '#68876c');
    drawHills(distance * 1.15, 17, horizon + 3, '#4f7350');
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillRect(0, horizon - 1, W, 1.5);

    for (var i = SAMPLES - 1; i > 0; i--) {
      var a = roadPts[i], bb = roadPts[i - 1];
      var fog = C.clamp(1 - (a.d - 26) / 150, 0.08, 1);
      ctx.globalAlpha = fog;
      var seg = Math.floor((a.d + distance) / 7) % 2;

      /* اللون الأساسي للأسفلت دايمًا، ودرجة التبديل بتظهر بس مع البعد:
         قريب من الكاميرا القطعة بتكبر جدًا، فتبديل اللون بيبان كتلة مفاجئة */
      ctx.fillStyle = '#5a5a61';
      quad(bb.x - bb.w, bb.y, bb.x + bb.w, bb.y, a.x + a.w, a.y, a.x - a.w, a.y);
      if (seg) {
        ctx.globalAlpha = fog * C.clamp((a.d - 12) / 34, 0, 1);
        ctx.fillStyle = '#63636a';
        quad(bb.x - bb.w, bb.y, bb.x + bb.w, bb.y, a.x + a.w, a.y, a.x - a.w, a.y);
        ctx.globalAlpha = fog;
      }

      /* كتف ترابي على الجانبين — عرضه في مساحة الشاشة نفسه، مش إسقاط لنقطة
         تانية، عشان ما يطلعش حيطة ولا يغطي حاجة بعيدة */
      var dwB = Math.min(bb.w * 0.30, W * 0.04), dwA = Math.min(a.w * 0.30, W * 0.04);
      if (dwB > 0.5 || dwA > 0.5) {
        ctx.fillStyle = seg ? '#8a6a44' : '#7f6240';
        quad(bb.x - bb.w - dwB, bb.y, bb.x - bb.w, bb.y, a.x - a.w, a.y, a.x - a.w - dwA, a.y);
        quad(bb.x + bb.w, bb.y, bb.x + bb.w + dwB, bb.y, a.x + a.w + dwA, a.y, a.x + a.w, a.y);
        /* خط غامق على الحرف الخارجي بيدي عمق للكتف */
        ctx.fillStyle = 'rgba(74,54,34,.35)';
        quad(bb.x - bb.w - dwB, bb.y, bb.x - bb.w - dwB * 0.82, bb.y, a.x - a.w - dwA * 0.82, a.y, a.x - a.w - dwA, a.y);
        quad(bb.x + bb.w + dwB * 0.82, bb.y, bb.x + bb.w + dwB, bb.y, a.x + a.w + dwA, a.y, a.x + a.w + dwA * 0.82, a.y);
      }

      ctx.fillStyle = seg ? '#c9c2ae' : '#8f8877';
      var rw = bb.w * 0.085, rw2 = a.w * 0.085;
      quad(bb.x - bb.w, bb.y, bb.x - bb.w + rw, bb.y, a.x - a.w + rw2, a.y, a.x - a.w, a.y);
      quad(bb.x + bb.w - rw, bb.y, bb.x + bb.w, bb.y, a.x + a.w, a.y, a.x + a.w - rw2, a.y);

      if (seg) {
        ctx.fillStyle = 'rgba(252,250,242,.92)';
        quad(bb.x - bb.w * 0.011, bb.y, bb.x + bb.w * 0.011, bb.y, a.x + a.w * 0.011, a.y, a.x - a.w * 0.011, a.y);
      }
      ctx.fillStyle = 'rgba(240,198,86,.9)';
      quad(bb.x - bb.w * 0.985, bb.y, bb.x - bb.w * 0.952, bb.y, a.x - a.w * 0.952, a.y, a.x - a.w * 0.985, a.y);
      quad(bb.x + bb.w * 0.952, bb.y, bb.x + bb.w * 0.985, bb.y, a.x + a.w * 0.985, a.y, a.x + a.w * 0.952, a.y);

      var wpos = distance + a.d;
      var pi = Math.floor(wpos / 13);
      var frac = wpos / 13 - pi;
      if (frac < 0.30 && a.d < 158) {
        var side = (pi % 2) ? 1 : -1;
        var px = a.x + side * a.w * 1.10;
        var ph = Math.min(Math.max(2, a.s * 0.60), H * 0.05);
        var pw = C.clamp(a.s * 0.035, 1.2, 3.2);
        ctx.fillStyle = 'rgba(246,244,236,.95)';
        ctx.fillRect(px - pw, a.y - ph, pw * 2, ph);
        ctx.fillStyle = 'rgba(206,58,44,.95)';
        ctx.fillRect(px - pw, a.y - ph, pw * 2, Math.max(1, ph * 0.18));
      }
      /* شجيرات على الكتف — كل 17 متر، بالتبادل يمين وشمال */
      var bi = Math.floor(wpos / 17);
      if (wpos / 17 - bi < 0.5 && a.d < 118) {
        var bside = (bi % 2 === 0) ? -1 : 1;
        var bx = a.x + bside * a.w * (1.26 + (bi % 3) * 0.09);
        var bh = Math.min(Math.max(2, a.s * 1.15), Math.max(5, H * 0.05));
        ctx.fillStyle = 'rgba(32,60,36,.92)';
        ctx.beginPath();
        ctx.ellipse(bx, a.y - bh * 0.42, bh * 0.9, bh * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(20,40,24,.9)';
        ctx.beginPath();
        ctx.ellipse(bx - bh * 0.35, a.y - bh * 0.30, bh * 0.45, bh * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      /* لوحة على جنب الطريق — كل 53 متر */
      var si = Math.floor(wpos / 53);
      if (wpos / 53 - si < 0.09 && a.d < 150) {
        var sside = (si % 2 === 0) ? -1 : 1;
        var sx = a.x + sside * a.w * 1.52;
        var sh = Math.min(Math.max(7, a.s * 2.4), Math.max(8, H * 0.075));
        ctx.fillStyle = '#5b5a52';
        ctx.fillRect(sx - Math.max(0.7, sh * 0.035), a.y - sh, Math.max(1.3, sh * 0.07), sh);
        ctx.fillStyle = (si % 3 === 0) ? '#2f6b45' : '#8a3a2e';
        ctx.fillRect(sx - sh * 0.36, a.y - sh, sh * 0.72, sh * 0.44);
        ctx.fillStyle = 'rgba(240,236,222,.9)';
        ctx.fillRect(sx - sh * 0.25, a.y - sh * 0.86, sh * 0.5, Math.max(1, sh * 0.08));
      }

      var ti = Math.floor(wpos / 29);
      var tf = wpos / 29 - ti;
      if (tf < 0.5 && a.d < 130 && ti % 2 === 0) {
        var tside = (ti % 4 === 0) ? -1 : 1;
        var tx = a.x + tside * a.w * 1.75;
        var th = Math.min(Math.max(3, a.s * 2.3), Math.max(6, H * 0.10));   // من غير السقف ده الشجرة القريبة بتبقى عمود
        ctx.fillStyle = 'rgba(38,64,40,.95)';
        ctx.beginPath();
        ctx.moveTo(tx, a.y - th);
        ctx.lineTo(tx - th * 0.30, a.y - th * 0.30);
        ctx.lineTo(tx + th * 0.30, a.y - th * 0.30);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(tx - th * 0.045, a.y - th * 0.42, th * 0.09, th * 0.42);
      }
    }
    ctx.globalAlpha = 1;

    drawRoadside();

    /* لمعة الأسفلت تحت الدراجة: بيدي إحساس إن الطريق مستمر لآخر الشاشة */
    /* تدرّج ناعم من فوق لتحت — من غير قفزة لونية (كان فيه خط حاد عند 62%) */
    var sheen = ctx.createLinearGradient(0, H * 0.34, 0, H);
    sheen.addColorStop(0, 'rgba(18,20,22,0)');
    sheen.addColorStop(0.30, 'rgba(18,20,22,.05)');
    sheen.addColorStop(0.62, 'rgba(18,20,22,.13)');
    sheen.addColorStop(0.85, 'rgba(16,18,20,.22)');
    sheen.addColorStop(1, 'rgba(14,16,18,.30)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, H * 0.34, W, H * 0.66);
  }

  /* ---------- العربيات والخصوم ---------- */
  function drawCar(p, obj) {
    var type = obj.ctype || 'sedan';
    var wm = type === 'truck' ? 2.7 : (type === 'van' ? 2.15 : 1.92);
    var hm = type === 'truck' ? 3.1 : (type === 'van' ? 2.05 : 1.45);
    var w = wm * p.s, h = hm * p.s;
    if (w < 2.5) return;
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.56, Math.max(1.4, h * 0.07), 0, 0, Math.PI * 2); ctx.fill();
    var ti = type === 'truck' ? 2 : (type === 'van' ? 1 : 0);
    var ci = hashIdx(obj.color || 'x', 3);
    drawFrame('car', ti * 3 + ci, p.x, p.y, h * 1.14, obj.roll || 0);
  }

  function drawRival(p, obj) {
    var h = 1.9 * p.s;
    if (h < 5) return;
    var lean, rot = 0, lift = 0;
    if (obj.state === 'ko') {
      /* اتوقّع: البايك بيلف ويطير من على الأرض وبعدها بيختفي */
      var k = C.clamp(obj.hitT / 1.15, 0, 1);
      rot = (obj.hitDir || 1) * k * k * 2.1;
      lift = Math.sin(Math.min(1, k * 1.15) * Math.PI) * h * 0.30;
      lean = (obj.hitDir || 1) * 0.6;
    } else if (obj.wob > 0) {
      lean = (obj.hitDir || 1) * obj.wob * 0.75;
    } else {
      lean = (obj.lean || 0) * 0.3 + Math.sin(obj.z * 0.6 + obj.seed) * 0.03;
    }
    ctx.fillStyle = 'rgba(0,0,0,.42)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, h * 0.30 * (1 - lift / (h * 0.9)), Math.max(1.4, h * 0.045), 0, 0, Math.PI * 2); ctx.fill();
    var col = hashIdx(obj.color || 'x', 4);
    var li = 2 + Math.round(C.clamp(lean, -0.6, 0.6) * 2.5);
    if (li < 0) li = 0; if (li > 4) li = 4;
    drawFrame('rival', col * 5 + li, p.x, p.y - lift, h * 1.10, rot);
  }

  /* الدراجة بتاعتك: من ورا، في نص تحت الشاشة، بتميل مع التوجيه */
  function drawPlayer() {
    var p = project(0, playerX);
    var h = C.clamp(H * 0.21, 78, 168);
    var crashed = state === 'crash';
    var tumble = crashed ? 1 - C.clamp(crashT / CRASH_T, 0, 1) : 0;
    /* البايك بيلف ويطير شوية وهو بيتزحلق، ومش بيقف مكانه */
    var leanA = crashed ? crashRot : lean * 0.30 + Math.sin(t * 27) * 0.26 * wobble;
    var bob = state === 'playing' ? Math.sin(t * 24) * h * 0.0035 + susp * h * 0.008 : 0;
    var y = H - 8 - LIFT + bob + (crashed ? Math.sin(Math.min(1, tumble * 1.25) * Math.PI) * h * 0.42 : 0);

    ctx.fillStyle = 'rgba(8,6,12,.40)';
    ctx.beginPath(); ctx.ellipse(p.x, y - 2, h * 0.36, h * 0.05, 0, 0, Math.PI * 2); ctx.fill();

    var idx = 4 + Math.round(C.clamp(lean, -1, 1) * 4);
    if (idx < 0) idx = 0; if (idx > 8) idx = 8;
    if (punchT > 0) idx = punchDir < 0 ? 9 : 10;
    else if (kickT > 0) idx = punchDir < 0 ? 11 : 12;
    drawFrame('player', idx, p.x, y, h * 1.08, leanA);   /* 1.08 = نفس حجم كاميرا B (168px مرئي) */

    /* نجمة الارتطام وقت الضربة */
    var punchK = punchT > 0 ? Math.sin((1 - punchT / 0.3) * Math.PI) : 0;
    if (punchK > 0.35) {
      var sd = punchDir || 1;
      var ix = p.x + sd * h * 0.62, iy = y - h * 0.62;
      var R = h * 0.16 * punchK, r2 = R * 0.44;
      ctx.save(); ctx.translate(ix, iy);
      ctx.beginPath();
      for (var i2 = 0; i2 < 16; i2++) {
        var ang = (i2 / 16) * Math.PI * 2, rad = (i2 % 2 === 0) ? R : r2;
        var px2 = Math.cos(ang) * rad, py2 = Math.sin(ang) * rad * 0.9;
        if (i2 === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,240,180,' + (0.85 * punchK).toFixed(3) + ')'; ctx.fill();
      ctx.lineWidth = Math.max(1, h * 0.012);
      ctx.strokeStyle = 'rgba(255,120,60,' + (0.9 * punchK).toFixed(3) + ')'; ctx.stroke();
      ctx.restore();
    }
  }

  function drawPopups(dt) {
    for (var i = popups.length - 1; i >= 0; i--) {
      var p = popups[i];
      p.life -= dt;
      p.y -= 42 * dt;
      if (p.life <= 0) { popups.splice(i, 1); continue; }
      ctx.globalAlpha = C.clamp(p.life, 0, 1);
      ctx.fillStyle = '#e2be60';
      ctx.font = '800 15px -apple-system,BlinkMacSystemFont,"SF Arabic",Tahoma,Arial,sans-serif';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  }

  function renderObjects(dt) {
    var list = [];
    for (var i = 0; i < objects.length; i++) {
      var dz = objects[i].z - distance;
      if (dz > 2.5 && dz < Z_FAR) list.push({ o: objects[i], dz: dz });
    }
    list.sort(function (a, b) { return b.dz - a.dz; });
    for (var k = 0; k < list.length; k++) {
      var o = list[k].o;
      var p = project(list[k].dz, o.x);
      /* اللي بقى جنبك أوي أو بره الكادر مش بنرسمه: بيتشوّه على الطرف */
      if (Math.abs(p.x - cx) > W * 0.62) continue;
      if (o.kind === 'car') drawCar(p, o); else drawRival(p, o);
    }
    drawPopups(dt);
  }


  /* ---------- جزيئات ---------- */
  var parts = [];
  function spawnPart(x, y, vx, vy, life, color, size, grav) {
    if (parts.length > 90) parts.shift();
    parts.push({ x: x, y: y, vx: vx, vy: vy, life: life, max: life, color: color, size: size, grav: grav === undefined ? 0 : grav });
  }
  function updateParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var q = parts[i];
      q.life -= dt;
      if (q.life <= 0) { parts.splice(i, 1); continue; }
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy += q.grav * dt;
    }
  }
  function drawParts() {
    for (var i = 0; i < parts.length; i++) {
      var q = parts[i];
      ctx.globalAlpha = C.clamp(q.life / q.max, 0, 1) * 0.9;
      ctx.fillStyle = q.color;
      var s = Math.max(1, q.size * (0.45 + 0.55 * (q.life / q.max)));
      ctx.fillRect(q.x - s / 2, q.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- شاشات ونصوص ---------- */
  var toastTimer = null;
  function toast(msg, ms) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, ms || 1900);
  }

  function showOverlay(cfg) {
    ovTitle.textContent = cfg.title;
    ovText.textContent = cfg.text || '';
    ovText.hidden = !cfg.text;
    ovScore.hidden = cfg.score === undefined;
    if (cfg.score !== undefined) ovScore.textContent = cfg.score;
    ovSub.hidden = !cfg.sub;
    if (cfg.sub) ovSub.textContent = cfg.sub;
    ovBtn.textContent = cfg.btn || 'Start';
    ovBtn.dataset.act = cfg.act || 'start';
    if (ovExit) ovExit.hidden = !cfg.exit;
    if (cfg.perm) {
      permBtn.hidden = false;
      permNote.hidden = !cfg.permNote;
      permNote.textContent = cfg.permNote || '';
    } else {
      permBtn.hidden = true;
      permNote.hidden = true;
    }
    overlay.classList.remove('hide');
  }
  function hideOverlay() { overlay.classList.add('hide'); }

  /* Hearts التلاتة ظاهرة دايماً: المتبقي مليان، واللي راح مفرّغ */
  function paintHearts() {
    var out = '';
    for (var i = 0; i < 3; i++) {
      out += i < hearts ? '<span class="h-full">♥</span>' : '<span class="h-empty">♥</span>';
    }
    heartsEl.innerHTML = out;
  }

  function paintHud(force) {
    if (force || hudCache.score !== score) { scoreEl.textContent = score; hudCache.score = score; }
    var sp = Math.round(speedKmh);
    if (force || hudCache.speed !== sp) { speedEl.textContent = sp; hudCache.speed = sp; }
    if (force || hudCache.hearts !== hearts) {
      paintHearts();
      heartsEl.classList.toggle('low', hearts <= 1);
      hudCache.hearts = hearts;
    }
  }
  function setPunch(v) { setPunchSides(v, v); }
  function setPunchSides(l, r) {
    var key = (l ? 'L' : '') + (r ? 'R' : '');
    if (hudCache.punch === key) return;
    hudCache.punch = key;
    if (!punchBtn) return;
    punchBtn.classList.toggle('ready', !!(l || r));
  }

  /* ---------- اللعب ---------- */
  function rivalCount() {
    var n = 0;
    for (var i = 0; i < objects.length; i++) if (objects[i].kind === 'rival' && objects[i].state === 'ride') n++;
    return n;
  }
  function spawn(diff) {
    if (rivalCount() < 3 && C.nextKind(diff, Math.random()) === 'rival') {
      var side = Math.random() < 0.5 ? -1 : 1;
      var lane = C.clamp(playerX + side * (0.45 + Math.random() * 0.4), -0.9, 0.9);
      objects.push({
        kind: 'rival', z: distance + 10 + Math.random() * 16, x: lane,
        kmh: Math.max(50, C.speedAt(distance) - (4 + Math.random() * 10)),
        side: side,
        color: '#a8503c', helmet: Math.random() < 0.5 ? '#e2be60' : '#c9c2b2',
        state: 'ride', seed: Math.random() * 6, hitT: 0, hitDir: lane < 0 ? -1 : 1, atkCd: 1.2 + Math.random() * 1.2
      });
    } else {
      var r2 = Math.random();
      var ctype = r2 < 0.20 ? 'truck' : (r2 < 0.45 ? 'van' : 'sedan');
      objects.push({
        kind: 'car', z: distance + 125 + Math.random() * 60,
        x: (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.62),
        kmh: (ctype === 'truck' ? 46 : 55) + Math.random() * 30,
        color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
        ctype: ctype, roll: (Math.random() - 0.5) * 0.02, state: 'ride'
      });
    }
  }

  function update(dt) {
    t += dt;
    punchCd = Math.max(0, punchCd - dt);
    punchCdL = Math.max(0, punchCdL - dt);
    kickCdL = Math.max(0, kickCdL - dt);
    kickCdR = Math.max(0, kickCdR - dt);
    kickT = Math.max(0, kickT - dt);
    punchCdR = Math.max(0, punchCdR - dt);
    punchT = Math.max(0, punchT - dt);
    wheel += (speedKmh / 3.6) / 0.33 * dt;

    steer = C.clamp(tiltSteer + touchSteer, -1, 1);
    var l = C.leanStep(lean, leanVel, steer, dt, 120, 13);
    lean = l.lean;
    leanVel = l.vel;

    var off = C.offRoad(playerX);
    var speedK = C.clamp(speedKmh / C.TOP_KMH, 0, 1);
    var stag = C.clamp(staggerT / 0.6, 0, 1);
    staggerT = Math.max(0, staggerT - dt);
    wobble = Math.max(0, wobble - dt * 1.7);
    bumpCd = Math.max(0, bumpCd - dt);
    /* اتخبطت؟ الدركسيون بيفقد سلطته شوية والبايك بيترنّح */
    var steerRate = STEER_RATE * (1.15 - 0.35 * speedK) * (1 - 0.55 * stag);
    playerX += lean * steerRate * dt * (off ? 0.55 : 1);
    /* الزخم الجانبي من الخبط والضرب: بيدفع البايك ويخفّ مع الوقت */
    playerX += pushVel * dt;
    pushVel -= pushVel * 3.6 * dt;
    if (Math.abs(pushVel) < 0.02) pushVel = 0;
    playerX -= C.curvePush(C.curveAt(distance), speedKmh, off ? 0.4 : 1) * dt * 0.9 * (brakeOn ? 0.4 : 1);
    playerX = C.clamp(playerX, -MAX_X, MAX_X);

    grade = C.gradeAt(distance);
    targetKmh = C.speedAt(distance);
    /* سايب البنزين = سرعته بتنزل لوحدها لحد ~62% من سقف الطريق،
       وضاغط = يطلع للسقف. الفرامل فوق الكل. */
    /* تناظري: قوة البنزين والفرامل بتيجي من إزاحة الجويستيك 0..1 */
    var gas = gasAmt > 0 ? gasAmt : (gasOn ? 1 : 0);
    var brk = brakeAmt > 0 ? brakeAmt : (brakeOn ? 1 : 0);
    speedKmh = C.stepSpeed(speedKmh, dt, {
      target: targetKmh * (0.62 + 0.38 * gas),
      accel: 0.55 + 0.45 * gas,
      brake: brk,
      off: off,
      grade: grade
    });
    susp = susp * 0.90 + (Math.sin(t * 30) * 0.4 - grade * 1.6) * 0.10;

    distance += (speedKmh / 3.6) * dt;
    recalcScore();

    if (off && Math.random() < 0.55) {
      spawnPart(cx + playerX * W * 0.10, H - 34, (Math.random() - 0.5) * 70, -70 - Math.random() * 90, 0.55, 'rgba(150,120,70,.7)', 2 + Math.random() * 3, 240);
    }

    var diff = C.difficultyAt(distance);
    if (distance >= nextSpawnAt) {
      spawn(diff);
      nextSpawnAt = distance + C.spawnGapM(speedKmh, diff, Math.random());
    }

    var reachL = false, reachR = false;
    for (var i = objects.length - 1; i >= 0; i--) {
      var o = objects[i];
      if (o.state === 'ko') {
        o.hitT += dt;
        o.hitVel = (o.hitVel || 2.4) * (1 - 1.5 * dt);
        o.x += o.hitDir * o.hitVel * dt;
        o.z += (o.kmh / 3.6) * dt;
        o.kmh = Math.max(0, o.kmh - 55 * dt);
        if (o.hitT > 1.35) objects.splice(i, 1);
        continue;
      }
      o.z += (o.kmh / 3.6) * dt;
      var dz = o.z - distance;
      if (o.kind === 'rival') {
        /* الخصم بيشد جنبك ويثبت على حارتك — من غير كده مفيش لكم ولا خبط */
        var dzn = o.z - distance;
        var want = playerX + (o.side || 1) * 0.42;
        var pull = C.clamp(1 - Math.abs(dzn) / 30, 0.15, 1);
        o.x += (want - o.x) * 1.35 * pull * dt;
        o.x = C.clamp(o.x, -0.95, 0.95);
        /* بيثبت جنبك وهو قريب؛ لو بعد أكتر من 26 متر بيرجع لسرعته ويطلع من الكادر */
        var pace = Math.abs(dzn) < 26 ? (speedKmh + (dzn > 4 ? -12 : (dzn < -4 ? 12 : 0))) : (speedKmh - 30);
        o.kmh += (pace - o.kmh) * 0.55 * dt;
        o.kmh = Math.max(28, o.kmh);
        if (o.shove) { o.x = C.clamp(o.x + o.shove * dt, -1.1, 1.1); o.shove *= (1 - 2.6 * dt); if (Math.abs(o.shove) < 0.03) o.shove = 0; }
        if (o.wob) { o.wob = Math.max(0, o.wob - dt * 1.5); }
        o.lean = (o.x - playerX) * -0.8 + Math.sin(t * 2 + o.seed) * 0.2;
      }
      if (dz < -18) { objects.splice(i, 1); continue; }
      if (graceT <= 0) {
        if (o.kind === 'rival') {
          /* بايك على بايك = زقّة، مش وقعة. ده اللي Road Rash بيعمله */
          if (C.bikeContact(playerX, o.x, dz)) { if (bumpCd <= 0) bumpRival(o, dz); }
        } else if (C.hits(playerX, o.x, dz, o.ctype || 'sedan')) { crash(o); return; }
      }
      if (o.kind === 'rival' && C.inPunchReach(playerX, o.x, dz)) {
        if (C.sideOf(playerX, o.x) < 0) reachL = true; else reachR = true;
        /* الخصم بيردّ: زقّة جانبية + ترنّح + فقد سرعة */
        o.atkCd = (o.atkCd == null ? 1.5 : o.atkCd) - dt;
        if (o.atkCd <= 0 && graceT <= 0) {
          o.atkCd = 1.3 + Math.random() * 1.7;
          var kd = playerX < o.x ? -1 : 1;
          pushVel += kd * 1.05;
          wobble = 1;
          staggerT = Math.max(staggerT, 0.6);
          speedKmh = Math.max(20, speedKmh - 7);
          shake = Math.max(shake, 0.55);
          flash = 0.14;
          var hp = project(Math.max(6, dz), o.x);
          for (var hs = 0; hs < 10; hs++) {
            spawnPart(hp.x, hp.y - 20, (Math.random() - 0.5) * 210, -70 - Math.random() * 150,
              0.3 + Math.random() * 0.25, hs % 2 ? 'rgba(255,232,160,.95)' : 'rgba(226,190,96,.8)',
              1.5 + Math.random() * 2, 380);
          }
          toast('Punched! -7 km/h', 900);
        }
      }
    }
    setPunchSides(reachL, reachR);
    paintHud();
  }

  function crash(obj) {
    if (state !== 'playing') return;
    brakeOn = false; gasOn = false;
    state = 'crash';
    crashT = CRASH_T;
    hearts = Math.max(0, hearts - 1);
    /* Road Rash: الكاميرا ما بتقفش. البايك بيتزحلق والدنيا لسه ماشية */
    crashSpeed = speedKmh;
    crashSpin = (obj && obj.x < playerX) ? 1 : -1;
    crashRot = 0;
    crashX = (obj && obj.x < playerX ? 1 : -1) * 0.9;
    speedKmh = 0;
    pushVel = 0;
    staggerT = 0;
    wobble = 0;
    shake = 1.1;
    flash = 0.6;
    leanVel += (Math.random() < 0.5 ? -1 : 1) * 6;
    for (var i = 0; i < 20; i++) {
      spawnPart(cx + (Math.random() - 0.5) * W * 0.34, H * 0.72 + Math.random() * 40,
        (Math.random() - 0.5) * 280, -130 - Math.random() * 230,
        0.5 + Math.random() * 0.5,
        i % 3 ? 'rgba(226,190,96,.9)' : 'rgba(214,208,196,.55)',
        2 + Math.random() * 4, 540);
    }
    /* اللي خبطك بيتشال من قدامك، وأي حاجة لازقة فيك بتتبعد —
       من غير كده البايك بيرجع يلاقي نفس العربية في وشه ويتخبط لوحده كل 1.5 ثانية */
    for (var i = objects.length - 1; i >= 0; i--) {
      var o = objects[i];
      var dz = o.z - distance;
      if (dz > -6 && dz < 14 && Math.abs(o.x - playerX) < 0.9) {
        o.z = distance + 55 + Math.random() * 30;
        o.x = C.clamp(o.x + (o.x < playerX ? -0.55 : 0.55), -0.95, 0.95);
        if (o.kind === 'car') o.kmh = Math.max(35, o.kmh);
      }
    }
    graceT = 1.8;
    setPunch(false);
    paintHud(true);
    if (window.iaRec) window.iaRec.event('state', {name: 'game-crash', data: {hearts: hearts, speed: Math.round(speedKmh)}});
  }

  function punch(side) { strike('punch', side === undefined ? 0 : side); }

  /* بايك على بايك: الاتنين بيتزقوا بعيد عن بعض، ومحدش بيوقع */
  function bumpRival(o, dz) {
    bumpCd = 0.32;
    var dir = o.x >= playerX ? 1 : -1;
    var rel = Math.max(0, o.kmh - speedKmh);
    playerX = C.clamp(playerX - dir * 0.05, -MAX_X, MAX_X);
    o.x = C.clamp(o.x + dir * 0.07, -0.95, 0.95);
    o.hitDir = dir;
    o.shove = dir * 1.1;
    o.wob = 1;
    o.kmh = Math.max(30, o.kmh - 5);
    pushVel -= dir * (0.62 + rel * 0.014);
    speedKmh = Math.max(18, speedKmh - 5);
    wobble = 1;
    staggerT = Math.max(staggerT, 0.45);
    shake = Math.max(shake, 0.45);
    flash = 0.1;
    var bp = project(Math.max(5, dz), (o.x + playerX) / 2);
    for (var b = 0; b < 12; b++) {
      spawnPart(bp.x, bp.y - 16, (Math.random() - 0.5) * 260, -60 - Math.random() * 150,
        0.28 + Math.random() * 0.3, b % 2 ? 'rgba(255,240,190,.95)' : 'rgba(210,204,190,.7)',
        1.4 + Math.random() * 2.2, 420);
    }
    toast('Bump!', 700);
  }

  /* kind: 'punch' (150 نقطة، مدى أطول) أو 'kick' (100 نقطة، مدى أقصر)
     side: -1 شمال، 1 يمين، 0 = أقرب خصم في أي ناحية */
  function strike(kind, side) {
    if (state !== 'playing') return;
    var isKick = kind === 'kick';
    var sd = side === -1 ? -1 : (side === 1 ? 1 : 0);
    var cdL = isKick ? kickCdL : punchCdL, cdR = isKick ? kickCdR : punchCdR;
    if (sd === -1 && cdL > 0) return;
    if (sd === 1 && cdR > 0) return;
    if (sd === 0 && punchCd > 0) return;
    if (sd === -1) { if (isKick) kickCdL = 0.45; else punchCdL = 0.45; }
    else if (sd === 1) { if (isKick) kickCdR = 0.45; else punchCdR = 0.45; }
    else punchCd = 0.45;
    punchT = isKick ? 0.26 : 0.3;
    kickT = isKick ? 0.26 : 0;
    var pick = null, pickDz = 1e9;
    for (var i = 0; i < objects.length; i++) {
      var o = objects[i];
      if (o.kind !== 'rival' || o.state !== 'ride') continue;
      var dz = o.z - distance;
      if (!(isKick ? C.inKickReach(playerX, o.x, dz) : C.inPunchReach(playerX, o.x, dz))) continue;
      if (!C.strikeHitsSide(playerX, o.x, sd)) continue;   // الناحية الغلط = ضربة فاضية
      if (Math.abs(dz) < pickDz) { pickDz = Math.abs(dz); pick = o; }
    }
    if (sd === 0 && pick) sd = C.sideOf(playerX, pick.x) || 1;
    if (sd === 0) {
      var near = null, nd = 1e9;
      for (var j = 0; j < objects.length; j++) {
        var q2 = objects[j];
        if (q2.kind !== 'rival' || q2.state !== 'ride') continue;
        var d2 = Math.abs(q2.z - distance);
        if (d2 < 16 && d2 < nd) { nd = d2; near = q2; }
      }
      if (near) sd = C.sideOf(playerX, near.x) || punchDir || 1;
    }
    punchDir = sd || punchDir || 1;
    if (!pick) return;
    var rel = Math.max(0, speedKmh - pick.kmh);
    /* ضربة قوية والسرعة عالية = الخصم بيطير من على البايك */
    var off = (rel > 14 || Math.random() < 0.35);
    pick.hitDir = pick.x < playerX ? -1 : 1;
    if (off) {
      pick.state = 'ko';
      pick.hitT = 0;
      pick.hitVel = 2.0 + rel * 0.045;
    } else {
      /* مش طار: اتلخبط واتزق وفقد سرعة، ولسه مكمل السباق */
      pick.shove = pick.hitDir * 1.25;
      pick.wob = 1;
    }
    pick.kmh = Math.max(22, pick.kmh - (off ? 40 : 12));
    playerX = C.clamp(playerX - punchDir * 0.03, -MAX_X, MAX_X);
    pushVel -= punchDir * 0.20;
    speedKmh = Math.max(20, speedKmh - 2);
    var gain;
    if (off) { knockouts++; gain = isKick ? 100 : 150; }
    else { bonus += 50; gain = 50; }
    if (isKick) kicks++;
    recalcScore();
    var pp = project(Math.max(8, pick.z - distance), pick.x);
    popups.push({ text: '+' + gain, x: pp.x, y: pp.y - 24, life: 1.1 });
    for (var s = 0; s < 14; s++) {
      spawnPart(pp.x, pp.y - 10, (Math.random() - 0.5) * 240, -90 - Math.random() * 170,
        0.35 + Math.random() * 0.3, 'rgba(255,214,120,.95)', 1.5 + Math.random() * 2.5, 420);
    }
    flash = 0.2;
    paintHud(true);
    setPunch(false);
    toast((isKick ? 'Kick! +' : 'Punch! +') + gain, 1200);
  }

  function koText(n) {
    if (n === 0) return 'No rider knocked out';
    if (n === 1) return 'One rider knocked out';
    if (n === 2) return 'Two riders knocked out';
    return n + ' riders knocked out';
  }

  function gameOver() {
    state = 'over';
  if (window.iaRec) window.iaRec.event('state', {name: 'game-over', data: {score: score, knockouts: knockouts, meters: Math.round(distance)}});
    var isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {} }
    stopLoop();
    window.iaGameNoGestures = false;
    setPunch(false);
    paintHud(true);
    showOverlay({
      title: 'Run over',
      text: 'Out of hearts - ' + koText(knockouts) + ', ' + Math.round(distance) + ' m.',
      score: score,
      sub: isBest ? 'New best!' : 'Best: ' + best,
      btn: 'Restart',
      act: 'start'
    });
    draw(0);
  }

  function startRun() {
    distance = 0;
    speedKmh = C.START_KMH * 0.55;
    targetKmh = C.START_KMH;
    playerX = 0; steer = 0; touchSteer = 0; tiltSteer = 0;
    hearts = 3; knockouts = 0; score = 0;
    objects = []; popups = [];
    nextSpawnAt = 26;
    punchT = 0; punchCd = 0; shake = 0; flash = 0;
    state = 'playing';
    hideOverlay();
    paintHud(true);
    setPunch(false);
    calibrate(true);
    window.iaGameNoGestures = true;
    startLoop();
  if (window.iaRec) window.iaRec.event('state', {name: 'game-start', data: {tilt: tiltOn}});
  }

  function pause() {
    if (state !== 'playing' && state !== 'crash') return;
    gasOn = false; brakeOn = false;
    state = 'paused';
  if (window.iaRec) window.iaRec.event('state', {name: 'game-pause', data: {score: score}});
    stopLoop();
    window.iaGameNoGestures = false;
    showOverlay({
      title: 'Paused',
      text: 'Stopped, not crashed. Resume, restart, or leave the game.',
      btn: 'Resume',
      act: 'resume',
      exit: true
    });
    draw(0);
  }

  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    hideOverlay();
    window.iaGameNoGestures = true;
    startLoop();
  }

  /* ---------- رسم الفريم ---------- */
  function drawSpeedLines() {
    var k = C.clamp((speedKmh - 120) / 80, 0, 1);
    if (k <= 0 || state !== 'playing') return;
    ctx.save();
    ctx.strokeStyle = 'rgba(226,190,96,' + (0.16 * k).toFixed(3) + ')';
    ctx.lineWidth = 1.6;
    for (var i = 0; i < 14; i++) {
      var ang = (i / 14) * Math.PI * 2 + t * 0.6;
      var r0 = H * (0.30 + 0.10 * ((i * 7) % 5) / 5);
      var r1 = r0 + H * (0.10 + 0.22 * k);
      var ox = cx + Math.cos(ang) * r0 * 1.25;
      var oy = horizon + Math.sin(ang) * r0;
      var ex = cx + Math.cos(ang) * r1 * 1.25;
      var ey = horizon + Math.sin(ang) * r1;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ex, ey); ctx.stroke();
    }
    ctx.restore();
  }

  function draw(dt) {
    buildRoad();
    ctx.save();
    if (shake > 0) {
      var m = shake * 14;
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    renderRoad();
    renderObjects(dt || 0);
    if (state !== 'over') drawPlayer();
    drawParts();
    ctx.restore();

    drawSpeedLines();
    if (vignette) { ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H); }

    if (state === 'playing' && C.offRoad(playerX)) {
      ctx.fillStyle = 'rgba(150,120,70,.10)';
      ctx.fillRect(0, 0, W, H);
    }

    if (state === 'crash') {
      ctx.fillStyle = 'rgba(224,120,106,' + (0.05 + flash * 0.5).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      var fs = Math.round(C.clamp(H * 0.032, 16, 24));
      ctx.font = '800 ' + fs + 'px -apple-system,BlinkMacSystemFont,"SF Arabic",Tahoma,Arial,sans-serif';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(3,3,4,.72)';
      var tw = ctx.measureText('Crashed!').width;
      roundRect(cx - tw / 2 - 12, H * 0.17 - fs, tw + 24, fs * 1.6, 12);
      ctx.fillStyle = '#e2be60';
      ctx.fillText('Crashed!', cx, H * 0.17);
      ctx.textAlign = 'start';
    } else if (flash > 0) {
      ctx.fillStyle = 'rgba(226,190,96,' + (flash * 0.16).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------- الميل ---------- */
  var neutralByAngle = {};
  var tiltRaw = null, tiltOn = false, tiltSeen = false, tiltAsked = false;
  try {
    neutralByAngle = JSON.parse(localStorage.getItem(CAL_KEY) || '{}') || {};
  } catch (e) { neutralByAngle = {}; }

  function screenAngle() {
    if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    if (typeof window.orientation === 'number') return window.orientation;
    return 0;
  }
  function needsPerm() {
    return typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
  }
  function paintTilt() {
    if (!tiltDot) return;
    tiltDot.style.left = C.clamp(50 + tiltSteer * 50, 4, 96) + '%';
  }
  function onOrient(e) {
    var ax = C.axisFor(screenAngle());
    var v = ax.axis === 'beta' ? e.beta : e.gamma;
    if (v === null || v === undefined || !isFinite(v)) return;
    if (ax.invert) v = -v;
    tiltSeen = true;
    tiltRaw = v;
    if (!tiltEnabled) return;      // الميل مقفول: بنسجّل الزاوية للكالبريت بس
    var key = String(screenAngle());
    var neutral = typeof neutralByAngle[key] === 'number' ? neutralByAngle[key] : 0;
    tiltSteer = C.tiltToSteer({ tilt: v, neutral: neutral, dead: 2.5, max: 18 });
    paintTilt();
  }
  /* iOS بيدي إذن الميل لكل تحميل صفحة على حدة: لازم DeviceOrientationEvent.requestPermission
     تتنادى Restart جوه ضغطة المستخدم، وإلا الأحداث مش بتوصل خالص حتى لو الإذن متسجل «granted».
     عشان كده مبنفعش نعتمد على اللي متخزن: بنربط الليسنر على طول، وبنطلب الإذن من أول ضغطة. */
  var permSaved = '';
  try { permSaved = localStorage.getItem(PERM_KEY) || ''; } catch (e) { permSaved = ''; }
  var listenerOn = false, tiltAsking = false;
  /* اختيار المستخدم: يلعب بالميل ولا بالأسهم. الميل شغال = الأسهم بتختفي. */
  var tiltEnabled = true;
  try { tiltEnabled = localStorage.getItem(TILT_ON_KEY) !== '0'; } catch (e) { tiltEnabled = true; }
  function applyTiltMode() {
    var useTilt = tiltEnabled && tiltOn;
    /* مفيش أسهم خلاص: الجويستيك بيوجّه لما الميل مقفول */
    if (!useTilt) touchSteer = 0;
    if (btnTiltToggle) {
      btnTiltToggle.hidden = false;
      btnTiltToggle.textContent = !tiltEnabled ? 'Tilt: off'
        : (tiltOn ? 'Tilt: on' : 'Tilt: tap to allow');
      btnTiltToggle.classList.toggle('on', tiltEnabled);
    }
    if (!tiltEnabled) { tiltSteer = 0; touchSteer = 0; }
  }

  function attachOrient() {
    if (listenerOn) return;
    listenerOn = true;
    window.addEventListener('deviceorientation', onOrient, true);
    window.addEventListener('deviceorientationabsolute', onOrient, true);
  }
  attachOrient();          // الربط مش محتاج إذن، والأحداث نفسها هي اللي محتاجاه

  function markPerm(v) { permSaved = v; try { localStorage.setItem(PERM_KEY, v); } catch (e) {} }

  function syncTiltUI() {
    setTimeout(placeToast, 0);
    if (tiltOn) {
      tiltBox.hidden = false;
      btnPerm.hidden = true;
      btnCal.hidden = false;
      tiltTrack.hidden = false;
    } else {
      tiltBox.hidden = false;
      btnPerm.hidden = !tiltEnabled;      // لو الميل مقفول بالخيار، مش محتاجين زرار إذن
      btnPerm.textContent = 'Allow tilt';
      btnCal.hidden = true;
      tiltTrack.hidden = true;
    }
  }

  function enableTilt(silent) {
    if (tiltOn) return;
    tiltOn = true;
    tiltAsked = false;
    markPerm('granted');
    permBtn.hidden = true;
    permNote.hidden = true;
    syncTiltUI();
    applyTiltMode();
    attachOrient();
    if (!silent) toast('Tilt is on - lean your phone', 1400);
    setTimeout(function () {
      if (!tiltSeen) noTilt('Your phone is not sending tilt - tap "Allow tilt" again, or drag the joystick');
    }, 1800);
  }
  function noTilt(msg) {
    tiltOn = false;
    tiltSteer = 0;
    tiltAsked = true;
    tiltSeen = false;
    syncTiltUI();
    permBtn.hidden = !tiltEnabled;
    btnPerm.hidden = !tiltEnabled;
    applyTiltMode();
    if (state === 'ready' || state === 'over' || state === 'paused') {
      permNote.hidden = false;
      permNote.textContent = msg;
    } else {
      toast(msg, 2600);
    }
  }
  /* الطريق الوحيد الصح: الطلب من جوه ضغطة المستخدم، في كل تحميل.
     لو الإذن متسجل قبل كده iOS بيرجّعه granted على طول من غير أي سؤال. */
  function askTilt() {
    if (tiltOn) return;
    if (!needsPerm()) { enableTilt(true); return; }
    if (tiltAsking) return;
    tiltAsking = true;
    var p;
    try { p = DeviceOrientationEvent.requestPermission(); }
    catch (e) { tiltAsking = false; noTilt('No tilt on this device - drag the joystick'); return; }
    Promise.resolve(p).then(function (res) {
      tiltAsking = false;
      if (res === 'granted') { enableTilt(true); return; }
      if (res === 'denied') markPerm('denied');
      noTilt('Tilt permission is off - tap "Allow tilt" again, or drag the joystick');
    }).catch(function () {
      tiltAsking = false;
      noTilt('Tilt permission is off - tap "Allow tilt" again, or drag the joystick');
    });
  }
  /* بنلقط أول ضغطة في اللعبة عشان الإذن يرجع بهدوء من غير ما نسأل لو متسجل */
  function armTilt() { if (!tiltOn) askTilt(); }

  /* أول لمسة في أي حتة من الصفحة بترجّع إذن الميل بهدوء:
     iOS بيرجّعه granted من غير سؤال لو الإذن متسجل، فالمستخدم مش محتاج يدوس زرار */
  var armedOnce = 0;
  function armOnFirstTouch(e) {
    if (tiltOn) return;
    var now = Date.now();
    if (now - armedOnce < 800) return;
    armedOnce = now;
    askTilt();
  }
  document.addEventListener('pointerdown', armOnFirstTouch, true);
  document.addEventListener('touchstart', armOnFirstTouch, true);
  function calibrate(silent) {
    var key = String(screenAngle());
    if (!tiltOn || tiltRaw === null) {
      if (!silent) toast('No tilt - drag the joystick');
      return;
    }
    neutralByAngle[key] = tiltRaw;
    try { localStorage.setItem(CAL_KEY, JSON.stringify(neutralByAngle)); } catch (e) {}
    tiltSteer = 0;
    paintTilt();
    if (!silent) toast('Calibrated');
  }

  /* ---------- اللمس والكيبورد ---------- */
  var touchL = 0, touchR = 0;
  function setTouch(dir, on) {
    if (dir < 0) touchL = on ? 1 : 0; else touchR = on ? 1 : 0;
    touchSteer = touchR - touchL;
    /* مفيش أزرار أسهم — التوجيه من الجويستيك أو الميل */
  }
  function bindHold(el, dir) {
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      setTouch(dir, true);
    });
    ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(function (ev) {
      el.addEventListener(ev, function () { setTouch(dir, false); });
    });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function startLoop() {
    if (rafId) return;
    lastTs = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
  }
  var STEP = 1 / 60, acc = 0;
  function tick(dt) {
    if (graceT > 0) graceT = Math.max(0, graceT - dt);
    if (state === 'playing') update(dt);
    else if (state === 'crash') {
      crashT -= dt;
      crashSpeed = Math.max(0, crashSpeed - (crashSpeed * 1.1 + 6) * dt);
      distance += (crashSpeed / 3.6) * dt;
      crashRot += dt * 4.2 * crashSpin;
      playerX = C.clamp(playerX + crashX * dt, -MAX_X, MAX_X);
      crashX -= crashX * 1.4 * dt;
      if (Math.random() < 0.5) {
        spawnPart(cx + playerX * W * 0.10 + (Math.random() - 0.5) * 40, H - 30 - Math.random() * 30,
          (Math.random() - 0.5) * 120, -40 - Math.random() * 90, 0.4 + Math.random() * 0.4,
          'rgba(170,150,120,.55)', 2 + Math.random() * 3, 260);
      }
      if (crashT <= 0) {
        if (hearts <= 0) { gameOver(); return; }
        state = 'playing';
        speedKmh = Math.max(38, crashSpeed * 0.55);
        crashSpeed = 0; crashRot = 0; crashX = 0;
        lean = 0;
        leanVel = 0;
        acc = 0;
      }
    }
  }
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    frames++;
    fpsT += dt;
    if (fpsT >= 1) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }

    flash = Math.max(0, flash - dt * 2.4);
    shake = Math.max(0, shake - dt * 2.4);

    if (state === 'playing' || state === 'crash') {
      acc += dt;
      var steps = 0;
      while (acc >= STEP && steps < 4) { tick(STEP); acc -= STEP; steps++; }
      if (steps >= 4) acc = 0;
      if (state === 'over') { rafId = null; return; }
    } else {
      acc = 0;
    }
    updateParts(dt);
    draw(dt);
    rafId = requestAnimationFrame(loop);
  }

  function readyScreen() {
    var needPerm = needsPerm() && !tiltOn && !tiltAsked;
    showOverlay({
      title: 'Road Beast',
      text: 'Tilt your phone to lean. Dodge the cars. Tap anywhere to punch the rider next to you.',
      btn: 'Start',
      act: 'start',
      perm: needPerm,
      permNote: needPerm ? 'The game reads your phone tilt to steer. If you would rather not, the joystick on the left steers without any permission.' : ''
    });
  }

  /* ---------- الأحداث ---------- */
  if (btnTiltToggle) btnTiltToggle.addEventListener('click', function (e) {
    e.preventDefault();
    tiltEnabled = !tiltEnabled;
    try { localStorage.setItem(TILT_ON_KEY, tiltEnabled ? '1' : '0'); } catch (err) {}
    if (tiltEnabled && !tiltOn) askTilt();     // الضغطة نفسها بترجّع الإذن
    applyTiltMode();
    syncTiltUI();
    toast(tiltEnabled ? 'Tilt on - lean the phone, joystick for gas' : 'Tilt off - joystick steers', 1700);
  });
  if (btnPause) btnPause.addEventListener('click', function (e) {
    e.preventDefault();
    if (state === 'playing' || state === 'crash') pause();
    else if (state === 'paused') resume();
  });
  /* ---------- Virtual Joystick ---------- */
  var stickPointer = null;
  function stickMove(e) {
    if (!stickEl) return;
    var r = stickEl.getBoundingClientRect();
    var dx = e.clientX - (r.left + r.width / 2);
    var dy = e.clientY - (r.top + r.height / 2);
    var m = Math.sqrt(dx * dx + dy * dy), cap = 28;   // 28 = الكنوب (52px) يفضل جوه الدايرة (112px)
    var kx = m > cap ? dx / m * cap : dx;
    var ky = m > cap ? dy / m * cap : dy;
    if (knobEl) knobEl.style.transform = 'translate(' + kx.toFixed(1) + 'px,' + ky.toFixed(1) + 'px)';
    var d = C.stickToDrive(dx, dy, { max: cap, dead: 8 });
    gasAmt = d.throttle;
    brakeAmt = d.brake;
    gasOn = d.throttle > 0.02;
    brakeOn = d.brake > 0.02;
    var useTilt = tiltEnabled && tiltOn;
    touchSteer = useTilt ? 0 : d.steer;
  }
  function stickRelease() {
    stickPointer = null;
    gasOn = false;
    brakeOn = false;
    gasAmt = 0;
    brakeAmt = 0;
    clearTimeout(stickHideT);
    stickHideT = setTimeout(stickGoHome, 600);   // بيرجع لزاويه بعد ما الصباع يتشال
    touchSteer = 0;
    if (knobEl) knobEl.style.transform = 'translate(0,0)';
  }
  var stageEl = document.getElementById('stage');
  var stickHideT = 0;
  function stickPlaceAt(cx, cy) {
    if (!stickEl || !stageEl) return;
    var st = stageEl.getBoundingClientRect(), half = 56;
    var x = Math.min(Math.max(cx - st.left - half, 4), Math.max(4, st.width - 116));
    var y = Math.min(Math.max(cy - st.top - half, 4), Math.max(4, st.height - 116));
    stickEl.style.left = Math.round(x) + 'px';
    stickEl.style.top = Math.round(y) + 'px';
    stickEl.style.bottom = 'auto';
    stickEl.classList.add('live');
  }
  function stickGoHome() {
    if (!stickEl) return;
    stickEl.classList.remove('live');
    stickEl.style.left = '';
    stickEl.style.top = '';
    stickEl.style.bottom = '';
  }
  /* أول لمس في النص الشمال = الدايرة تظهر تحته، مش في الركن */
  document.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' && state !== 'crash') return;
    var t = e.target;
    if (t && t.closest && t.closest('button, a, #rpad, #tiltBox, .overlay')) return;
    if (!stageEl) return;
    var st = stageEl.getBoundingClientRect();
    var rx = e.clientX - st.left, ry = e.clientY - st.top;
    if (ry < 0 || ry > st.height) return;
    /* الدايرة ما تتحطش فوق البايك: مركزها بيتقفل في الشريط الشمال */
    var bike = window.iaMoto.bikeBox();
    var minCx = st.left + 60, maxCx = Math.max(minCx, bike.left - 60);   // إحداثيات شاشة
    if (e.clientX > maxCx + 24) return;              // لمس بعيد عن الشريط الشمال = مش تحكم
    var cx2 = Math.min(Math.max(e.clientX, minCx), maxCx);
    var row = document.getElementById('tiltBox');
    var rowBottom = 0;
    [document.querySelector('.hud'), row, document.getElementById('btnPause')].forEach(function (el) {
      if (!el || el.hidden) return;
      var b = el.getBoundingClientRect();
      if (b.height > 0 && b.bottom > rowBottom) rowBottom = b.bottom;
    });
    if (e.clientY < rowBottom + 8) return;
    stickPlaceAt(cx2, e.clientY);
    stickPointer = e.pointerId;
    try { stickEl.setPointerCapture(e.pointerId); } catch (err) {}
    armTilt();
    stickMove(e);
    clearTimeout(stickHideT);
  }, true);
  if (stickEl) {
    stickEl.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      stickPointer = e.pointerId;
      try { stickEl.setPointerCapture(e.pointerId); } catch (err) {}
      armTilt();
      stickMove(e);
    });
    stickEl.addEventListener('pointermove', function (e) { if (stickPointer === e.pointerId) stickMove(e); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) {
      stickEl.addEventListener(ev, function (e) { if (stickPointer === e.pointerId) stickRelease(); });
    });
    stickEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  /* ---------- يمين الشاشة: لكمة كبيرة (تضغط وتفضل تضرب) + رفسة ---------- */
  var punchHoldT = 0;
  function punchPress(e) {
    if (e) e.preventDefault();
    armTilt();
    strike('punch', 0);          // الناحية بتتحدد لوحدها: ناحية أقرب خصم
    clearInterval(punchHoldT);
    punchHoldT = setInterval(function () {
      if (state !== 'playing') { clearInterval(punchHoldT); return; }
      strike('punch', 0);
    }, 130);
  }
  function punchRelease() { clearInterval(punchHoldT); punchHoldT = 0; }
  if (punchBtn) {
    punchBtn.addEventListener('pointerdown', punchPress);
    ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(function (ev) {
      punchBtn.addEventListener(ev, punchRelease);
    });
    punchBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  if (kickBtn) {
    kickBtn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      armTilt();
      strike('kick', 0);
    });
    kickBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  btnCal.addEventListener('click', function (e) { e.preventDefault(); calibrate(false); });
  permBtn.addEventListener('click', function (e) { e.preventDefault(); askTilt(); });
  btnPerm.addEventListener('click', function (e) { e.preventDefault(); askTilt(); });

  ovBtn.addEventListener('click', function () {
    armTilt();                       // ضغطة المستخدم نفسها: هنا بس iOS بيقبل الطلب
    if (ovBtn.dataset.act === 'resume') resume(); else startRun();
  });

  /* اللمس: ضغطة صغيرة = لكمة على ناحية الإيد، وسحب لتحت = وقفة فورية */
  var tap = null;
  stage.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    armTilt();
    if (state === 'ready' || state === 'over') { startRun(); return; }
    tap = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  stage.addEventListener('pointermove', function (e) {
    if (!tap) return;
    var dy = e.clientY - tap.y, dx = e.clientX - tap.x;
    if (dy > 70 && Math.abs(dy) > Math.abs(dx) * 1.6 && Date.now() - tap.t < 800) {
      tap = null;
      if (state === 'playing' || state === 'crash') { pause(); toast('Paused - swipe right to leave', 1800); }
    }
  });
  stage.addEventListener('pointerup', function (e) {
    if (!tap) return;
    var dy = e.clientY - tap.y, dx = e.clientX - tap.x;
    var still = Math.abs(dx) < 12 && Math.abs(dy) < 12 && Date.now() - tap.t < 500;
    tap = null;
    if (!still || state !== 'playing') return;
    punch(e.clientX < W / 2 ? -1 : 1);
  });
  stage.addEventListener('pointercancel', function () { tap = null; });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { setTouch(-1, true); e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { setTouch(1, true); e.preventDefault(); }
    else if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      if (state === 'ready' || state === 'over') startRun(); else punch();
    } else if (e.key === 'c' || e.key === 'C') { calibrate(false); }
    else if (e.key === 'Escape') { pause(); }
  });
  document.addEventListener('keyup', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') setTouch(-1, false);
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') setTouch(1, false);
  });

  window.addEventListener('pageshow', function () { attachOrient(); syncTiltUI(); });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { attachOrient(); syncTiltUI(); }
    if (document.hidden && state === 'playing') pause();
  });

  /* إيماءات التطبيق (سحب Right/Left) بتقف وقت اللعب: الأسهم هي التحكم */
  function gesturesOff() { window.iaGameNoGestures = (state === 'playing' || state === 'crash'); }

  loadSprites();
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener('orientationchange', function () {
    setTimeout(function () {
      resize();
      if (tiltOn) calibrate(true);
    }, 260);
  });

  /* ---------- خطّاف للاختبار على الموقع الحقيقي (مش بيظهر في الواجهة) ---------- */
  window.iaMoto = {
    start: startRun, pause: pause, resume: resume, calibrate: calibrate,
    punch: function (side) { punch(side === undefined ? 0 : side); },
    strike: function (kind, side) { strike(kind || 'punch', side === undefined ? 0 : side); },
    gas: function (v) { gasAmt = C.clamp(Number(v) || 0, 0, 1); gasOn = gasAmt > 0; },
    brake: function (v) { brakeAmt = C.clamp(Number(v) || 0, 0, 1); brakeOn = brakeAmt > 0; },
    stick: function (dx, dy) { stickMove({ clientX: stickEl.getBoundingClientRect().left + stickEl.getBoundingClientRect().width / 2 + (Number(dx) || 0), clientY: stickEl.getBoundingClientRect().top + stickEl.getBoundingClientRect().height / 2 + (Number(dy) || 0) }); },
    stickRelease: function () { stickRelease(); },
    steer: function (v) { touchSteer = C.clamp(Number(v) || 0, -1, 1); },
    tilt: function (v) {
      tiltRaw = Number(v);
      tiltSeen = true;
      var key = String(screenAngle());
      var neutral = typeof neutralByAngle[key] === 'number' ? neutralByAngle[key] : 0;
      tiltSteer = C.tiltToSteer({ tilt: tiltRaw, neutral: neutral, dead: 2.5, max: 18 });
      paintTilt();
    },
    crash: crash,
    allowTilt: function () { enableTilt(); },
    /* خطّاف اختبار: بيحط عربية/خصم على مسافة وحارة محددة */
    place: function (kind, dz, x) {
      objects.push({
        kind: kind === 'rival' ? 'rival' : 'car',
        z: distance + (Number(dz) || 10), x: Number(x) || 0,
        kmh: kind === 'rival' ? Math.max(40, speedKmh - 12) : 40,
        color: kind === 'rival' ? '#8a3a2e' : CAR_COLORS[0],
        helmet: '#e2be60', state: 'ride', seed: 1, hitT: 0, hitDir: 1
      });
    },
    /* خطّاف قياس: حدود البايك المرسومة بالسنتيمتر على الشاشة */
    bikeBox: function () {
      var p = project(0, playerX);
      var h = C.clamp(H * 0.21, 78, 168), w = h * 0.60;
      return { left: Math.round(p.x - w * 0.62), right: Math.round(p.x + w * 0.62),
               top: Math.round(H - 8 - LIFT - h), bottom: Math.round(H - 8 - LIFT), w: Math.round(w), h: Math.round(h) };
    },
    stats: function () {
      return {
        state: state, distance: Math.round(distance), speed: Math.round(speedKmh),
        hearts: hearts, score: score, objects: objects.length, fps: fps, knockouts: knockouts,
        gas: Number(gasAmt.toFixed(2)), brake: Number(brakeAmt.toFixed(2)), tilt: tiltOn, tiltSeen: tiltSeen, perm: permSaved, lean: lean, grade: grade, grace: graceT, dpr: dpr, w: W, h: H,
        playerX: Number(playerX.toFixed(2)), steer: Number(steer.toFixed(2)),
        pushVel: Number(pushVel.toFixed(2)), wobble: Number(wobble.toFixed(2)), stagger: Number(staggerT.toFixed(2)),
        bonus: bonus, crashSpeed: Math.round(crashSpeed),
        objs: objects.map(function (o) { return { k: o.kind, dz: Math.round(o.z - distance), x: Number(o.x.toFixed(2)), st: o.state }; })
      };
    }
  };

  /* ---------- البداية ---------- */
  resize();
  paintHud(true);
  readyScreen();
  draw(0);
  syncTiltUI();
  applyTiltMode();
  if (!needsPerm()) enableTilt(true);
  /* لو الإذن متسجل قبل كده: أول لمسة بترجّعه من غير أي كلام */
  setInterval(gesturesOff, 400);
})();
