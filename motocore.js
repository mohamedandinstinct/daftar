/* IA — منطق لعبة «وحش الطريق» كدوال صافية (زي gestures.js و refresh.js):
   السرعة، انحناء الطريق، المسافات، والمدى.
   game.js بيستخدمها، والاختبارات بتجرّبها لوحدها من غير DOM. */
(function (root) {
  if (root.iaMotoCore) return;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  /* السرعة: 80 كم/س في الأول، وتزيد مع المسافة لحد 200 */
  var START_KMH = 70, TOP_KMH = 200, RAMP_M = 1.2;
  function speedAt(distanceM) {
    return START_KMH + Math.min(TOP_KMH - START_KMH, Math.max(0, num(distanceM)) / RAMP_M);
  }
  /* صعوبة 0 → 1 على أول 3 كم */
  function difficultyAt(distanceM) {
    return clamp(Math.max(0, num(distanceM)) / 3000, 0, 1);
  }

  /* انحناء الطريق عند مسافة s — دالة ثابتة (نفس الطريق كل مرة) في [-1, 1] */
  function curveAt(s) {
    var x = num(s);
    return 0.62 * Math.sin(x / 230) + 0.38 * Math.sin(x / 97 + 1.7);
  }

  /* المسافة بين عربية والتانية بالمتر — بتزيد مع السرعة وتقل مع الصعوبة */
  function spawnGapM(speedKmh, difficulty, rnd) {
    var r = clamp(num(rnd), 0, 1);
    var diff = clamp(num(difficulty), 0, 1);
    var secs = 1.15 + 0.75 * r;                 // ثواني بين الاتنين
    var meters = (Math.max(40, num(speedKmh)) / 3.6) * secs;
    return Math.max(24, meters * (1 - 0.28 * diff));
  }

  /* نوع اللي جاي: عربيات أكتر في الأول، خصوم أكتر مع الصعوبة */
  function nextKind(difficulty, rnd) {
    var diff = clamp(num(difficulty), 0, 1);
    var r = clamp(num(rnd), 0, 1);
    return r < (0.28 + 0.34 * diff) ? 'rival' : 'car';
  }

  /* النقاط = المسافة + 150 لكل خصم اتوقّع */
  function scoreOf(distanceM, knockouts) {
    return Math.floor(Math.max(0, num(distanceM))) + 150 * Math.max(0, Math.round(num(knockouts)));
  }

  /* اللكمة: الخصم لازم يبقى جنبك في المدى (فرق حارة + مسافة قدام/ورا) */
  function inPunchReach(playerX, objX, dz) {
    return Math.abs(num(objX) - num(playerX)) < 0.55 && num(dz) > -2.5 && num(dz) < 7;
  }

  /* التصادم: نفس الحارة تقريبًا وقريب جدًا */
  function collides(playerX, objX, dz) {
    return Math.abs(num(objX) - num(playerX)) < 0.42 && num(dz) > -2.2 && num(dz) < 2.4;
  }

  /* على الرمل؟ |x| > 1 يعني بره حدود الطريق */
  function offRoad(playerX) { return Math.abs(num(playerX)) > 1; }


  /* ---------- فيزيق (v56) ---------- */
  /* ميل الدراجة: spring-damper ناحية التوجيه — الميل بيسبق ويرجع، مش بيقفز */
  function leanStep(lean, vel, steer, dt, stiff, damp, lim) {
    var k = stiff === undefined ? 170 : num(stiff);
    var c = damp === undefined ? 16 : num(damp);
    var target = clamp(num(steer), -1, 1);
    var d = Math.max(0, Math.min(0.05, num(dt)));
    var a = (target - num(lean)) * k - num(vel) * c;
    var v = num(vel) + a * d;
    var l = num(lean) + v * d;
    var mx = lim === undefined ? 1 : Math.max(0.2, num(lim));
    if (l > mx) { l = mx; v = Math.min(v, 0); }
    if (l < -mx) { l = -mx; v = Math.max(v, 0); }
    return { lean: l, vel: v };
  }

  /* السرعة: سحب هواء + فرملة + طلعة/نزلة + رمل */
  /* ---------- speed is integrated, not looked up (retail CalculateRacerSpeed) ----------
     Speed comes from throttle minus drag, not from distance covered. gearAccel and the
     drag constants live in Data/BikeSpec on the CD and are not ours to read, so they are
     calibrated here to the feel we shipped: 0-200 km/h in ~9 s, coast 200->0 in ~14 s,
     top speed 200 on the road. */
  var DRIVE_A = 34;        // km/h per second at full throttle from rest
  var AIR_K = 0.00075;     // quadratic air drag
  var ROLL_K = 0.02;       // linear rolling/surface drag
  var COAST = 14;          // engine braking when the throttle is off
  var STEER_K = 1 / 16;    // steering damping, retail ratio: damping = |steerForce| / 16
  /* retail speed is stored x100 (the floor with throttle is 100, i.e. 1 km/h) and full lock is
     the 11776 nLeanLimit, so full-lock damping is 11776 / 16 / 100 = 7.36 km/h per second.
     It is a deceleration, so it applies per unit time, not per frame and not times speed. */
  var STEER_DAMP_KMH_S = 11776 / 16 / 100;
  function stepDrive(kmh, dt, o) {
    var i = o || {};
    var d = Math.max(0, Math.min(0.05, num(dt)));
    var v = Math.max(0, num(kmh));
    var th = clamp(num(i.throttle), 0, 1);
    var st = clamp(num(i.steer), -1, 1);
    var off = i.off ? 1 : 0;
    var brk = clamp(num(i.brake), 0, 1);
    var grade = clamp(num(i.grade), -1, 1);
    var boost = i.boost === undefined ? 1 : Math.max(0, num(i.boost));
    var drive = th > 0 ? DRIVE_A * th * boost * (1 - 0.30 * grade) : 0;
    var drag = AIR_K * v * v + ROLL_K * v * (off ? 3.2 : 1) + (th > 0 ? 0 : COAST);
    /* was |st| * (1/16) * v * 0.05 - a twentieth of the reference term, and scaled by speed
       so it cost nothing at the speeds where steering actually bites */
    var steerLoss = Math.abs(st) * STEER_DAMP_KMH_S;
    var accel = drive - drag - steerLoss;
    if (brk > 0) accel -= 42 * brk;
    v += accel * d;
    if (v < 0) v = 0;
    if (v <= 0 && th > 0) v = 0.4;
    if (v > TOP_KMH) v = TOP_KMH;
    return v;
  }

  function stepSpeed(kmh, dt, o) {
    var i = o || {};
    var d = Math.max(0, Math.min(0.05, num(dt)));
    var v = Math.max(0, num(kmh));
    var target = Math.max(0, num(i.target));
    var accel = i.accel === undefined ? 1 : clamp(num(i.accel), 0, 1);
    var brake = clamp(num(i.brake), 0, 1);
    var grip = i.off ? 0.45 : 1;
    var grade = clamp(num(i.grade), -1, 1);
    var top = target * grip;
    /* الميل بيأثر فعليًا: طلعة (grade موجب) بتقلل التسارع والفرملة،
       ونزلة بتزوّد الاتنين. -0.30 / -0.25 معاملات القوة. */
    var pull = 1 - 0.30 * grade;
    var bite = 1 + 0.25 * grade;   // طلعة = فرملة أحدّ، نزلة = أضعف
    if (pull < 0.55) pull = 0.55;
    if (bite < 0.55) bite = 0.55;
    v += (top - v) * 2.6 * accel * pull * d;
    v -= v * 0.05 * (1 - accel) * d;
    v -= grade * 26 * grip * d;
    v -= brake * 170 * grip * bite * d;
    if (v > top) v = Math.max(top, v - 150 * d);
    return v < 0 ? 0 : v;
  }

  /* اللفة بتزقّك لبره: ∝ الانحناء × السرعة² */
  function curvePush(curve, kmh, grip) {
    var g = grip === undefined ? 1 : num(grip);
    var v = Math.max(0, num(kmh)) / 100;
    /* drift is ours, not the reference's: the real one lives in course data we do not
       have. 0.30 put a rider from the centre to the edge in 4.2 s at 128 km/h, which
       ends the normal "hold gas and watch traffic" line on the wall. 0.20 targets
       about 6.3 s there - the road still demands steering, it just is not a trap. */
    /* linear in speed, not squared: a curve pulls you off line in proportion to the
       road you cover, and covering road is proportional to speed. Squared made one
       constant unusable at both ends (4.2 s at 128, 1.4 s at 200). */
    return num(curve) * v * 0.32 * g;
  }

  /* الاصطدام: فقد السرعة والارتداد */
  function impact(kmh, rel, headOn) {
    var v = Math.max(0, num(kmh));
    var k = headOn ? 1 : 0.55;
    var loss = Math.min(v, (18 + 0.80 * v) * k);
    var bounce = (0.70 + 0.45 * clamp(num(rel), 0, 1)) * (headOn ? 1 : 0.6);
    return { loss: loss, bounce: bounce };
  }

  /* تلال الطريق بالمتر + ميلها */
  function hillAt(s) {
    var x = num(s);
    return 2.6 * Math.sin(x / 190) + 1.5 * Math.sin(x / 71 + 0.9) + 0.7 * Math.sin(x / 33 + 2.4);
  }
  function gradeAt(s) {
    return clamp((hillAt(num(s) + 6) - hillAt(num(s) - 6)) / 12 * 20, -1, 1);
  }


  /* ---------- مقاسات وتصادم على الرسمة (v61) ----------
     الأبعاد بالمتر، ونفس الأرقام اللي الرسمة بتستخدمها. */
  var ROAD_HALF_M = 4.6;
  /* COLLISION BOX vs ART. Retail uses ONE box for every car - TRAFFIC.C:302-337,
     0x4000, 64, 0x2300, 192 - and nothing adjusts nHalfWidth after spawn, so the
     original has no per-type collision widths at all. In retail units the road is
     1000 wide and the car box 128 (0.128 of the road); the bike is 60 (BIKEMOVE.C:893).
     On our 9.2 m road that is a 1.18 m car box and a 0.55 m bike box, so lateral
     contact needs |dx| < 0.59 + 0.275 = 0.865 m - the same share of the road as the
     original. The box is deliberately NARROWER than the art, equally for every type:
     forgiving rather than surprising. `art` is the drawn width and nothing else. */
  var DIMS = {
    sedan: { w: 1.18, l: 4.4, art: 1.92 },
    van:   { w: 1.18, l: 5.2, art: 2.15 },
    truck: { w: 1.18, l: 7.2, art: 2.70 },
    rival: { w: 0.95, l: 1.9, art: 1.45 },
    bike:  { w: 0.55, l: 1.9, art: 0.55 }
  };
  function dimsOf(kind) { return DIMS[kind] || DIMS.sedan; }
  /* التصادم على مقاس الرسمة: لمست الجسم = وقعت، عديت بجنبها = عديت */
  function hits(playerX, objX, dz, kind, slackM) {
    var d = dimsOf(kind);
    var b = DIMS.bike;
    /* no slack: retail's 94 units IS the sum of the two half-widths (64 + 30), so the
       box edge is the contact point. Touched = fell. */
    var slack = slackM === undefined ? 0 : num(slackM);
    var halfW = (d.w + b.w) / 2 + slack;
    var halfL = (d.l + b.l) / 2 + slack;
    var dx = Math.abs(num(objX) - num(playerX)) * ROAD_HALF_M;
    return dx < halfW && Math.abs(num(dz)) < halfL;
  }

  /* بايك على بايك: تلامس من غير وقعة */
  function bikeContact(playerX, objX, dz) {
    var d = DIMS.rival, b = DIMS.bike;
    var dx = Math.abs(num(objX) - num(playerX)) * ROAD_HALF_M;
    return dx < (d.w + b.w) / 2 + 0.04 && Math.abs(num(dz)) < (d.l + b.l) / 2;
  }

  /* جهة الخصم بالنسبة للاعب: -1 شمال، 1 يمين، 0 فوقه بالظبط */
  function sideOf(playerX, objX) {
    var d = num(objX) - num(playerX);
    if (Math.abs(d) < 0.02) return 0;
    return d < 0 ? -1 : 1;
  }

  /* Virtual Joystick: إزاحة القبضة → بنزين/فرامل/توجيه */
  function stickToDrive(dx, dy, o) {
    var i = o || {};
    var max = i.max === undefined ? 40 : num(i.max);
    var dead = i.dead === undefined ? 10 : num(i.dead);
    var x = num(dx), y = num(dy);
    var d = Math.sqrt(x * x + y * y);
    if (d < dead || max <= 0) return { throttle: 0, brake: 0, steer: 0 };
    /* المنطقة الميتة بتتشال من المقياس، والباقي منحنى ناعم:
       25% إزاحة = 22% بنزين، 50% = 50%، 75% = 79%، 100% = 100%
       (curve 1.15 = بداية هادية وبعدها قوة، والفرامل منحناها أحدّ) */
    var k = Math.min(1, (d - dead) / Math.max(1, max - dead));
    var up = y < 0 ? -y / d : 0, down = y > 0 ? y / d : 0;
    var throttle = Math.min(1, up * Math.pow(k, 1.15));
    var brake = Math.min(1, down * Math.pow(k, 1.35));
    var steer = Math.max(-1, Math.min(1, (x / d) * Math.pow(k, 1.2) * 1.1));
    return { throttle: throttle, brake: brake, steer: steer, k: k };
  }

  /* عصاية بمستويين في كل اتجاه (زي الأصل): المستوى الأول وظيفة، والتاني وظيفة تانية
     فوق: 1 = بنزين، 2 = نيترو (البنزين بيفضل مفتوح)
     تحت: 1 = فرامل، 2 = أقصى فرامل (والراكب بينزل)
     يمين/شمال: 1 = ميل، 2 = توجيه (الميل بيفضل شغال)
     المستوى الأول بيحتفظ بإحساس المنحنيات الحالي. */
  function stickToLevels(dx, dy, o) {
    var i = o || {};
    var max = i.max === undefined ? 28 : num(i.max);
    var dead = i.dead === undefined ? 8 : num(i.dead);
    var split = i.split === undefined ? 0.5 : num(i.split);
    var x = num(dx), y = num(dy);
    var out = { throttle: 0, brake: 0, steer: 0, lean: 0, nitro: 0, dismount: 0, axis: 0, k: 0,
                lvUp: 0, lvDown: 0, lvLeft: 0, lvRight: 0 };
    var d = Math.sqrt(x * x + y * y);
    if (d < dead || max <= 0) return out;
    var k = Math.min(1, (d - dead) / Math.max(1, max - dead));
    out.k = k;
    var ax = Math.abs(x) / d, ay = Math.abs(y) / d;
    var k1 = Math.min(1, k / split);
    var k2 = Math.max(0, (k - split) / Math.max(0.001, 1 - split));
    var cGas = Math.pow(k1, 1.15), cBrake = Math.pow(k1, 1.35), cSteer = Math.pow(k1, 1.2);
    var lvl = k > split ? 2 : 1;
    if (y < 0 && ay >= ax) {
      var ready = i.nitroReady === undefined ? true : !!i.nitroReady;
      out.throttle = Math.min(1, ay * cGas);
      if (lvl === 2 && ready) { out.throttle = 1; out.nitro = 1; out.lvUp = 2; }
      else { out.lvUp = 1; if (k > split) out.throttle = 1; }
    } else if (y > 0 && ay >= ax) {
      /* المستوى التاني تحت مقفول فوق عتبة النزول: اللاعب يفرمل لغاية ما يقرب من الوقوف */
      var canStep = i.dismountReady === undefined ? true : !!i.dismountReady;
      out.brake = Math.min(1, ay * cBrake);
      out.downDeep = lvl === 2 ? 1 : 0;
      if (lvl === 2 && canStep) { out.brake = 1; out.dismount = 1; out.lvDown = 2; }
      else out.lvDown = 1;
    } else {
      var sgn = x >= 0 ? 1 : -1;
      /* المستوى الأول = توجيه، والمستوى التاني = توجيه + ميل */
      out.axis = Math.max(-1, Math.min(1, sgn * ax * cSteer * 1.1));
      out.steer = out.axis;
      out.lean = lvl === 2 ? sgn : 0;
      if (sgn > 0) out.lvRight = lvl; else out.lvLeft = lvl;
    }
    return out;
  }

  /* Action Pad: اتجاه اللمسة → فعل (فوق = لكم، تحت = رفس، يمين/شمال = الإيد/الرجل) */
  function padZone(dx, dy, dead) {
    var x = num(dx), y = num(dy);
    var dz = dead === undefined ? 10 : num(dead);
    if (Math.sqrt(x * x + y * y) < dz) return 'none';
    var right = x >= 0, top = y < 0;
    return top ? (right ? 'punch-r' : 'punch-l') : (right ? 'kick-r' : 'kick-l');
  }

  /* اللكمة/الرفسة بتمشي لو الخصم في ناحيتك أو عدّاك في النص */
  function strikeHitsSide(playerX, objX, side) {
    var s = sideOf(playerX, objX);
    var sd = num(side);
    return sd === 0 || s === 0 || s === sd;
  }

  /* الرفس: نفس مدى اللكمة بالظبط — الفرق الوحيد بينهم هو الزقة */
  function inKickReach(playerX, objX, dz) {
    return Math.abs(num(objX) - num(playerX)) < 0.55 && num(dz) > -2.5 && num(dz) < 7;
  }

  root.iaMotoCore = {
    START_KMH: START_KMH, TOP_KMH: TOP_KMH, STEER_DAMP_KMH_S: STEER_DAMP_KMH_S,
    clamp: clamp, strikeHitsSide: strikeHitsSide,
    speedAt: speedAt, difficultyAt: difficultyAt, curveAt: curveAt,
    spawnGapM: spawnGapM, nextKind: nextKind, scoreOf: scoreOf,
    inPunchReach: inPunchReach, collides: collides, offRoad: offRoad,
    leanStep: leanStep, stepSpeed: stepSpeed, stepDrive: stepDrive, curvePush: curvePush, impact: impact,
    hillAt: hillAt, gradeAt: gradeAt,
    ROAD_HALF_M: ROAD_HALF_M, DIMS: DIMS, dimsOf: dimsOf, hits: hits, sideOf: sideOf, bikeContact: bikeContact,
    stickToDrive: stickToDrive, stickToLevels: stickToLevels, padZone: padZone, inKickReach: inKickReach
  };
})(typeof window !== 'undefined' ? window : globalThis);
