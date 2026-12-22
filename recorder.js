/* IA — سجّل الجلسة: بيسجّل اللي بيحصل جوه التطبيق على الجهاز بس.
   مفيش إرسال لأي حاجة: الملف بيتعمل بإيدك، وبيتشارك من قائمة المشاركة زي تصدير النسخة. */
(function(root){
  if (root.iaRec) return;

  var KEY = 'ia.session.v1';
  var MAX = 6000;          // أقصى عدد أحداث بنحتفظ بيها
  var PERSIST_MS = 900;    // مش بنكتب في localStorage مع كل حدث
  var hasDom = (typeof document !== 'undefined' && typeof location !== 'undefined');

  var S = null;            // {id, startedAt, endedAt, recording, ua, w, h, dpr, events}
  var lastWrite = 0;
  var lastInput = null;    // آخر حدث كتابة (عشان ندمج الكتابة المتتابعة)
  var lastToast = '', lastToastAt = 0;
  var observer = null;
  var lastHide = null;
  var navAt = 0;        // وقت آخر ضغطة على لينك جوه التطبيق
  var lastHideAt = 0;   // وقت آخر hide اتسجل (عشان التكرار)

  /* ---------- دوال صافية ---------- */

  function fmt(ms){
    var m = Math.floor(ms / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    var r = Math.floor(ms % 1000);
    return m + ':' + (s < 10 ? '0' : '') + s + '.' + (r < 10 ? '00' : (r < 100 ? '0' : '')) + r;
  }

  function line(ev){
    var t = fmt(ev.t || 0);
    var k = ev.k;
    if (k === 'tap') return t + ' · tap · ' + (ev.el || '?') + (ev.txt ? ' · "' + ev.txt + '"' : '');
    if (k === 'input') return t + ' · typed · ' + (ev.el || '?') + ' · ' + ev.len + ' chars' + (ev.val ? ' · "' + ev.val + '"' : '');
    if (k === 'change') return t + ' · changed · ' + (ev.el || '?') + ' · "' + (ev.val || '') + '"';
    if (k === 'toast') return t + ' · message · ' + (ev.msg || '');
    if (k === 'error') return t + ' · error · ' + (ev.msg || '') + (ev.src ? ' (' + ev.src + ':' + ev.line + ')' : '');
    if (k === 'page') return t + ' · page · ' + (ev.url || '');
    if (k === 'state') return t + ' · state · ' + (ev.name || '') + (ev.data ? ' · ' + JSON.stringify(ev.data) : '');
    if (k === 'start') return t + ' · recording started · ' + (ev.url || '');
    if (k === 'stop') return t + ' · recording stopped';
    if (k === 'hide') return t + ' · app went to background';
    return t + ' · ' + k + (ev.msg ? ' · ' + ev.msg : '');
  }

  function counts(events){
    var c = {};
    (events || []).forEach(function(e){ c[e.k] = (c[e.k] || 0) + 1; });
    return c;
  }

  function stamp(d){
    var x = d || new Date();
    function p2(n){ return n < 10 ? '0' + n : '' + n; }
    return x.getFullYear() + '-' + p2(x.getMonth() + 1) + '-' + p2(x.getDate()) + '-' + p2(x.getHours()) + p2(x.getMinutes());
  }

  /* ---------- الحالة المحفوظة (بتفضل بين الصفحات) ---------- */

  function read(){
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch(e){ return null; }
  }
  function write(s){
    try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch(e){ return false; }
  }
  function persist(force){
    if (!S) return;
    var t = Date.now();
    if (!force && t - lastWrite < PERSIST_MS) return;
    lastWrite = t;
    // صفحة قديمة بتقفل بعد ما الجديدة تفتح ممكن تكتب نسختها فوق نسخة الجديدة:
    // بناخد الأطول ونضيف اللي عندنا مش عنده، بدل ما نكتب فوق بعض.
    var stored = read();
    if (stored && stored.id === S.id && stored.events && stored.events.length > S.events.length) {
      var have = {};
      stored.events.forEach(function(e){ have[e.n + ':' + e.t + ':' + e.k] = 1; });
      S.events.forEach(function(e){
        if (!have[e.n + ':' + e.t + ':' + e.k]) stored.events.push(e);
      });
      stored.events.sort(function(a, b){ return (a.t || 0) - (b.t || 0); });
      S.events = stored.events;
    }
    write(S);
  }
  // خروج حقيقي من التطبيق بس: مش تنقّل بين صفحاته، ومش نفس الحدث مرتين
  function shouldLogHide(vis, now, nav, last){
    if (vis !== 'hidden') return false;
    if (now - (nav || 0) < 4000) return false;
    if (now - (last || 0) < 2000) return false;
    return true;
  }
  function isOn(){ return !!(S && S.recording); }
  function hasSession(){ return !!(S && S.events && S.events.length && !S.recording); }
  function count(){ return (S && S.events) ? S.events.length : 0; }

  function pageName(){
    var p = (location.pathname.split('/').pop() || 'index.html');
    return p === '' ? 'index.html' : p;
  }
  function pageMeta(){
    return {
      url: pageName() + (location.search || ''),
      title: (document.title || '').slice(0, 60),
      w: root.innerWidth || 0,
      h: root.innerHeight || 0,
      dpr: root.devicePixelRatio || 1
    };
  }

  /* ---------- تسجيل الأحداث ---------- */

  function add(kind, extra){
    if (!isOn()) return null;
    var ev = {n: (S.events.length + 1), t: Date.now() - S.startedAt, k: kind, p: pageName()};
    if (extra) {
      for (var key in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, key)) ev[key] = extra[key];
      }
    }
    S.events.push(ev);
    if (S.events.length > MAX) S.events.splice(0, S.events.length - MAX);
    persist(false);
    paintPill();
    return ev;
  }

  function sel(el){
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + el.id;
    var dk = el.getAttribute && el.getAttribute('data-k');
    if (dk) return '[' + dk + ']';
    var cls = (typeof el.className === 'string' && el.className) ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  }
  function txt(el, n){
    var t = (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
    return t.slice(0, n || 40);
  }
  function lab(el){
    if (!el || !el.getAttribute) return '';
    return (el.getAttribute('aria-label') || el.getAttribute('title') || '').slice(0, 40);
  }

  function onTap(e){
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest('button, a, input, select, textarea, [role="menuitem"], [role="button"], .tile, .tool, .shot, .more');
    if (!el) return;
    add('tap', {el: sel(el), txt: txt(el, 40), lab: lab(el)});
  }

  function onInput(e){
    var el = e.target;
    if (!el || !('value' in el)) return;
    var v = String(el.value == null ? '' : el.value);
    var now = Date.now();
    // الكتابة المتتابعة على نفس الحقل بتتدمج في حدث واحد (أخف وأقرأ)
    if (lastInput && lastInput.el === el && now - lastInput.at < 600 && isOn()) {
      lastInput.at = now;
      var ev = S.events[S.events.length - 1];
      if (ev && ev.k === 'input') { ev.len = v.length; ev.val = v.slice(0, 160); persist(false); paintPill(); return; }
    }
    lastInput = {el: el, at: now};
    add('input', {el: sel(el), len: v.length, val: v.slice(0, 160)});
  }

  function onChange(e){
    var el = e.target;
    if (!el || !('value' in el)) return;
    lastInput = null;
    add('change', {el: sel(el), val: String(el.value == null ? '' : el.value).slice(0, 80), checked: el.checked === true});
  }

  function onError(e){
    if (!e || !e.message) return;
    add('error', {
      msg: String(e.message).slice(0, 300),
      src: e.filename ? String(e.filename).split('/').pop() : '',
      line: e.lineno || 0
    });
  }
  function onRejection(e){
    var r = e && e.reason;
    var msg = (r && (r.message || r)) || '';
    add('error', {msg: ('Promise rejected: ' + String(msg)).slice(0, 300)});
  }

  function watchMessages(){
    if (!root.MutationObserver || !document.body) return;
    observer = new MutationObserver(function(muts){
      if (!isOn()) return;
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        var node = m.target;
        var host = node && node.nodeType === 1 ? node : (node && node.parentElement);
        var box = host && host.closest ? host.closest('[role="status"],[aria-live]') : null;
        if (!box) continue;
        // رسايل السجل نفسه مش جزء من تجربة المستخدم
        if (box.closest && box.closest('.ia-rec, #iaRecPill')) continue;
        var t = txt(box, 120);
        if (!t || t === lastToast) continue;
        var now = Date.now();
        if (now - lastToastAt < 250) continue;
        lastToast = t; lastToastAt = now;
        add('toast', {msg: t});
      }
    });
    observer.observe(document.body, {childList: true, subtree: true, characterData: true});
  }

  function install(){
    document.addEventListener('click', onTap, true);
    document.addEventListener('input', onInput, true);
    document.addEventListener('change', onChange, true);
    root.addEventListener('error', onError, true);
    root.addEventListener('unhandledrejection', onRejection);
    // الضغط على لينك جوه التطبيق بيعمل visibilitychange قبل ما الصفحة تتغيّر.
    // ده تنقّل، مش خروج من التطبيق — بنعلّم وقته ونطنّش الـhide اللي جاي بعده.
    document.addEventListener('click', function(e){
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || a.target === '_blank' || a.hasAttribute('download')) return;
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https?:/i.test(href)) return;
      navAt = Date.now();
    }, true);
    document.addEventListener('visibilitychange', function(){
      if (!shouldLogHide(document.visibilityState || '', Date.now(), navAt, lastHideAt)) return;
      lastHideAt = Date.now();
      add('hide', {vis: 'hidden'});
      persist(true);
    });
    root.addEventListener('pagehide', function(){ persist(true); });
    root.addEventListener('scroll', onScroll, {passive: true});
    document.addEventListener('ia:panel', syncPill);
    if (document.body) watchMessages();
    else document.addEventListener('DOMContentLoaded', watchMessages, {once: true});
  }

  /* ---------- المؤشر الصغير (بيظهر وقت التسجيل بس) ---------- */

  function paintPill(){
    if (!hasDom || !document.body) return;
    var el = document.getElementById('iaRecPill');
    if (!isOn()) { if (el && el.parentNode) el.parentNode.removeChild(el); return; }
    if (!el) {
      el = document.createElement('button');
      el.id = 'iaRecPill';
      el.type = 'button';
      el.setAttribute('aria-label', 'Recording. Open the drawer');
      el.style.cssText = 'position:fixed;z-index:118;left:12px;top:calc(env(safe-area-inset-top) + 62px);'
        + 'min-height:32px;padding:4px 11px;border-radius:999px;font:inherit;font-size:11.5px;font-weight:700;'
        + 'background:rgba(224,120,106,.16);border:1px solid rgba(224,120,106,.5);color:#f0b7ae;'
        + 'display:inline-flex;align-items:center;gap:6px;line-height:1;transition:opacity .15s ease';
      el.addEventListener('click', function(){
        if (root.iaShell && root.iaShell.openPanel) { root.iaShell.openPanel(); return; }
        toggle();
      });
      document.body.appendChild(el);
      lastHide = null;
    }
    el.textContent = '● Recording · ' + count();
    syncPill();
  }

  // المؤشر بيختفي أول ما تسكرول أو تفتح الدرج، عشان مايغطيش محتوى على شاشة صغيرة
  function syncPill(){
    var el = document.getElementById('iaRecPill');
    if (!el) return;
    var y = root.pageYOffset || (document.documentElement && document.documentElement.scrollTop) || 0;
    var panel = document.getElementById('iaPanel');
    var hide = y > 8 || !!(panel && panel.classList && panel.classList.contains('open'));
    if (hide === lastHide) return;      // مش بنكتب ستايل من غير داعي
    lastHide = hide;
    el.style.opacity = hide ? '0' : '1';
    el.style.pointerEvents = hide ? 'none' : 'auto';
  }
  function onScroll(){ syncPill(); }

  function notify(){
    try { document.dispatchEvent(new Event('ia:rec')); } catch(e){}
    paintPill();
  }

  /* ---------- التشغيل والإيقاف ---------- */

  function start(){
    if (!hasDom) return null;
    S = {
      id: 's' + Date.now().toString(36),
      startedAt: Date.now(),
      endedAt: null,
      recording: true,
      ua: (navigator.userAgent || '').slice(0, 200),
      w: root.innerWidth || 0,
      h: root.innerHeight || 0,
      dpr: root.devicePixelRatio || 1,
      events: []
    };
    lastInput = null; lastToast = ''; lastToastAt = 0;
    add('start', {url: pageName(), at: new Date().toISOString()});
    add('page', pageMeta());
    persist(true);
    notify();
    return S.id;
  }

  function stop(){
    if (!isOn()) return false;
    add('stop', {at: new Date().toISOString()});
    S.recording = false;
    S.endedAt = Date.now();
    persist(true);
    notify();
    return true;
  }

  function toggle(){ return isOn() ? stop() : start(); }

  function clear(){
    S = null;
    try { localStorage.removeItem(KEY); } catch(e){}
    notify();
  }

  /* ---------- تصدير الجلسة ---------- */

  function build(){
    var s = S || (hasDom ? read() : null);
    if (!s || !s.events || !s.events.length) return null;
    var evs = s.events;
    var end = s.endedAt || Date.now();
    var payload = {
      app: 'daftar',
      kind: 'session',
      v: 1,
      id: s.id,
      startedAt: new Date(s.startedAt).toISOString(),
      endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
      durationMs: end - s.startedAt,
      ua: s.ua,
      screen: s.w + 'x' + s.h,
      dpr: s.dpr,
      counts: counts(evs),
      events: evs,
      lines: evs.map(line)
    };
    var json = JSON.stringify(payload, null, 1);
    var head = 'Session · ' + new Date(s.startedAt).toLocaleString('en-GB')
      + '\nDuration: ' + fmt(end - s.startedAt)
      + '\nScreen: ' + s.w + 'x' + s.h + ' · dpr ' + s.dpr
      + '\nDevice (UA): ' + s.ua
      + '\nEvents: ' + evs.length + ' · ' + JSON.stringify(payload.counts)
      + '\n\n';
    var txtBody = head + payload.lines.join('\n');
    var base = 'daftar-session-' + stamp(new Date(s.startedAt));
    var jsonBlob = new Blob([json], {type: 'application/json'});
    var txtBlob = new Blob([txtBody], {type: 'text/plain;charset=utf-8'});
    var url = URL.createObjectURL(jsonBlob);
    var jsonFile = null, txtFile = null;
    try { jsonFile = new File([jsonBlob], base + '.json', {type: 'application/json'}); } catch(e){ jsonFile = null; }
    try { txtFile = new File([txtBlob], base + '.txt', {type: 'text/plain'}); } catch(e){ txtFile = null; }
    return {name: base, url: url, jsonFile: jsonFile, txtFile: txtFile, payload: payload};
  }

  function download(r){
    return new Promise(function(done){
      try {
        var a = document.createElement('a');
        a.href = r.url;
        a.download = r.name + '.json';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(done, 60);
      } catch(e){ done(); }
    });
  }

  /* نفس طريق التصدير: قائمة المشاركة على الآيفون، وتنزيل عادي في أي مكان تاني */
  function share(){
    var r = build();
    if (!r) return Promise.resolve('empty');
    var files = [r.jsonFile, r.txtFile].filter(function(f){ return !!f; });
    function can(list){
      try { return !!(list.length && navigator.canShare && navigator.share && navigator.canShare({files: list})); } catch(e){ return false; }
    }
    if (files.length && can(files)) {
      return navigator.share({files: files, title: r.name})
        .then(function(){ return 'shared'; })
        .catch(function(err){
          if (err && (err.name === 'AbortError' || /abort|cancel/i.test(err.message || ''))) return 'cancelled';
          return download(r).then(function(){ return 'downloaded'; });
        });
    }
    if (files.length > 1 && can([files[0]])) {
      return navigator.share({files: [files[0]], title: r.name})
        .then(function(){ return 'shared'; })
        .catch(function(err){
          if (err && (err.name === 'AbortError' || /abort|cancel/i.test(err.message || ''))) return 'cancelled';
          return download(r).then(function(){ return 'downloaded'; });
        });
    }
    return download(r).then(function(){ return 'downloaded'; });
  }

  /* ---------- البداية ---------- */

  if (hasDom) {
    S = read();
    if (S && !S.events) S.events = [];
    install();
    if (isOn()) add('page', pageMeta());
    paintPill();
    // لو الصفحة دي اتحمّلت والـbody لسه مش جاهز، بنسجّل الصفحة تاني بعد ما يجهز
    if (isOn() && !document.body) {
      document.addEventListener('DOMContentLoaded', function(){
        if (isOn()) add('page', pageMeta());
      }, {once: true});
    }
  }

  root.iaRec = {
    start: start, stop: stop, toggle: toggle, clear: clear,
    isOn: isOn, hasSession: hasSession, count: count,
    share: share, build: build, event: add
  };
  root.iaRecCore = {fmt: fmt, line: line, counts: counts, stamp: stamp, shouldLogHide: shouldLogHide};
})(typeof window !== 'undefined' ? window : globalThis);
