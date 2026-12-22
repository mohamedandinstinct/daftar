/* IA — «وحش الطريق»: سباق موتوسيكلات بمنظر من ورا الدراجة.
   الطريق بيتحسب بإسقاط بسيط (pseudo-3D) على canvas، من غير صور ولا مكتبات،
   وبيشتغل أوفلاين لأن الـservice worker بيخزن الملفات.
   الميل من DeviceOrientationEvent، وفيه أسهم لمس بديلة بتشتغل من غير أي إذن.
   المنطق الصافي (الميل، السرعة، الانحناء، المدى) في motocore.js. */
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
  var btnLeft = document.getElementById('btnLeft');
  var btnRight = document.getElementById('btnRight');
  var btnPunch = document.getElementById('btnPunch');
  var btnCal = document.getElementById('btnCal');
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
    skyGrad.addColorStop(0, '#15120d');
    skyGrad.addColorStop(0.75, '#0b0b0c');
    skyGrad.addColorStop(1, '#08080a');
    groundGrad = ctx.createLinearGradient(0, horizon, 0, H);
    groundGrad.addColorStop(0, '#0a0a09');
    groundGrad.addColorStop(1, '#111110');
    vignette = ctx.createRadialGradient(cx, H * 0.55, H * 0.22, cx, H * 0.55, H * 0.92);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.55)');
    draw();
  }

  /* ---------- الطريق ---------- */
  function buildRoad() {
    roadPts.length = 0;
    var X = 0, hd = 0, prevD = 0;
    var pX = playerX * ROAD_HALF;
    for (var i = 0; i < SAMPLES; i++) {
      var f = i / (SAMPLES - 1);
      var d = Z_NEAR * Math.pow(Z_FAR / Z_NEAR, f);
      var ds = d - prevD;
      prevD = d;
      hd += C.curveAt(distance - CAM_BACK + d) * CURVE_K * ds;
      X += hd * ds;
      var s = focal / d;
      roadPts.push({
        d: d, X: X, s: s,
        x: cx + (X - pX) * s,
        y: horizon + CAM_H * s,
        w: ROAD_HALF * s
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
    return { X: a.X + (b.X - a.X) * k, s: focal / dz };
  }
  function project(dz, lateral) {
    var dCam = dz + CAM_BACK;
    if (dCam < Z_NEAR) dCam = Z_NEAR;
    var r = roadAt(dCam);
    var s = focal / dCam;
    return {
      x: cx + (r.X + lateral * ROAD_HALF - playerX * ROAD_HALF) * s,
      y: horizon + CAM_H * s,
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

  function renderRoad() {
    ctx.globalAlpha = 1;
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, horizon + 2);
    if (!STARS) seedStars();
    ctx.fillStyle = 'rgba(226,190,96,.20)';
    for (var st = 0; st < STARS.length; st++) {
      var s2 = STARS[st];
      ctx.fillRect(s2.x * W, s2.y * (horizon - 12), s2.r, s2.r);
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizon, W, H - horizon);
    drawHills(distance * 0.55, 30, horizon + 2, '#111116');
    drawHills(distance * 1.15, 17, horizon + 3, '#0b0b0f');
    ctx.fillStyle = 'rgba(226,190,96,.10)';
    ctx.fillRect(0, horizon - 1, W, 2);

    for (var i = SAMPLES - 1; i > 0; i--) {
      var a = roadPts[i], b = roadPts[i - 1];
      var fade = C.clamp(1 - (a.d - 24) / 150, 0.10, 1);
      ctx.globalAlpha = fade;
      var seg = Math.floor(a.d / 7) % 2;
      if (seg) { ctx.fillStyle = '#0f0f0d'; ctx.fillRect(0, a.y, W, Math.max(1, b.y - a.y + 1)); }

      ctx.fillStyle = seg ? '#232019' : '#1f1c17';
      quad(b.x - b.w, b.y, b.x + b.w, b.y, a.x + a.w, a.y, a.x - a.w, a.y);

      var rw = b.w * 0.085, rw2 = a.w * 0.085;
      ctx.fillStyle = seg ? '#4a3c16' : '#1c1913';
      quad(b.x - b.w, b.y, b.x - b.w + rw, b.y, a.x - a.w + rw2, a.y, a.x - a.w, a.y);
      quad(b.x + b.w - rw, b.y, b.x + b.w, b.y, a.x + a.w, a.y, a.x + a.w - rw2, a.y);

      if (seg) {
        ctx.fillStyle = 'rgba(240,223,174,.55)';
        quad(b.x - b.w * 0.018, b.y, b.x + b.w * 0.018, b.y, a.x + a.w * 0.018, a.y, a.x - a.w * 0.018, a.y);
      }
      ctx.fillStyle = 'rgba(226,190,96,.18)';
      quad(b.x - b.w * 0.985, b.y, b.x - b.w * 0.955, b.y, a.x - a.w * 0.955, a.y, a.x - a.w * 0.985, a.y);
      quad(b.x + b.w * 0.955, b.y, b.x + b.w * 0.985, b.y, a.x + a.w * 0.985, a.y, a.x + a.w * 0.955, a.y);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- العربيات والخصوم ---------- */
  function drawCar(p, obj) {
    var w = 1.9 * p.s, h = 1.45 * p.s;
    if (w < 2.5) return;
    var x = p.x - w / 2, y = p.y - h;
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, w * 0.55, Math.max(1.5, h * 0.09), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0b0b';
    roundRect(x + w * 0.01, y + h * 0.60, w * 0.15, h * 0.32, w * 0.04);
    roundRect(x + w * 0.84, y + h * 0.60, w * 0.15, h * 0.32, w * 0.04);
    ctx.fillStyle = obj.color;
    roundRect(x, y + h * 0.30, w, h * 0.58, w * 0.10);
    ctx.fillStyle = 'rgba(8,8,10,.84)';
    roundRect(x + w * 0.12, y + h * 0.10, w * 0.76, h * 0.34, w * 0.07);
    ctx.fillStyle = 'rgba(226,190,96,.10)';
    roundRect(x + w * 0.16, y + h * 0.14, w * 0.68, h * 0.09, w * 0.04);
    ctx.fillStyle = '#e0786a';
    roundRect(x + w * 0.07, y + h * 0.70, w * 0.21, h * 0.11, w * 0.03);
    roundRect(x + w * 0.72, y + h * 0.70, w * 0.21, h * 0.11, w * 0.03);
  }

  function drawRival(p, obj) {
    var h = 1.8 * p.s, w = 0.95 * p.s;
    if (h < 5) return;
    var lean = obj.state === 'hit' ? (obj.hitDir || 1) * 0.6 : Math.sin(obj.z * 0.6 + obj.seed) * 0.06;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(lean);
    ctx.fillStyle = 'rgba(0,0,0,.42)';
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.55, Math.max(1.5, h * 0.05), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0c0c0c';
    roundRect(-w * 0.17, -h * 0.32, w * 0.34, h * 0.32, w * 0.11);
    ctx.fillStyle = obj.color;
    roundRect(-w * 0.32, -h * 0.54, w * 0.64, h * 0.26, w * 0.12);
    ctx.fillStyle = '#4a3f33';
    roundRect(-w * 0.36, -h * 0.94, w * 0.72, h * 0.44, w * 0.18);
    roundRect(-w * 0.58, -h * 0.84, w * 0.24, h * 0.10, w * 0.05);
    roundRect(w * 0.34, -h * 0.84, w * 0.24, h * 0.10, w * 0.05);
    ctx.fillStyle = obj.helmet || '#e2be60';
    ctx.beginPath();
    ctx.arc(0, -h * 1.00, w * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /* الدراجة بتاعتك: من ورا، في نص تحت الشاشة، بتميل مع التوجيه */
  function drawPlayer() {
    /* الدراجة بتترسم تحت في الكادر (زي كل ألعاب الطريق): الكاميرا وراها شوية،
       والإسقاط بيتحسب من مكان الكاميرا، فاللي قدامك بيقرب بالتدريج. */
    var p = project(0, playerX);
    var h = C.clamp(H * 0.31, 108, 236);
    var w = h * 0.60;
    var lean = state === 'crash' ? 0.62 : steer * 0.18;
    var bob = state === 'playing' ? Math.sin(t * 18) * h * 0.006 : 0;
    ctx.save();
    ctx.translate(p.x, H - 8 + bob);
    ctx.rotate(lean);

    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.beginPath();
    ctx.ellipse(0, -2, w * 0.62, h * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#08080a';
    roundRect(-w * 0.18, -h * 0.34, w * 0.36, h * 0.34, w * 0.11);
    ctx.fillStyle = 'rgba(226,190,96,.16)';
    roundRect(-w * 0.135, -h * 0.30, w * 0.27, h * 0.06, w * 0.03);
    ctx.fillStyle = 'rgba(226,190,96,.28)';
    roundRect(-w * 0.03, -h * 0.28, w * 0.06, h * 0.24, w * 0.02);

    ctx.fillStyle = '#c9a63a';
    ctx.beginPath();
    ctx.moveTo(-w * 0.30, -h * 0.42);
    ctx.quadraticCurveTo(0, -h * 0.60, w * 0.30, -h * 0.42);
    ctx.lineTo(w * 0.22, -h * 0.34);
    ctx.quadraticCurveTo(0, -h * 0.50, -w * 0.22, -h * 0.34);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#8a8072';
    roundRect(-w * 0.46, -h * 0.33, w * 0.18, h * 0.075, w * 0.03);
    roundRect(w * 0.28, -h * 0.33, w * 0.18, h * 0.075, w * 0.03);
    ctx.fillStyle = '#e0786a';
    roundRect(-w * 0.11, -h * 0.435, w * 0.22, h * 0.05, w * 0.02);

    ctx.fillStyle = '#1b1814';
    roundRect(-w * 0.26, -h * 0.56, w * 0.52, h * 0.14, w * 0.06);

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
    ctx.fillStyle = 'rgba(226,190,96,.55)';
    roundRect(-w * 0.34, -h * 0.93, w * 0.07, h * 0.10, w * 0.02);
    roundRect(w * 0.27, -h * 0.93, w * 0.07, h * 0.10, w * 0.02);

    ctx.strokeStyle = '#2f2a22';
    ctx.lineWidth = w * 0.13;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-w * 0.30, -h * 0.86); ctx.lineTo(-w * 0.50, -h * 0.62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.30, -h * 0.86); ctx.lineTo(w * 0.50, -h * 0.62); ctx.stroke();
    ctx.strokeStyle = '#4a4234';
    ctx.lineWidth = w * 0.05;
    ctx.beginPath(); ctx.moveTo(-w * 0.58, -h * 0.62); ctx.lineTo(-w * 0.44, -h * 0.62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.44, -h * 0.62); ctx.lineTo(w * 0.58, -h * 0.62); ctx.stroke();

    ctx.fillStyle = '#1a1712';
    roundRect(-w * 0.10, -h * 1.00, w * 0.20, h * 0.06, w * 0.03);
    ctx.fillStyle = '#e2be60';
    ctx.beginPath();
    ctx.arc(0, -h * 1.10, w * 0.165, 0, Math.PI * 2);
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
    ovBtn.textContent = cfg.btn || 'ابدأ';
    ovBtn.dataset.act = cfg.act || 'start';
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

  /* القلوب التلاتة ظاهرة دايماً: المتبقي مليان، واللي راح مفرّغ */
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
  function setPunch(v) {
    if (hudCache.punch === v) return;
    hudCache.punch = v;
    btnPunch.hidden = !v;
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
      objects.push({
        kind: 'car', z: distance + 125 + Math.random() * 60,
        x: (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.62),
        kmh: 55 + Math.random() * 30,
        color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
        state: 'ride'
      });
    }
  }

  function update(dt) {
    t += dt;
    punchCd = Math.max(0, punchCd - dt);
    punchT = Math.max(0, punchT - dt);

    steer = C.clamp(tiltSteer + touchSteer, -1, 1);
    var off = C.offRoad(playerX);
    playerX += steer * STEER_RATE * dt * (off ? 0.6 : 1);
    if (Math.abs(playerX) < 1) playerX -= C.curveAt(distance) * DRIFT * dt;
    playerX = C.clamp(playerX, -MAX_X, MAX_X);

    targetKmh = C.speedAt(distance) * (off ? 0.45 : 1);
    if (speedKmh < targetKmh) speedKmh = Math.min(targetKmh, speedKmh + RAMP_KMH_S * dt);
    else speedKmh = Math.max(targetKmh, speedKmh - 140 * dt);

    distance += (speedKmh / 3.6) * dt;
    score = C.scoreOf(distance, knockouts);

    var diff = C.difficultyAt(distance);
    if (distance >= nextSpawnAt) {
      spawn(diff);
      nextSpawnAt = distance + C.spawnGapM(speedKmh, diff, Math.random());
    }

    var reachable = false;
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
      var dz = o.z - distance;
      if (dz < -18) { objects.splice(i, 1); continue; }
      if (C.collides(playerX, o.x, dz)) { crash(); return; }
      if (o.kind === 'rival' && C.inPunchReach(playerX, o.x, dz)) reachable = true;
    }
    setPunch(reachable);
    paintHud();
  }

  function crash() {
    if (state !== 'playing') return;
    state = 'crash';
    crashT = CRASH_T;
    hearts = Math.max(0, hearts - 1);
    speedKmh = 0;
    shake = 0.9;
    flash = 0.55;
    setPunch(false);
    paintHud(true);
  if (window.iaRec) window.iaRec.event('state', {name: 'game-crash', data: {hearts: hearts, speed: Math.round(speedKmh)}});
  }

  function punch() {
    if (state !== 'playing' || punchCd > 0) return;
    punchCd = 0.45;
    punchT = 0.3;
    var pick = null, pickDz = 1e9;
    for (var i = 0; i < objects.length; i++) {
      var o = objects[i];
      if (o.kind !== 'rival' || o.state !== 'ride') continue;
      var dz = o.z - distance;
      if (!C.inPunchReach(playerX, o.x, dz)) continue;
      if (Math.abs(dz) < pickDz) { pickDz = Math.abs(dz); pick = o; }
    }
    if (!pick) return;
    pick.state = 'hit';
    pick.hitT = 0;
    pick.hitDir = pick.x < playerX ? -1 : 1;
    knockouts++;
    score = C.scoreOf(distance, knockouts);
    var pp = project(Math.max(8, pick.z - distance), pick.x);
    popups.push({ text: '+150', x: pp.x, y: pp.y - 24, life: 1.1 });
    flash = 0.2;
    paintHud(true);
    setPunch(false);
    toast('خبطته! +150', 1200);
  }

  function koText(n) {
    if (n === 0) return 'من غير ولا خبطة لخصم';
    if (n === 1) return 'خبّطت خصم واحد';
    if (n === 2) return 'خبّطت خصمين';
    if (n <= 10) return 'خبّطت ' + n + ' خصوم';
    return 'خبّطت ' + n + ' خصم';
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
      title: 'خلصت الجولة',
      text: 'القلوب خلصت — ' + koText(knockouts) + '، وقطعت ' + Math.round(distance) + ' متر.',
      score: score,
      sub: isBest ? 'أعلى نتيجة جديدة!' : 'أعلى نتيجة: ' + best,
      btn: 'العب تاني',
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
    if (state !== 'playing') return;
    state = 'paused';
  if (window.iaRec) window.iaRec.event('state', {name: 'game-pause', data: {score: score}});
    stopLoop();
    window.iaGameNoGestures = false;
    showOverlay({
      title: 'اللعبة واقفة',
      text: 'رجعت للتطبيق؟ كمّل من مكانك.',
      btn: 'كمّل',
      act: 'resume'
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
    var k = C.clamp((speedKmh - 140) / 60, 0, 1);
    if (k <= 0 || state !== 'playing') return;
    ctx.strokeStyle = 'rgba(226,190,96,' + (0.11 * k).toFixed(3) + ')';
    ctx.lineWidth = 2;
    for (var i = 0; i < 7; i++) {
      var y = horizon + (H - horizon) * (0.12 + i * 0.13 + (t * 1.4) % 0.12);
      var len = 26 + 56 * k;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(len, y + 5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(W, y); ctx.lineTo(W - len, y + 5); ctx.stroke();
    }
  }

  function draw(dt) {
    buildRoad();
    ctx.save();
    if (shake > 0) {
      var m = shake * 12;
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    renderRoad();
    renderObjects(dt || 0);
    if (state !== 'over') drawPlayer();
    ctx.restore();
    if (state === 'playing') {
      ctx.fillStyle = 'rgba(226,190,96,.07)';
      var base = H * 0.78;
      for (var i = 0; i < 5; i++) {
        var yy = base + i * (H * 0.05) + ((t * 60) % (H * 0.05));
        var len = W * (0.10 + 0.05 * i);
        ctx.fillRect(0, yy, len, 2);
        ctx.fillRect(W - len, yy, len, 2);
      }
    }
    if (vignette) { ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H); }
    drawSpeedLines();

    if (state === 'crash') {
      ctx.fillStyle = 'rgba(224,120,106,' + (0.06 + flash * 0.55).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
      var fs = Math.round(C.clamp(H * 0.05, 24, 38));
      ctx.font = '800 ' + fs + 'px -apple-system,BlinkMacSystemFont,"SF Arabic",Tahoma,Arial,sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(3,3,4,.72)';
      var tw = ctx.measureText('وقعت!').width;
      roundRect(cx - tw / 2 - 14, H * 0.30 - fs, tw + 28, fs * 1.5, 14);
      ctx.fillStyle = '#e2be60';
      ctx.fillText('وقعت!', cx, H * 0.30);
      ctx.textAlign = 'start';
    } else if (flash > 0) {
      ctx.fillStyle = 'rgba(226,190,96,' + (flash * 0.14).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    if (state === 'playing' && C.offRoad(playerX)) {
      ctx.fillStyle = 'rgba(150,120,70,.07)';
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
    var key = String(screenAngle());
    var neutral = typeof neutralByAngle[key] === 'number' ? neutralByAngle[key] : 0;
    tiltSteer = C.tiltToSteer({ tilt: v, neutral: neutral, dead: 2.5, max: 18 });
    paintTilt();
  }
  /* iOS بيدي إذن الميل لكل تحميل صفحة على حدة: لازم DeviceOrientationEvent.requestPermission
     تتنادى تاني جوه ضغطة المستخدم، وإلا الأحداث مش بتوصل خالص حتى لو الإذن متسجل «granted».
     عشان كده مبنفعش نعتمد على اللي متخزن: بنربط الليسنر على طول، وبنطلب الإذن من أول ضغطة. */
  var permSaved = '';
  try { permSaved = localStorage.getItem(PERM_KEY) || ''; } catch (e) { permSaved = ''; }
  var listenerOn = false, tiltAsking = false;

  function attachOrient() {
    if (listenerOn) return;
    listenerOn = true;
    window.addEventListener('deviceorientation', onOrient, true);
    window.addEventListener('deviceorientationabsolute', onOrient, true);
  }
  attachOrient();          // الربط مش محتاج إذن، والأحداث نفسها هي اللي محتاجاه

  function markPerm(v) { permSaved = v; try { localStorage.setItem(PERM_KEY, v); } catch (e) {} }

  function syncTiltUI() {
    if (tiltOn) {
      tiltBox.hidden = false;
      btnPerm.hidden = true;
      btnCal.hidden = false;
      tiltTrack.hidden = false;
    } else {
      tiltBox.hidden = false;
      btnPerm.hidden = false;
      btnPerm.textContent = permSaved === 'denied' ? 'الميل مش شغال — دوس تاني' : 'اسمح بالميل';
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
    attachOrient();
    if (!silent) toast('الميل شغال — مايل التليفون', 1400);
    setTimeout(function () {
      if (!tiltSeen) noTilt('التليفون مش بيبعت ميل — دوس «اسمح بالميل» تاني، أو العب بالأسهم');
    }, 1800);
  }
  function noTilt(msg) {
    tiltOn = false;
    tiltSteer = 0;
    tiltAsked = true;
    tiltSeen = false;
    syncTiltUI();
    permBtn.hidden = false;
    btnPerm.hidden = false;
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
    catch (e) { tiltAsking = false; noTilt('مفيش ميل على الجهاز ده — العب بالأسهم'); return; }
    Promise.resolve(p).then(function (res) {
      tiltAsking = false;
      if (res === 'granted') { enableTilt(true); return; }
      markPerm('denied');
      noTilt('الإذن مقفول للميل — دوس «اسمح بالميل» تاني، أو العب بالأسهم');
    }).catch(function () {
      tiltAsking = false;
      noTilt('الإذن مقفول للميل — دوس «اسمح بالميل» تاني، أو العب بالأسهم');
    });
  }
  /* بنلقط أول ضغطة في اللعبة عشان الإذن يرجع بهدوء من غير ما نسأل لو متسجل */
  function armTilt() { if (!tiltOn) askTilt(); }
  function calibrate(silent) {
    var key = String(screenAngle());
    if (!tiltOn || tiltRaw === null) {
      if (!silent) toast('مفيش ميل — العب بالأسهم');
      return;
    }
    neutralByAngle[key] = tiltRaw;
    try { localStorage.setItem(CAL_KEY, JSON.stringify(neutralByAngle)); } catch (e) {}
    tiltSteer = 0;
    paintTilt();
    if (!silent) toast('اتظبط على الوضع ده');
  }

  /* ---------- اللمس والكيبورد ---------- */
  var touchL = 0, touchR = 0;
  function setTouch(dir, on) {
    if (dir < 0) touchL = on ? 1 : 0; else touchR = on ? 1 : 0;
    touchSteer = touchR - touchL;
    (dir < 0 ? btnLeft : btnRight).classList.toggle('on', !!on);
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
  function loop(ts) {
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    frames++;
    fpsT += dt;
    if (fpsT >= 1) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }

    flash = Math.max(0, flash - dt * 2.4);
    shake = Math.max(0, shake - dt * 2.4);
    if (state === 'playing') update(dt);
    else if (state === 'crash') {
      crashT -= dt;
      if (crashT <= 0) {
        if (hearts <= 0) { gameOver(); return; }
        state = 'playing';
        speedKmh = 24;
      }
    }
    draw(dt);
    rafId = requestAnimationFrame(loop);
  }

  function readyScreen() {
    var needPerm = needsPerm() && !tiltOn && !tiltAsked;
    showOverlay({
      title: 'وحش الطريق',
      text: 'مايل التليفون يمين وشمال عشان تلف. جنّب العربيات، ودوس في أي حتة عشان تخبط اللي جنبك.',
      btn: 'ابدأ',
      act: 'start',
      perm: needPerm,
      permNote: needPerm ? 'اللعبة بتقرا حركة التليفون عشان تتوجّه بالميل. لو مش عايز، الأسهم تحت بتشتغل عادي.' : ''
    });
  }

  /* ---------- الأحداث ---------- */
  bindHold(btnLeft, -1);
  bindHold(btnRight, 1);
  btnPunch.addEventListener('pointerdown', function (e) { e.preventDefault(); punch(); });
  btnPunch.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  btnCal.addEventListener('click', function (e) { e.preventDefault(); calibrate(false); });
  permBtn.addEventListener('click', function (e) { e.preventDefault(); askTilt(); });
  btnPerm.addEventListener('click', function (e) { e.preventDefault(); askTilt(); });

  ovBtn.addEventListener('click', function () {
    armTilt();                       // ضغطة المستخدم نفسها: هنا بس iOS بيقبل الطلب
    if (ovBtn.dataset.act === 'resume') resume(); else startRun();
  });

  stage.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    armTilt();
    if (state === 'ready' || state === 'over') { startRun(); return; }
    if (state === 'playing') punch();
  });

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

  /* إيماءات التطبيق (سحب يمين/شمال) بتقف وقت اللعب: الأسهم هي التحكم */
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
    start: startRun, pause: pause, resume: resume, punch: punch, calibrate: calibrate,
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
    stats: function () {
      return {
        state: state, distance: Math.round(distance), speed: Math.round(speedKmh),
        hearts: hearts, score: score, objects: objects.length, fps: fps,
        tilt: tiltOn, tiltSeen: tiltSeen, perm: permSaved, lean: lean, grade: grade, dpr: dpr, w: W, h: H,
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
  if (!needsPerm()) enableTilt(true);
  else if (permSaved === 'granted') toast('الميل رجع؟ دوس «اسمح بالميل» مرة', 2200);
  setInterval(gesturesOff, 400);
})();
