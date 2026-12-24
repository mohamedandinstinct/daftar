/* IA — صوت خفيف للواجهة.
   النغمات بتتولّد جوه المتصفح (WAV صغير في الذاكرة)، فمفيش ملفات صوت في التطبيق ومفيش تحميل.
   الصوت بيحترم زرار الصامت في الآيفون لأنه بيتشغّل بـ<audio> مش Web Audio.
   الآيفون مش بيسمح بأي صوت قبل أول لمسة، فصوت الصفحة بيستنى أول ضغطة (من غير أي خطأ في الكونسول). */
(function(root){
  if (root.iaSound) return;

  var KEY = 'ia.sound.v1';
  var RATE = 22050;
  var VOL = 0.45;
  var QUIET_MS = 250;          // مفيش صوتين ورا بعض في نفس اللحظة

  var on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch(e){}

  var unlocked = false;        // اتلمس مرة واحدة على الأقل في الصفحة دي
  var pending = null;          // نغمة الصفحة اللي مستنية أول ضغطة
  var urls = {};
  var lastAt = 0;

  // كل نغمة: شوية نغمات جزئية، كل واحدة بتردد ووقت بداية ومدة وشدة
  var SPECS = {
    open:    [{f: 523.25, t: 0,    d: 0.34, g: 0.50}, {f: 783.99, t: 0.07, d: 0.44, g: 0.40}],
    btc:     [{f: 1046.50, t: 0,   d: 0.20, g: 0.34}, {f: 1567.98, t: 0.05, d: 0.30, g: 0.22},
              {f: 523.25, t: 0,    d: 0.24, g: 0.20}],
    nav:     [{f: 659.25, t: 0,    d: 0.11, g: 0.28}],
    confirm: [{f: 783.99, t: 0,    d: 0.15, g: 0.32}, {f: 1046.50, t: 0.06, d: 0.24, g: 0.28}],
    error:   [{f: 311.13, t: 0,    d: 0.18, g: 0.28}, {f: 233.08, t: 0.10, d: 0.28, g: 0.24}]
  };

  function isIOS(){
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  /* ---------- توليد النغمة ---------- */
  function render(spec){
    var dur = 0;
    for (var k = 0; k < spec.length; k++) dur = Math.max(dur, spec[k].t + spec[k].d);
    var n = Math.ceil(dur * RATE);
    var buf = new Float32Array(n);
    for (var s = 0; s < spec.length; s++) {
      var p = spec[s];
      var start = Math.floor(p.t * RATE);
      var len = Math.floor(p.d * RATE);
      var fadeIn = Math.max(1, Math.floor(0.006 * RATE));
      for (var i = 0; i < len && start + i < n; i++) {
        var t = i / RATE;
        var env = Math.pow(1 - i / len, 2.4);                 // هبوط ناعم زي الجرس
        var rise = Math.min(1, i / fadeIn);                   // مفيش كليك في الأول
        var w = Math.sin(2 * Math.PI * p.f * t) + 0.22 * Math.sin(4 * Math.PI * p.f * t);
        buf[start + i] += w * env * rise * p.g;
      }
    }
    return buf;
  }

  function wav(samples){
    var n = samples.length;
    var ab = new ArrayBuffer(44 + n * 2);
    var v = new DataView(ab);
    function str(o, s){ for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var x = samples[i];
      if (x > 1) x = 1; else if (x < -1) x = -1;
      v.setInt16(44 + i * 2, x * 32767, true);
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  function url(name){
    if (urls[name]) return urls[name];
    var spec = SPECS[name] || SPECS.nav;
    try { urls[name] = URL.createObjectURL(wav(render(spec))); } catch(e){ urls[name] = ''; }
    return urls[name];
  }

  /* ---------- التشغيل ---------- */
  function play(name){
    if (!on) return false;
    if (!SPECS[name]) name = 'nav';
    var now = Date.now();
    if (now - lastAt < QUIET_MS) return false;      // صوت واحد في اللحظة
    // على الآيفون مفيش صوت قبل أول لمسة: بنستنى من غير ما نحاول أصلًا (فمفيش أخطاء في الكونسول)
    if (isIOS() && !unlocked) { return false; }
    var src = url(name);
    if (!src) return false;
    lastAt = now;
    try {
      var a = new Audio(src);
      a.volume = VOL;
      a.preload = 'auto';
      var p = a.play();
      if (p && p.catch) p.catch(function(){});
      return true;
    } catch(e) { return false; }
  }

  /* ---------- أول لمسة في الصفحة ---------- */
  function unlock(){
    unlocked = true;
    detach();
    if (pending) { var name = pending; pending = null; play(name); }
  }
  function detach(){
    try {
      root.removeEventListener('pointerdown', unlock, true);
      root.removeEventListener('touchstart', unlock, true);
      root.removeEventListener('keydown', unlock, true);
      document.removeEventListener('click', firstClick, true);
    } catch(e){}
  }
  function firstClick(e){
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    var leaving = false;
    if (a) {
      var href = a.getAttribute('href') || '';
      leaving = !href || href.charAt(0) === '#' ? false
        : /(^|\/)[\w-]+\.html?($|[?#])|^\.\/$/.test(href);
    }
    if (leaving) { pending = null; detach(); return; }   // الصفحة بتغيّر، مش هنشغّل نغمة هنا
    unlock();
  }

  function arm(){
    if (unlocked) return;
    var opts = true;
    try {
      root.addEventListener('pointerdown', unlock, opts);
      root.addEventListener('touchstart', unlock, opts);
      root.addEventListener('keydown', unlock, opts);
      document.addEventListener('click', firstClick, opts);
    } catch(e){}
  }

  /* ---------- نغمة الصفحة ---------- */
  function pageName(){
    var p = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    return p || 'index.html';
  }
  function pageChime(){
    var p = pageName();
    if (p.indexOf('btc') === 0) return 'btc';
    if (p.indexOf('game') === 0) return null;      // اللعبة ليها صوتها لوحدها
    return 'open';
  }
  function arrive(){
    var name = pageChime();
    if (!name || !on) return;
    if (isIOS() && !unlocked) { pending = name; arm(); return; }
    play(name);
  }

  /* ---------- كتم ---------- */
  function isOn(){ return on; }
  function set(v){
    on = !!v;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch(e){}
    if (!on) { pending = null; stopLoops(); }
    return on;
  }
  function toggle(){ return set(!on); }

  /* ---------- صوت مستمر: احتكاك البايك في الحاجز ----------
     نويز مفلتر في لوب نص ثانية، بيتولّد في المتصفح زي النغمات. مفيش ملفات صوت.
     البلاي باك ريت بيغيّر حِدّة الصوت مع السرعة، ومستوى الصوت بيتحرّك لوحده. */
  var LOOP_SEC = 0.6;
  var loopUrls = {}, active = {};

  function noiseLoop(){
    var n = Math.floor(LOOP_SEC * RATE);
    var buf = new Float32Array(n);
    var seed = 1234567, lp = 0;
    for (var i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      var white = (seed / 0x3fffffff) - 1;
      lp += (white - lp) * 0.16;                       // ميفلتر: خشن مش صفير
      buf[i] = lp;
    }
    var fade = Math.floor(0.02 * RATE);                // طرفين هادين = مفيش كليك في اللوب
    for (var j = 0; j < fade; j++) {
      var k = j / fade;
      buf[j] *= k;
      buf[n - 1 - j] *= k;
    }
    var peak = 0;
    for (var q = 0; q < n; q++) if (Math.abs(buf[q]) > peak) peak = Math.abs(buf[q]);
    if (peak > 0) for (var z = 0; z < n; z++) buf[z] = buf[z] / peak * 0.8;
    return buf;
  }

  function loopUrl(name){
    if (loopUrls[name]) return loopUrls[name];
    try { loopUrls[name] = URL.createObjectURL(wav(noiseLoop())); } catch(e){ loopUrls[name] = ''; }
    return loopUrls[name];
  }

  function handle(name, a){
    return {
      set: function(vol, rate){
        try {
          a.volume = Math.max(0, Math.min(1, vol));
          if (rate) a.playbackRate = Math.max(0.5, Math.min(2, rate));
        } catch(e){}
      },
      stop: function(){
        try { a.pause(); a.currentTime = 0; } catch(e){}
        if (active[name] === a) delete active[name];
      }
    };
  }

  function loop(name){
    name = name || 'scrape';
    if (!on) return null;
    if (isIOS() && !unlocked) return null;
    var a = active[name];
    if (a && !a.paused) return handle(name, a);
    var src = loopUrl(name);
    if (!src) return null;
    try {
      a = new Audio(src);
      a.loop = true; a.preload = 'auto'; a.volume = 0;
      active[name] = a;
      var p = a.play();
      if (p && p.catch) p.catch(function(){});
      return handle(name, a);
    } catch(e) { return null; }
  }

  function stopLoops(){
    for (var k in active) { try { active[k].pause(); active[k].currentTime = 0; } catch(e){} }
    active = {};
  }

  root.iaSound = {
    play: play, loop: loop, stopLoops: stopLoops, toggle: toggle, set: set, isOn: isOn,
    unlock: unlock, arrive: arrive, page: pageName,
    sounds: Object.keys(SPECS)
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arrive, { once: true });
  } else {
    arrive();
  }
})(typeof window !== 'undefined' ? window : globalThis);
