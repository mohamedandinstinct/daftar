/* IA — إشعارات حقيقية (Web Push) من غير أي مكتبات خارجية */
(function () {
  var API = 'https://ia-push.mohamedandinstinct.workers.dev';                 // عنوان الـ Worker
  var VAPID = 'BJPaGlWPbi2lzr3F9pruXm0E0SLwUl67W65S0P7mMAY0Jx45Z89Ts5U0SoiwLJNDDATLeSNc-xLUXR7uUU-6c_s';           // المفتاح العام

  var btn = document.getElementById('pushBtn');
  var label = document.getElementById('pushLabel');
  var note = document.getElementById('pushNote');
  if (!btn || !label) return;

  var busy = false;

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
    btn.disabled = false;
    btn.hidden = false;
    if (note) note.hidden = false;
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
      if (isIOS() && !isStandalone()) btn.disabled = true;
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
    } catch (e) {
      busy = false;
      paint('error');
    }
  }

  btn.addEventListener('click', function () {
    if (btn.disabled) return;
    if (!supported() || (isIOS() && !isStandalone())) { paint('unsupported'); return; }
    if (Notification.permission === 'granted') { refresh(); return; }
    enable();
  });

  // خطّاف للاختبار على الموقع الحقيقي (مش بيظهر في الواجهة)
  window.iaPush = { paint: paint, refresh: refresh };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refresh);
  } else {
    refresh();
  }
})();
