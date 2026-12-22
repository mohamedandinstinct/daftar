/* IA — إشعارات حقيقية (Web Push) من غير أي مكتبات خارجية */
(function () {
  var API = 'https://ia-push.mohamedandinstinct.workers.dev';                 // عنوان الـ Worker
  var VAPID = 'BJPaGlWPbi2lzr3F9pruXm0E0SLwUl67W65S0P7mMAY0Jx45Z89Ts5U0SoiwLJNDDATLeSNc-xLUXR7uUU-6c_s';           // المفتاح العام

  var btn = document.getElementById('pushBtn');
  var label = document.getElementById('pushLabel');
  var note = document.getElementById('pushNote');
  var msg = document.getElementById('pushMsg');
  if (!btn || !label) return;

  var busy = false;

  // كل خطوة بتتسجل في سجل الجلسة، عشان لو الزرار مش بيشتغل نعرف وقف فين بالظبط
  function log(name, data) {
    try {
      if (window.iaRec && window.iaRec.event) window.iaRec.event('state', {name: 'push-' + name, data: data || {}});
    } catch (e) {}
  }
  function say(text) {
    var s = text || '';
    if (msg && msg.textContent !== s) msg.textContent = s;
  }
  function env() {
    return {
      permission: (window.Notification && Notification.permission) || 'none',
      ios: isIOS(),
      standalone: isStandalone(),
      supported: supported()
    };
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isStandalone() {
    return (window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  function supported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window) && ('fetch' in window);
  }

  function b64ToBytes(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function paint(state, extra) {
    btn.classList.remove('on', 'off', 'warn');
    btn.disabled = false;          // الزرار عمره ما يتعطّل: لو مش متاح بيقول السبب
    btn.hidden = false;
    if (note) note.hidden = false;
    log('state', {state: state});
    if (state === 'on') {
      // الإشعارات شغالة؟ مفيش داعي لسطر حالة يقول كده — بنشيل السطر والزرار خلاص
      btn.classList.add('on');
      label.textContent = 'Notifications on';
      if (note) note.textContent = extra || 'You will get a notification whenever the app updates';
      btn.hidden = true;
      if (note) note.hidden = true;
    } else if (state === 'blocked') {
      btn.classList.add('warn');
      label.textContent = 'Notifications off';
      note.textContent = 'Turned off in iPhone settings. Settings › Notifications › IA › Allow Notifications';
    } else if (state === 'unsupported') {
      btn.classList.add('warn');
      label.textContent = 'Notifications are not supported here';
      note.textContent = isIOS() && !isStandalone()
        ? 'Add the app to your Home Screen first (Share › Add to Home Screen), then open it from the icon'
        : 'This browser does not support notifications';
    } else if (state === 'error') {
      btn.classList.add('warn');
      label.textContent = 'Could not turn on notifications';
      note.textContent = extra || 'Try again in a moment';
    } else if (state === 'busy') {
      label.textContent = 'Setting up notifications…';
      note.textContent = 'One moment';
      btn.disabled = true;
    } else {
      btn.classList.add('off');
      label.textContent = 'Turn on notifications';
      note.textContent = 'Tap here to get a notification when the app updates';
    }
  }

  async function registration() {
    if (!navigator.serviceWorker.controller) {
      try { await navigator.serviceWorker.register('sw.js'); } catch (e) {}
    }
    return navigator.serviceWorker.ready;
  }

  async function send(path, body) {
    var res = await fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('http ' + res.status);
    return res.json();
  }

  // معرّف اشتراك الجهاز ده — الـWorker بيطلبه لفتح سجل الإشعارات
  function keepKey(data) {
    try {
      if (data && data.id) localStorage.setItem('ia.sub.key', String(data.id));
    } catch (e) {}
  }

  async function refresh() {
    if (!supported()) { paint('unsupported'); return; }
    if (isIOS() && !isStandalone()) { paint('unsupported'); return; }
    if (Notification.permission === 'denied') { paint('blocked'); return; }
    if (Notification.permission !== 'granted') { paint('off'); return; }
    try {
      var reg = await registration();
      var sub = await reg.pushManager.getSubscription();
      if (sub) {
        paint('on');
        // نبلّغ السيرفر بالاشتراك الموجود كل مرة، عشان لو السيرفر ضاع منه يرجع
        send('/subscribe', { subscription: sub.toJSON() }).then(keepKey).catch(function(){});
        return;
      }
      // كان مفعّل قبل كده وبقى من غير اشتراك (مثلاً بعد تحديث) — نرجّعه لوحده
      var was = false;
      try { was = localStorage.getItem('ia.push.was') === '1'; } catch (e) {}
      if (was) { enable(); return; }
      paint('off');
    } catch (e) { paint('off'); }
  }

  async function enable() {
    if (busy) return;
    busy = true;
    paint('busy');
    var permission;
    try {
      // لازم الطلب يبدأ جوه نفس ضغطة المستخدم
      permission = await Notification.requestPermission();
    } catch (e) { permission = Notification.permission; }
    if (permission !== 'granted') {
      busy = false;
      paint(permission === 'denied' ? 'blocked' : 'off');
      say(permission === 'denied'
        ? 'Notifications are off for IA. Turn them on in Settings › Notifications › IA.'
        : 'Notifications stayed off. You can turn them on any time.');
      return;
    }
    try {
      var reg = await registration();
      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64ToBytes(VAPID)
        });
      }
      keepKey(await send('/subscribe', { subscription: sub.toJSON() }));
      try { localStorage.setItem('ia.push.was', '1'); } catch (e) {}
      busy = false;
      paint('on');
      say('Notifications are on.');
    } catch (e) {
      busy = false;
      paint('error');
      say('Could not turn on notifications. Try again in a moment.');
    }
  }

  btn.addEventListener('click', function () {
    log('tap', env());
    if (!supported() || (isIOS() && !isStandalone())) {
      paint('unsupported');
      say(isIOS() && !isStandalone()
        ? 'Open the app from its icon on the Home Screen, then tap here again.'
        : 'This browser cannot show notifications.');
      return;
    }
    if (Notification.permission === 'denied') {
      paint('blocked');
      say('Notifications are off for IA. Turn them on in Settings › Notifications › IA.');
      return;
    }
    if (Notification.permission === 'granted') {
      say('Notifications are already on.');
      refresh();
      return;
    }
    enable();
  });

  // خطّاف للاختبار على الموقع الحقيقي (مش بيظهر في الواجهة)
  window.iaPush = { paint: paint, refresh: refresh };

  function boot() {
    log('init', env());
    refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
