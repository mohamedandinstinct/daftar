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
  var dino = { x: 0, y: 0, w: 34, h: 42, vy: 0, onGround: true, step: 0 };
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

  function drawDino() {
    var yb = GROUND - dino.y;          // bottom of the dino
    var s = dino.h / 42;
    var x = dino.x;
    var air = !dino.onGround;
    var legA = air ? 3 : (Math.floor(dino.step) % 2 === 0 ? 0 : 3);
    var legB = air ? 0 : (Math.floor(dino.step) % 2 === 0 ? 3 : 0);

    // shadow
    ctx.save();
    ctx.globalAlpha = air ? 0.10 : 0.20;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x + dino.w / 2, GROUND + 4, dino.w * 0.55, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#39d3a3';

    // tail
    ctx.fillRect(x - 7 * s, yb - 27 * s, 9 * s, 6 * s);
    ctx.fillRect(x - 3 * s, yb - 33 * s, 6 * s, 7 * s);
    // body
    ctx.fillRect(x, yb - 34 * s, 19 * s, 20 * s);
    // neck + head
    ctx.fillRect(x + 12 * s, yb - 44 * s, 17 * s, 14 * s);
    ctx.fillRect(x + 25 * s, yb - 38 * s, 7 * s, 8 * s);
    // jaw
    ctx.fillRect(x + 16 * s, yb - 32 * s, 12 * s, 4 * s);
    // arm
    ctx.fillRect(x + 13 * s, yb - 22 * s, 7 * s, 4 * s);
    // legs
    ctx.fillRect(x + 3 * s, yb - 14 * s + legA * s, 6 * s, (14 - legA) * s);
    ctx.fillRect(x + 12 * s, yb - 14 * s + legB * s, 6 * s, (14 - legB) * s);
    // eye
    ctx.fillStyle = '#0a1016';
    ctx.fillRect(x + 23 * s, yb - 41 * s, 3.5 * s, 3.5 * s);
  }

  function drawCactus(o) {
    var yb = GROUND;
    var w = o.w, h = o.h;
    ctx.fillStyle = '#4f8f72';
    var tw = Math.max(6, w * 0.42);
    roundRect(o.x + (w - tw) / 2, yb - h, tw, h, tw * 0.32);
    if (o.arms) {
      var aw = Math.max(4, tw * 0.62);
      var ay = yb - h * 0.62;
      roundRect(o.x + (w - tw) / 2 - aw - 1, ay, aw, h * 0.34, aw * 0.4);
      roundRect(o.x + (w + tw) / 2 + 1, yb - h * 0.52, aw, h * 0.28, aw * 0.4);
      ctx.fillRect(o.x + (w - tw) / 2 - aw - 1, ay, aw + tw + 2, aw * 0.8);
      ctx.fillRect(o.x + (w - tw) / 2, yb - h * 0.52, tw + aw + 2, aw * 0.8);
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
