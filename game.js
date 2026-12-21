/* لعبة الديناصور — دفتر
   ديناصور بيجري، بتقفز فوق الصبار بالسحب على الشاشة أو مسطرة المسافة.
   بتشتغل أوفلاين لأن الـ service worker بيخزن الملفات. */
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var stage = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var scoreEl = document.getElementById('score');
  var bestEl = document.getElementById('best');
  var overlay = document.getElementById('overlay');
  var ovTitle = document.getElementById('ovTitle');
  var ovText = document.getElementById('ovText');
  var ovScore = document.getElementById('ovScore');
  var ovSub = document.getElementById('ovSub');

  var BEST_KEY = 'daftar.dino.best.v1';
  var W = 0, H = 0, dpr = 1;

  var GROUND = 0;          // y of the ground line
  var dino = { x: 0, y: 0, w: 46, h: 35, vy: 0, onGround: true, step: 0 };
  var GRAVITY = 2100;
  var JUMP_V = 620;
  var BASE_SPEED = 230;
  var speed = BASE_SPEED;
  var obstacles = [];
  var clouds = [];
  var distance = 0;
  var score = 0;
  var best = 0;
  var state = 'ready';     // ready | running | over
  var lastTs = 0;
  var spawnIn = 0;
  var rafId = null;
  var hintUntil = 0;

  try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { best = 0; }
  bestEl.textContent = best;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function resize() {
    var r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    W = Math.max(200, Math.round(r.width));
    H = Math.max(160, Math.round(r.height));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    GROUND = Math.round(H - Math.max(38, H * 0.17));
    dino.x = Math.round(Math.max(18, W * 0.09));
    if (state !== 'running') { dino.y = 0; dino.vy = 0; dino.onGround = true; }
    if (!clouds.length) seedClouds();
    draw();
  }

  function seedClouds() {
    clouds = [];
    for (var i = 0; i < 4; i++) {
      clouds.push({ x: rand(0, W), y: rand(H * 0.12, GROUND - 110), s: rand(0.5, 1), v: rand(9, 20) });
    }
  }

  function reset() {
    obstacles = [];
    distance = 0;
    score = 0;
    speed = BASE_SPEED;
    spawnIn = 0.75;
    dino.y = 0; dino.vy = 0; dino.onGround = true; dino.step = 0;
    scoreEl.textContent = '0';
    hintUntil = 0;
    seedClouds();
  }

  function start() {
    reset();
    state = 'running';
    overlay.classList.add('hide');
    lastTs = 0;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function gameOver() {
    state = 'over';
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    var isBest = score > best;
    if (isBest) {
      best = score;
      bestEl.textContent = best;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {}
    }
    ovTitle.textContent = 'خلصت الجولة';
    ovText.textContent = 'دوس في أي مكان عشان تلعب تاني.';
    ovScore.style.display = 'block';
    ovScore.textContent = score;
    ovSub.style.display = 'block';
    ovSub.textContent = isBest ? 'أعلى نقاط جديدة!' : 'أعلى نقاط: ' + best;
    overlay.classList.remove('hide');
  }

  function jump() {
    if (state === 'ready' || state === 'over') { start(); return; }
    if (state === 'running' && dino.onGround) {
      dino.vy = -JUMP_V;
      dino.onGround = false;
    }
  }

  function spawn() {
    var tall = Math.random() < 0.32;
    var h = tall ? rand(46, 62) : rand(30, 42);
    var w = tall ? rand(20, 26) : rand(15, 21);
    var arms = Math.random() < 0.6;
    obstacles.push({ x: W + 20, w: w, h: h, arms: arms, seed: Math.random() });
  }

  function step(dt) {
    distance += speed * dt;
    var next = Math.floor(distance / 26);
    if (next !== score) {
      score = next;
      scoreEl.textContent = score;
      speed = BASE_SPEED + Math.min(300, score * 1.6);
    }

    if (!dino.onGround) {
      dino.vy += GRAVITY * dt;
      dino.y += dino.vy * dt;
      if (dino.y >= 0) { dino.y = 0; dino.vy = 0; dino.onGround = true; }
    } else {
      dino.step += dt * (speed / 60);
    }

    spawnIn -= dt;
    if (spawnIn <= 0) {
      spawn();
      var gapPx = Math.max(120, speed * rand(0.62, 1.05));
      spawnIn = gapPx / speed;
    }

    for (var i = obstacles.length - 1; i >= 0; i--) {
      var o = obstacles[i];
      o.x -= speed * dt;
      if (o.x + o.w < -30) obstacles.splice(i, 1);
    }

    for (var c = 0; c < clouds.length; c++) {
      clouds[c].x -= clouds[c].v * dt;
      if (clouds[c].x < -60) { clouds[c].x = W + rand(20, 140); clouds[c].y = rand(H * 0.12, GROUND - 110); }
    }

    // collision
    var pad = 4;
    var dx = dino.x + pad, dy = GROUND - dino.h + dino.y + pad;
    var dw = dino.w - pad * 2, dh = dino.h - pad * 1.6;
    for (var k = 0; k < obstacles.length; k++) {
      var ob = obstacles[k];
      var ox = ob.x + 2, oy = GROUND - ob.h, ow = ob.w - 4, oh = ob.h;
      if (dx < ox + ow && dx + dw > ox && dy < oy + oh && dy + dh > oy) { gameOver(); return; }
    }
  }

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (state === 'running') step(dt);
    draw();
    if (state === 'running') rafId = requestAnimationFrame(loop);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fill();
  }

  var DINO_BODY = [[0,20],[16,32],[26,36],[62,36],[66,18],[70,0],[92,0],[99,8],[99,16],[88,16],[88,24],[80,26],[76,40],[74,64],[30,64],[18,48],[8,34]];
  var DINO_ARM = [[74,44],[84,48],[84,51],[74,50]];
  var DINO_LEGS = [[62,74],[38,50]];

  function drawDino() {
    var x0 = dino.x;
    var top = GROUND - dino.y - dino.h;
    var sx = dino.w / 99, sy = dino.h / 76;
    var air = !dino.onGround;
    var frame = Math.floor(dino.step) % 2;
    var i, p;

    ctx.save();
    ctx.globalAlpha = air ? 0.08 : 0.18;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x0 + dino.w * 0.5, GROUND + 4, dino.w * 0.42, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#39d3a3';
    ctx.beginPath();
    for (i = 0; i < DINO_BODY.length; i++) {
      p = DINO_BODY[i];
      if (i === 0) ctx.moveTo(x0 + p[0] * sx, top + p[1] * sy);
      else ctx.lineTo(x0 + p[0] * sx, top + p[1] * sy);
    }
    ctx.closePath();
    for (i = 0; i < DINO_ARM.length; i++) {
      p = DINO_ARM[i];
      if (i === 0) ctx.moveTo(x0 + p[0] * sx, top + p[1] * sy);
      else ctx.lineTo(x0 + p[0] * sx, top + p[1] * sy);
    }
    ctx.closePath();
    ctx.fill();

    for (i = 0; i < 2; i++) {
      var leg = DINO_LEGS[i];
      var lift = air ? 5 : (frame === i ? 3 : 0);
      ctx.fillRect(x0 + leg[0] * sx, top + 64 * sy, (leg[1] - leg[0]) * sx, (76 - lift - 64) * sy);
    }

    ctx.fillStyle = '#0a1016';
    ctx.fillRect(x0 + 80 * sx, top + 5 * sy, 7 * sx, 7 * sy);
  }

  function drawCactus(o) {
    var yb = GROUND, w = o.w, h = o.h, x = o.x;
    ctx.fillStyle = '#4f8f72';
    var tw = Math.max(7, Math.round(w * 0.5));
    var tx = x + (w - tw) / 2;
    var aw = Math.max(5, Math.round(tw * 0.68));
    roundRect(tx, yb - h, tw, h, tw * 0.28);

    var ay1 = yb - h * 0.70;
    roundRect(tx - aw - 1, ay1, aw, h * 0.26, aw * 0.35);
    ctx.fillRect(tx - aw - 1, ay1 + h * 0.26 - aw * 0.9, aw + tw + 2, aw * 0.9);

    if (o.arms) {
      var ay2 = yb - h * 0.46;
      roundRect(tx + tw + 1, ay2, aw, h * 0.22, aw * 0.35);
      ctx.fillRect(tx - 1, ay2 + h * 0.22 - aw * 0.9, tw + aw + 2, aw * 0.9);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // clouds
    ctx.fillStyle = 'rgba(147,168,186,.20)';
    for (var c = 0; c < clouds.length; c++) {
      var cl = clouds[c];
      roundRect(cl.x, cl.y, 26 * cl.s + 14, 8 * cl.s + 4, 5);
    }

    // ground
    ctx.strokeStyle = 'rgba(147,168,186,.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, GROUND + 1);
    ctx.lineTo(W, GROUND + 1);
    ctx.stroke();

    // moving pebbles
    ctx.fillStyle = 'rgba(147,168,186,.28)';
    var off = distance % 46;
    for (var p = -1; p < W / 46 + 2; p++) {
      var px = p * 46 - off;
      ctx.fillRect(px, GROUND + 7, 7, 2);
      ctx.fillRect(px + 22, GROUND + 13, 4, 2);
    }

    for (var i = 0; i < obstacles.length; i++) drawCactus(obstacles[i]);

    drawDino();
  }

  function onPointer(e) {
    if (e && e.cancelable) e.preventDefault();
    jump();
  }

  stage.addEventListener('pointerdown', onPointer, { passive: false });
  stage.addEventListener('touchstart', function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });

  document.addEventListener('keydown', function (e) {
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.code === 'Space') {
      e.preventDefault();
      jump();
    }
  });

  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });

  resize();
  draw();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
