/* IA — «Road Beast»: سباق موتوسيكلات بمنظر من ورا الدراجة.
   الطريق بيتحسب بإسقاط بسيط (pseudo-3D) على canvas، من غير صور ولا مكتبات،
   وبيشتغل أوفلاين لأن الـservice worker بيخزن الملفات.
   الميل من DeviceOrientationEvent، وفيه أسهم لمس بديلة بتشتغل من غير أي إذن.
   المنطق الصافي (الميل، Speed، الانحناء، المدى) في motocore.js. */
(function () {
  'use strict';

  var C = window.iaMotoCore;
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
  var actionPad = document.getElementById('actionPad');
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
  var STEER_RATE = 1.3;       // وحدة/ثانية عند توجيه كامل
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
  var kickCdL = 0, kickCdR = 0, kickT = 0, kicks = 0;
  /* scoreOf بتحسب 150 لكل خصم، والرفسة بـ100: كل رفسة بتنقص 50 */
  function recalcScore() { score = C.scoreOf(distance, knockouts) - 50 * kicks; }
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
    drawHills(distance * 0.55, 30, horizon + 2, '#7d9a80');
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
        var px = a.x + side * a.w * 1.20;
        var ph = Math.max(2, a.s * 0.60);
        var pw = Math.max(1.2, a.s * 0.035);
        ctx.fillStyle = 'rgba(246,244,236,.95)';
        ctx.fillRect(px - pw, a.y - ph, pw * 2, ph);
        ctx.fillStyle = 'rgba(206,58,44,.95)';
        ctx.fillRect(px - pw, a.y - ph, pw * 2, Math.max(1, ph * 0.18));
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
    var x = p.x - w / 2, y = p.y - h;

    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, w * 0.58, Math.max(1.5, h * 0.075), 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    if (obj.roll) { ctx.translate(p.x, p.y); ctx.rotate(obj.roll); ctx.translate(-p.x, -p.y); }

    ctx.fillStyle = '#0a0a0b';
    roundRect(x + w * 0.005, y + h * 0.62, w * 0.16, h * 0.34, w * 0.04);
    roundRect(x + w * 0.835, y + h * 0.62, w * 0.16, h * 0.34, w * 0.04);

    if (type === 'truck') {
      ctx.fillStyle = '#1b1916';
      roundRect(x + w * 0.05, y + h * 0.26, w * 0.90, h * 0.48, w * 0.04);
      ctx.fillStyle = 'rgba(226,190,96,.10)';
      roundRect(x + w * 0.10, y + h * 0.34, w * 0.80, h * 0.10, w * 0.03);
      ctx.fillStyle = obj.color;
      roundRect(x + w * 0.01, y + h * 0.74, w * 0.98, h * 0.20, w * 0.03);
    } else {
      ctx.fillStyle = obj.color;
      roundRect(x, y + h * 0.30, w, h * 0.58, w * 0.10);
      ctx.fillStyle = 'rgba(8,8,10,.88)';
      roundRect(x + w * 0.12, y + h * 0.08, w * 0.76, h * 0.36, w * 0.07);
      ctx.fillStyle = 'rgba(226,190,96,.14)';
      roundRect(x + w * 0.16, y + h * 0.12, w * 0.68, h * 0.08, w * 0.03);
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      roundRect(x + w * 0.05, y + h * 0.33, w * 0.90, h * 0.07, w * 0.03);
    }

    var lg = ctx.createRadialGradient(p.x, y + h * 0.74, 0, p.x, y + h * 0.74, w * 0.75);
    lg.addColorStop(0, 'rgba(224,90,74,.30)');
    lg.addColorStop(1, 'rgba(224,90,74,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(x - w * 0.3, y + h * 0.55, w * 1.6, h * 0.35);

    ctx.fillStyle = '#ff6a52';
    roundRect(x + w * 0.06, y + h * 0.70, w * 0.24, h * 0.12, w * 0.03);
    roundRect(x + w * 0.70, y + h * 0.70, w * 0.24, h * 0.12, w * 0.03);
    ctx.fillStyle = 'rgba(240,232,214,.5)';
    roundRect(x + w * 0.40, y + h * 0.84, w * 0.20, h * 0.06, w * 0.02);
    ctx.restore();
  }

  function drawRival(p, obj) {
    var h = 1.8 * p.s, w = 0.95 * p.s;
    if (h < 5) return;
    var lean = obj.state === 'hit' ? (obj.hitDir || 1) * (0.35 + Math.min(0.6, obj.hitT * 1.6)) : (obj.lean || 0) * 0.3 + Math.sin(obj.z * 0.6 + obj.seed) * 0.03;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(lean);
    ctx.fillStyle = 'rgba(0,0,0,.42)';
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.55, Math.max(1.5, h * 0.05), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0c';
    roundRect(-w * 0.17, -h * 0.34, w * 0.34, h * 0.34, w * 0.11);
    ctx.fillStyle = 'rgba(226,190,96,.20)';
    roundRect(-w * 0.13, -h * 0.28, w * 0.26, h * 0.06, w * 0.02);
    ctx.fillStyle = obj.color;
    roundRect(-w * 0.32, -h * 0.56, w * 0.64, h * 0.26, w * 0.12);
    ctx.fillStyle = '#3d352b';
    roundRect(-w * 0.36, -h * 0.96, w * 0.72, h * 0.44, w * 0.18);
    ctx.fillStyle = 'rgba(226,190,96,.35)';
    roundRect(-w * 0.05, -h * 0.96, w * 0.10, h * 0.40, w * 0.03);
    ctx.fillStyle = '#4a3f33';
    roundRect(-w * 0.58, -h * 0.86, w * 0.24, h * 0.10, w * 0.05);
    roundRect(w * 0.34, -h * 0.86, w * 0.24, h * 0.10, w * 0.05);
    ctx.fillStyle = obj.helmet || '#e2be60';
    ctx.beginPath();
    ctx.arc(0, -h * 1.02, w * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(16,13,7,.75)';
    roundRect(-w * 0.20, -h * 1.07, w * 0.40, h * 0.045, w * 0.02);
    ctx.restore();
  }

  /* الدراجة بتاعتك: من ورا، في نص تحت الشاشة، بتميل مع التوجيه */
  function drawPlayer() {
    var p = project(0, playerX);
    var h = C.clamp(H * 0.21, 96, 168);   // B: 18% من ارتفاع الشاشة
    var w = h * 0.60;
    var crashed = state === 'crash';
    var tumble = crashed ? 1 - C.clamp(crashT / CRASH_T, 0, 1) : 0;
    tumble = tumble * 0.75;
    var leanA = crashed ? (0.5 + tumble * 1.7) : lean * 0.30;
    var bob = state === 'playing' ? Math.sin(t * 24) * h * 0.0035 + susp * h * 0.008 : 0;
    var wheelA = wheel % (Math.PI * 2);

    ctx.save();
    ctx.translate(p.x, H - 8 - LIFT + bob + (crashed ? tumble * h * 0.30 : 0));
    ctx.rotate(leanA);

    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.beginPath();
    ctx.ellipse(0, -2, w * 0.62, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();

    /* العجلة الخلفية: خطوط الكاوتش بتلف مع Speed */
    ctx.save();
    ctx.beginPath();
    roundRect(-w * 0.18, -h * 0.34, w * 0.36, h * 0.34, w * 0.11);
    ctx.restore();
    ctx.fillStyle = '#08080a';
    roundRect(-w * 0.18, -h * 0.34, w * 0.36, h * 0.34, w * 0.11);
    ctx.fillStyle = 'rgba(226,190,96,.20)';
    for (var k = 0; k < 3; k++) {
      var yy = -h * 0.32 + ((wheelA / (Math.PI * 2)) * h * 0.30 + k * h * 0.10) % (h * 0.30);
      ctx.fillRect(-w * 0.14, yy, w * 0.28, Math.max(1, h * 0.008));
    }
    ctx.fillStyle = 'rgba(226,190,96,.30)';
    roundRect(-w * 0.03, -h * 0.28, w * 0.06, h * 0.24, w * 0.02);

    /* الشكمان + شعلة */
    ctx.fillStyle = '#6b6156';
    roundRect(w * 0.14, -h * 0.30, w * 0.10, h * 0.16, w * 0.03);
    if (state === 'playing' && speedKmh > 145) {
      var fl = C.clamp((speedKmh - 145) / 55, 0, 1);
      var fg = ctx.createRadialGradient(w * 0.19, -h * 0.30, 0, w * 0.19, -h * 0.30, w * 0.20 * fl);
      fg.addColorStop(0, 'rgba(255,214,120,.9)');
      fg.addColorStop(1, 'rgba(226,120,60,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(w * 0.19, -h * 0.30, w * 0.20 * fl, 0, Math.PI * 2);
      ctx.fill();
    }

    /* المقعد والذيل */
    ctx.fillStyle = '#1b1814';
    roundRect(-w * 0.26, -h * 0.56, w * 0.52, h * 0.14, w * 0.06);
    ctx.fillStyle = '#e0786a';
    roundRect(-w * 0.10, -h * 0.44, w * 0.20, h * 0.045, w * 0.02);
    var tl = ctx.createRadialGradient(0, -h * 0.42, 0, 0, -h * 0.42, w * 0.55);
    tl.addColorStop(0, 'rgba(224,120,106,.35)');
    tl.addColorStop(1, 'rgba(224,120,106,0)');
    ctx.fillStyle = tl;
    ctx.fillRect(-w * 0.6, -h * 0.60, w * 1.2, h * 0.4);

    /* جسم الراكب */
    ctx.fillStyle = '#3a332a';
    ctx.beginPath();
    ctx.moveTo(-w * 0.30, -h * 0.58);
    ctx.lineTo(-w * 0.36, -h * 0.92);
    ctx.quadraticCurveTo(0, -h * 1.02, w * 0.36, -h * 0.92);
    ctx.lineTo(w * 0.30, -h * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(212,175,55,.95)';
    roundRect(-w * 0.05, -h * 0.94, w * 0.10, h * 0.34, w * 0.02);
    ctx.fillStyle = 'rgba(226,190,96,.5)';
    roundRect(-w * 0.34, -h * 0.93, w * 0.07, h * 0.10, w * 0.02);
    roundRect(w * 0.27, -h * 0.93, w * 0.07, h * 0.10, w * 0.02);

    /* الذراعين + الPunch */
    ctx.strokeStyle = '#2f2a22';
    ctx.lineWidth = w * 0.13;
    ctx.lineCap = 'round';
    var punchK = punchT > 0 ? Math.sin((1 - punchT / 0.3) * Math.PI) : 0;
    var kL = punchDir < 0 ? punchK : 0, kR = punchDir > 0 ? punchK : 0;
    ctx.beginPath();
    ctx.moveTo(-w * 0.30, -h * 0.86);
    ctx.lineTo(-w * (0.50 + kL * 0.34), -h * (0.62 + kL * 0.10));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.30, -h * 0.86);
    ctx.lineTo(w * (0.50 + kR * 0.34), -h * (0.62 + kR * 0.10));
    ctx.stroke();
    ctx.strokeStyle = '#4a4234';
    ctx.lineWidth = w * 0.05;
    ctx.beginPath();
    ctx.moveTo(-w * (0.44 + kL * 0.34), -h * (0.62 + kL * 0.10));
    ctx.lineTo(-w * (0.58 + kL * 0.34), -h * (0.62 + kL * 0.10));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * (0.44 + kR * 0.34), -h * (0.62 + kR * 0.10));
    ctx.lineTo(w * (0.58 + kR * 0.34), -h * (0.62 + kR * 0.10));
    ctx.stroke();

    /* الخوذة */
    ctx.fillStyle = '#1a1712';
    roundRect(-w * 0.10, -h * 1.00, w * 0.20, h * 0.06, w * 0.03);
    ctx.fillStyle = '#e2be60';
    ctx.beginPath();
    ctx.arc(0, -h * 1.10, w * 0.165, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,246,214,.55)';
    ctx.beginPath();
    ctx.arc(-w * 0.05, -h * 1.145, w * 0.055, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(16,13,7,.8)';
    roundRect(-w * 0.145, -h * 1.145, w * 0.29, h * 0.035, w * 0.02);
    ctx.restore();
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
    if (!actionPad) return;
    var zl = actionPad.querySelector('.z-tl'), zr = actionPad.querySelector('.z-tr');
    if (zl) zl.classList.toggle('ready', !!l);
    if (zr) zr.classList.toggle('ready', !!r);
  }

  /* ---------- اللعب ---------- */
  function spawn(diff) {
    if (C.nextKind(diff, Math.random()) === 'rival') {
      var side = Math.random() < 0.5 ? -1 : 1;
      var lane = C.clamp(playerX + side * (0.45 + Math.random() * 0.4), -0.9, 0.9);
      objects.push({
        kind: 'rival', z: distance + 16 + Math.random() * 20, x: lane,
        kmh: Math.max(50, C.speedAt(distance) - (12 + Math.random() * 18)),
        color: '#a8503c', helmet: Math.random() < 0.5 ? '#e2be60' : '#c9c2b2',
        state: 'ride', seed: Math.random() * 6, hitT: 0, hitDir: lane < 0 ? -1 : 1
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
    var l = C.leanStep(lean, leanVel, steer, dt, 170, 16);
    lean = l.lean;
    leanVel = l.vel;

    var off = C.offRoad(playerX);
    var speedK = C.clamp(speedKmh / C.TOP_KMH, 0, 1);
    var steerRate = STEER_RATE * (1.15 - 0.35 * speedK);
    playerX += lean * steerRate * dt * (off ? 0.55 : 1);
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
      if (o.state === 'hit') {
        o.hitT += dt;
        o.x += o.hitDir * dt * 1.5;
        o.z += (o.kmh / 3.6) * dt;
        if (o.hitT > 1.1) objects.splice(i, 1);
        continue;
      }
      o.z += (o.kmh / 3.6) * dt;
      if (o.kind === 'rival') o.lean = (o.x - playerX) * -0.8 + Math.sin(t * 2 + o.seed) * 0.2;
      var dz = o.z - distance;
      if (dz < -18) { objects.splice(i, 1); continue; }
      if (graceT <= 0 && C.hits(playerX, o.x, dz, o.kind === 'rival' ? 'rival' : (o.ctype || 'sedan'))) { crash(); return; }
      if (o.kind === 'rival' && C.inPunchReach(playerX, o.x, dz)) {
        if (C.sideOf(playerX, o.x) < 0) reachL = true; else reachR = true;
      }
    }
    setPunchSides(reachL, reachR);
    paintHud();
  }

  function crash() {
    if (state !== 'playing') return;
    brakeOn = false; gasOn = false;
    state = 'crash';
    crashT = CRASH_T;
    hearts = Math.max(0, hearts - 1);
    speedKmh = 0;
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
    punchDir = sd || 1;
    if (!pick) return;
    var gain = isKick ? 100 : 150;
    pick.state = 'hit';
    pick.hitT = 0;
    pick.hitDir = pick.x < playerX ? -1 : 1;
    knockouts++;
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
      var fs = Math.round(C.clamp(H * 0.05, 24, 38));
      ctx.font = '800 ' + fs + 'px -apple-system,BlinkMacSystemFont,"SF Arabic",Tahoma,Arial,sans-serif';
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(3,3,4,.72)';
      var tw = ctx.measureText('Crashed!').width;
      roundRect(cx - tw / 2 - 14, H * 0.30 - fs, tw + 28, fs * 1.5, 14);
      ctx.fillStyle = '#e2be60';
      ctx.fillText('Crashed!', cx, H * 0.30);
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
      if (crashT <= 0) {
        if (hearts <= 0) { gameOver(); return; }
        state = 'playing';
        speedKmh = 42;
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
    if (t && t.closest && t.closest('button, a, .azone, #tiltBox, .overlay')) return;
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

  /* ---------- Action Pad: كل منطقة بتضرب لحظة اللمس ---------- */
  function actFromZone(name) {
    if (name === 'punch-l') strike('punch', -1);
    else if (name === 'punch-r') strike('punch', 1);
    else if (name === 'kick-l') strike('kick', -1);
    else if (name === 'kick-r') strike('kick', 1);
  }
  if (actionPad) {
    actionPad.addEventListener('pointerdown', function (e) {
      var z = e.target && e.target.closest ? e.target.closest('.azone') : null;
      if (!z) return;
      e.preventDefault();
      armTilt();
      z.classList.add('on');
      actFromZone(z.getAttribute('data-act'));
      setTimeout(function () { z.classList.remove('on'); }, 140);
    });
    actionPad.addEventListener('contextmenu', function (e) { e.preventDefault(); });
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
      var h = C.clamp(H * 0.21, 96, 168), w = h * 0.60;
      return { left: Math.round(p.x - w * 0.62), right: Math.round(p.x + w * 0.62),
               top: Math.round(H - 8 - LIFT - h), bottom: Math.round(H - 8 - LIFT), w: Math.round(w), h: Math.round(h) };
    },
    stats: function () {
      return {
        state: state, distance: Math.round(distance), speed: Math.round(speedKmh),
        hearts: hearts, score: score, objects: objects.length, fps: fps, knockouts: knockouts,
        gas: Number(gasAmt.toFixed(2)), brake: Number(brakeAmt.toFixed(2)), tilt: tiltOn, tiltSeen: tiltSeen, perm: permSaved, lean: lean, grade: grade, grace: graceT, dpr: dpr, w: W, h: H,
        playerX: Number(playerX.toFixed(2)), steer: Number(steer.toFixed(2))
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
