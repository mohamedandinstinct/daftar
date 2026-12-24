/* IA — جرس الإشعارات + لوحة الإشعارات + إيماءات السحب (بتشتغل في كل الصفحات) */
(function(){
  if (window.iaShellLoaded) return;
  window.iaShellLoaded = true;

  var API = 'https://ia-push.mohamedandinstinct.workers.dev';
  var SEEN_KEY = 'ia.notif.seen';
  var SUB_KEY = 'ia.sub.key';

  // السجل على الـWorker محمي: بيتبعت معاه معرّف اشتراك الجهاز ده (push.js بيحفظه)
  function subKey(){ try { return localStorage.getItem(SUB_KEY) || ''; } catch(e){ return ''; } }
  function historyURL(limit){
    var k = subKey();
    return API + '/history?limit=' + limit + (k ? '&k=' + encodeURIComponent(k) : '');
  }

  /* ---------- استايل ---------- */
  var css = ''
    + '#iaBell{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;padding:0;'
    + 'flex:0 0 auto;margin-inline-start:auto;pointer-events:auto;'
    + 'background:rgba(20,18,16,.82);border:1px solid rgba(212,175,55,.34);color:#e2be60;'
    + '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);'
    + 'box-shadow:0 6px 16px rgba(0,0,0,.32);transition:transform .12s ease}'
    + '#iaBell.ia-bell-brand{position:absolute;right:12px;top:10px;margin:0}'
    + '#iaBell.ia-bell-fixed{position:fixed;z-index:120;top:calc(env(safe-area-inset-top) + 10px);left:12px}'
    + '#iaBell:active{transform:scale(.94)}'
    + '#iaBell svg{width:19px;height:19px;display:block}'
    + '#iaBell .ia-dot{position:absolute;top:9px;right:10px;width:7px;height:7px;border-radius:50%;'
    + 'background:#d4af37;box-shadow:0 0 0 2px rgba(20,18,16,.9);display:none}'
    + '#iaBell.has-dot .ia-dot{display:block}'
    + '#iaPanel{position:fixed;inset:0;z-index:210;display:none}'
    + '#iaPanel.open{display:block}'
    + '#iaPanel .ia-bd{position:absolute;inset:0;background:rgba(3,3,4,.62);opacity:0;transition:opacity .2s ease}'
    + '#iaPanel.open .ia-bd{opacity:1}'
    + '#iaPanel .ia-card{position:absolute;top:0;bottom:0;right:0;width:88%;max-width:340px;'
    + 'background:linear-gradient(180deg,#1e1a15,#141210);border-left:1px solid rgba(212,175,55,.22);'
    + 'box-shadow:-14px 0 40px rgba(0,0,0,.55);display:flex;flex-direction:column;'
    + 'transform:translateX(100%);transition:transform .22s cubic-bezier(.22,.61,.36,1);'
    + 'padding:calc(max(env(safe-area-inset-top), 52px) + 8px) 0 calc(env(safe-area-inset-bottom) + 12px)}'
    + '#iaPanel.in .ia-card{transform:none}'
    + '#iaPanel .ia-head{display:flex;align-items:center;gap:10px;padding:4px 16px 12px}'
    + '#iaPanel .ia-head b{flex:1;font-size:16px;font-weight:800;color:#efe8d8}'
    + '#iaPanel .ia-x{background:rgba(212,175,55,.14);color:#f0dfae;border:1px solid rgba(212,175,55,.36);'
    + 'border-radius:10px;min-height:44px;min-width:44px;padding:0 14px;display:inline-flex;align-items:center;justify-content:center;'
    + 'font:inherit;font-size:12.5px;font-weight:700}'
    + '#iaPanel ul{list-style:none;margin:0;padding:0 14px;overflow-y:auto;flex:1;-webkit-overflow-scrolling:touch}'
    + '#iaPanel li{display:block;background:#141210;border:1px solid rgba(226,190,96,.1);border-radius:14px;'
    + 'padding:12px 13px;margin-bottom:10px}'
    + '#iaPanel .ia-t{display:block;font-size:14px;font-weight:800;color:#e2be60;line-height:1.35;'
    + 'overflow-wrap:break-word;word-break:normal;min-width:0}'
    + '#iaPanel .ia-b{display:block;font-size:13px;color:#ded3bb;line-height:1.6;margin-top:5px;'
    + 'overflow-wrap:break-word;word-break:normal;min-width:0}'
    + '#iaPanel .ia-m{font-size:11px;color:#8d8271;margin-top:7px;display:flex;align-items:center;gap:6px}'
    + '#iaPanel .ia-m i{width:6px;height:6px;border-radius:50%;background:#d4af37;opacity:.75;font-style:normal;display:block}'
    + '#iaPanel .ia-state{color:#a89c86;font-size:13px;line-height:1.7;padding:18px 16px;text-align:center}'
    + '#iaPanel .ia-state b{display:block;color:#e8dcc0;font-size:14px;margin-bottom:6px}'
    + '#iaPanel .ia-state .ia-body{display:block}'
    + '#iaPanel .ia-retry{margin-top:12px;background:rgba(212,175,55,.14);color:#f0dfae;'
    + 'border:1px solid rgba(212,175,55,.4);border-radius:11px;min-height:44px;min-width:44px;padding:11px 16px;'
    + 'display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:13px;font-weight:700}'
    + '#iaPanel .ia-foot{display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap;padding:10px 16px 0;text-align:center}'
    + '#iaPanel .ia-foot a{color:#e2be60;font-size:12.5px;font-weight:700;text-decoration:none;'
    + 'min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;'
    + 'border-bottom:1px dashed rgba(212,175,55,.45);padding:0 8px}'
    // طريق تحديث من غير إيماءة: مفيش شد، مفيش سحب — ضغطة واحدة
    + '#iaPanel .ia-refresh{background:rgba(212,175,55,.12);color:#f0dfae;border:1px solid rgba(212,175,55,.4);'
    + 'border-radius:11px;min-height:44px;min-width:44px;padding:0 14px;display:inline-flex;align-items:center;'
    + 'justify-content:center;font:inherit;font-size:12.5px;font-weight:700}'
    + '#iaPanel .ia-refresh:active{background:rgba(212,175,55,.22)}'
    + '#iaPanel .ia-refresh[disabled]{opacity:.55}'
    + '#iaPanel .ia-rec{padding:12px 16px 6px;margin-top:4px;border-top:1px solid rgba(212,175,55,.16)}'
    + '#iaPanel .ia-sec{display:block;font-size:10.5px;letter-spacing:.09em;text-transform:uppercase;color:#8d8271;margin:0 0 6px}'
    + '#iaPanel .ia-rec-t{display:block;font-size:13.5px;font-weight:800;color:#e8dcc0}'
    + '#iaPanel .ia-rec-p{display:block;font-size:11.5px;color:#a89c86;line-height:1.6;margin:4px 0 9px}'
    + '#iaPanel .ia-rec-row{display:flex;gap:8px}'
    + '#iaPanel .ia-rec-b{flex:1;min-height:44px;border-radius:12px;border:1px solid rgba(212,175,55,.4);background:rgba(212,175,55,.14);color:#f0dfae;font:inherit;font-size:13px;font-weight:700}'
    + '#iaPanel .ia-rec-b.ghost{background:transparent;border-color:rgba(255,255,255,.16);color:#ded3bb}'
    + '#iaPanel .ia-rec-b.on{background:rgba(224,120,106,.18);border-color:rgba(224,120,106,.55);color:#f3b9b0}'
    + '#iaPanel .ia-rec-s{display:block;font-size:11.5px;color:#8d8271;margin-top:7px}'
    // جديد / أقدم: كل إشعار بيقول هو جديد ولا قديم
    + '#iaPanel li .ia-badge{display:inline-block;font-size:10.5px;font-weight:800;border-radius:999px;'
    + 'padding:2px 8px;margin-inline-start:8px;vertical-align:2px;line-height:1.5}'
    + '#iaPanel li.is-new{border-color:rgba(212,175,55,.42);box-shadow:0 0 0 1px rgba(212,175,55,.14) inset}'
    + '#iaPanel li.is-new .ia-badge{background:rgba(212,175,55,.22);color:#f6ecc9;border:1px solid rgba(212,175,55,.5)}'
    + '#iaPanel li.is-old{opacity:.72}'
    + '#iaPanel li.is-old .ia-badge{background:rgba(255,255,255,.05);color:#a89c86;border:1px solid rgba(255,255,255,.09)}'
    /* لوحة الاختيارات اللي بتطلع بالسحب شمال جوه أي ميزة */
    + '#iaSheet{position:fixed;inset:0;z-index:230;display:none}'
    + '#iaSheet.open{display:block}'
    + '#iaSheet .ia-sbd{position:absolute;inset:0;background:rgba(3,3,4,.62);opacity:0;transition:opacity .18s ease}'
    + '#iaSheet.open .ia-sbd{opacity:1}'
    + '#iaSheet .ia-scard{position:absolute;inset-inline:0;bottom:0;background:linear-gradient(180deg,#1e1a15,#141210);'
    + 'border-top:1px solid rgba(212,175,55,.24);border-radius:18px 18px 0 0;box-shadow:0 -14px 40px rgba(0,0,0,.55);'
    + 'max-height:calc(100% - max(env(safe-area-inset-top), 52px) - 8px);overflow-y:auto;padding:14px 16px calc(14px + env(safe-area-inset-bottom));transform:translateY(100%);transition:transform .2s ease}'
    + '#iaSheet.in .ia-scard{transform:none}'
    + '#iaSheet .ia-st{display:block;font-size:13px;font-weight:800;color:#e2be60;margin:0 4px 10px}'
    + '#iaSheet .ia-slist{display:flex;flex-direction:column;gap:8px;max-width:560px;margin:0 auto}'
    + '#iaSheet .ia-sbtn{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;'
    + 'min-height:48px;background:#141210;color:#efe8d8;border:1px solid rgba(226,190,96,.14);border-radius:13px;'
    + 'padding:12px 14px;font:inherit;font-size:14.5px;font-weight:700;text-decoration:none;text-align:start}'
    + '#iaSheet .ia-sbtn:active{transform:scale(.99);background:#1e1a15}'
    + '#iaSheet .ia-sbtn small{font-size:11.5px;color:#a89c86;font-weight:600}'
    + '#iaSheet .ia-sbtn.here{border-color:rgba(212,175,55,.5);color:#f6ecc9}'
    + '#iaSheet .ia-sclose{margin:10px auto 0;display:block;width:100%;max-width:560px;min-height:44px;background:transparent;'
    + 'color:#a89c86;border:1px solid rgba(255,255,255,.1);border-radius:12px;font:inherit;font-size:13.5px;font-weight:700}';
  var st = document.createElement('style');
  st.id = 'iaShellStyle';
  st.appendChild(document.createTextNode(css));
  document.head.appendChild(st);

  /* ---------- الجرس ---------- */
  var bell = document.createElement('button');
  bell.id = 'iaBell';
  bell.type = 'button';
  bell.setAttribute('aria-label', 'Notifications & tools');
  bell.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M12 3.2a5.2 5.2 0 0 0-5.2 5.2c0 3.4-1.3 4.6-2 5.4h14.4c-.7-.8-2-2-2-5.4A5.2 5.2 0 0 0 12 3.2z"/>'
    + '<path d="M10.1 17.3a2 2 0 0 0 3.8 0"/></svg><span class="ia-dot" aria-hidden="true"></span>';
  // الجرس جوه هيدر الصفحة: بيقعد في صف العنوان فمش بيغطي أي محتوى
  mountBell();

  function mountBell(){
    var head = document.querySelector('header.page-head') ||
               document.querySelector('header.brand') ||
               document.querySelector('header');
    if (!head) { bell.classList.add('ia-bell-fixed'); document.body.appendChild(bell); return; }
    if (head.classList.contains('brand')) {
      bell.classList.add('ia-bell-brand');
      if (window.getComputedStyle && window.getComputedStyle(head).position === 'static') head.style.position = 'relative';
    }
    head.appendChild(bell);
  }

  /* ---------- اللوحة ---------- */
  var panel = document.createElement('div');
  panel.id = 'iaPanel';
  panel.setAttribute('aria-hidden', 'true');
  panel.innerHTML = '<div class="ia-bd" data-close="1"></div>'
    + '<div class="ia-card" role="dialog" aria-label="Notifications &amp; tools">'
    + '<div class="ia-head"><b>Notifications &amp; tools</b><button class="ia-x" type="button" data-close="1">Close</button></div>'
    + '<ul></ul>'
    + '<div class="ia-rec"><b class="ia-sec">Tools</b><b class="ia-rec-t">Record session</b>'
    + '<p class="ia-rec-p">Records what you do in the app on this phone only. Nothing is sent anywhere. If something goes wrong, stop recording, export the file and send it.</p>'
    + '<div class="ia-rec-row">'
    + '<button class="ia-rec-b" type="button" data-rec="toggle">Record session</button>'
    + '<button class="ia-rec-b ghost" type="button" data-rec="export" hidden>Export session</button>'
    + '</div>'
    + '<span class="ia-rec-s" role="status">Not recording</span></div>'
    + '<div class="ia-foot"><a href="history.html">Full log</a>'
    + '<button class="ia-refresh" type="button" data-sound="1">Sound on</button>'
    + '<button class="ia-refresh" type="button" data-goto="1">Go to</button>'
    + '<button class="ia-refresh" type="button" data-refresh="1">Check for updates</button></div>'
    + '</div>';
  document.body.appendChild(panel);
  var list = panel.querySelector('ul');

  /* ---------- سجّل الجلسة ---------- */
  var recBtn = panel.querySelector('[data-rec="toggle"]');
  var recExp = panel.querySelector('[data-rec="export"]');
  var recState = panel.querySelector('.ia-rec-s');
  function paintRec(){
    var R = window.iaRec;
    var on = !!(R && R.isOn());
    var n = (R && R.count) ? R.count() : 0;
    var done = !!(R && R.hasSession && R.hasSession());
    recBtn.textContent = on ? 'Stop recording' : 'Record session';
    if (on) recBtn.classList.add('on'); else recBtn.classList.remove('on');
    recExp.hidden = !(done && !on);
    recState.textContent = on ? ('Recording · ' + n + ' events') : (done ? 'A session is saved. You can export it.' : 'Not recording');
  }
  recBtn.addEventListener('click', function(){
    if (!window.iaRec) { recState.textContent = 'Recorder is not loaded'; return; }
    window.iaRec.toggle();
    paintRec();
  });
  recExp.addEventListener('click', function(){
    if (!window.iaRec) return;
    recExp.disabled = true;
    window.iaRec.share().then(function(how){
      recExp.disabled = false;
      paintRec();
      recState.textContent = how === 'shared' ? 'File ready. Choose "Save to Files"'
        : how === 'cancelled' ? 'Export cancelled. Nothing was saved.'
        : how === 'empty' ? 'No session to export'
        : 'File downloaded';
    }).catch(function(){
      recExp.disabled = false;
      recState.textContent = 'Could not prepare the file. Try again.';
    });
  });
  document.addEventListener('ia:rec', paintRec);
  paintRec();

  /* ---------- لوحة الاختيارات (سحب شمال جوه أي ميزة) ---------- */
  var FEATURES = [
    { href: 'notes.html', name: 'Notes', hint: 'Your notes and photos' },
    { href: 'game.html', name: 'Road Beast', hint: 'Bikes and your phone' },
    { href: 'crypto.html', name: 'Crypto', hint: 'Test periods' },
    { href: 'algo.html', name: 'Algorithm', hint: 'The rules and the steps' },
    { href: 'history.html', name: 'Notification log', hint: 'Everything you got' },
    { href: './', name: 'Home', hint: 'All features' }
  ];
  var sheet = document.createElement('div');
  sheet.id = 'iaSheet';
  sheet.setAttribute('aria-hidden', 'true');
  sheet.innerHTML = '<div class="ia-sbd" data-sclose="1"></div>'
    + '<div class="ia-scard" role="dialog" aria-label="Go to">'
    + '<b class="ia-st">Go to</b>'
    + '<div class="ia-slist"></div>'
    + '<button class="ia-sclose" type="button" data-sclose="1">Close</button>'
    + '</div>';
  document.body.appendChild(sheet);

  function pageName(){
    var p = location.pathname.split('/').pop() || 'index.html';
    return p === '' ? 'index.html' : p;
  }
  function buildSheet(){
    var here = pageName();
    var wrap = sheet.querySelector('.ia-slist');
    wrap.innerHTML = '';
    FEATURES.forEach(function(f){
      var a = document.createElement('a');
      a.className = 'ia-sbtn' + (f.href === here || (here === 'index.html' && f.href === './') ? ' here' : '');
      a.href = f.href;
      var label = document.createElement('span');
      label.textContent = f.name;
      var hint = document.createElement('small');
      hint.textContent = f.hint;
      a.appendChild(label);
      a.appendChild(hint);
      wrap.appendChild(a);
    });
    var bellBtn = document.createElement('button');
    bellBtn.type = 'button';
    bellBtn.className = 'ia-sbtn';
    var bl = document.createElement('span'); bl.textContent = 'Notifications & tools';
    var bh = document.createElement('small'); bh.textContent = 'Your notifications and the app controls';
    bellBtn.appendChild(bl); bellBtn.appendChild(bh);
    bellBtn.addEventListener('click', function(){ closeSheet(); openPanel(); });
    wrap.insertBefore(bellBtn, wrap.firstChild);
    // نفس طريق التحديث من غير إيماءة موجود هنا كمان
    var refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'ia-sbtn';
    var rl = document.createElement('span'); rl.textContent = 'Check for updates';
    var rh = document.createElement('small'); rh.textContent = 'If pulling does not work';
    refBtn.appendChild(rl); refBtn.appendChild(rh);
    refBtn.addEventListener('click', function(){ closeSheet(); runRefresh(); });
    wrap.appendChild(refBtn);
  }
  function openSheet(){
    buildSheet();
    sheet.classList.add('open');
    void sheet.offsetWidth;          // المتصفح يحسب الحالة المقفولة الأول، وإلا الحركة بتتلغي
    sheet.classList.add('in');
    sheet.setAttribute('aria-hidden', 'false');
  }

  // طريق التحديث اللي مش محتاج إيماءة خالص: ضغطة واحدة على «حدّث التطبيق»
  // الصوت: كل حاجة بتمر من هنا، ولو الصوت مش متحمّل (نسخة قديمة في الكاش) مفيش أي خطأ
  function snd(name){
    try { if (window.iaSound && window.iaSound.play) window.iaSound.play(name); } catch(e){}
  }
  function paintSound(){
    var b = panel.querySelector('[data-sound]');
    if (!b) return;
    var on = true;
    try { on = !(window.iaSound && window.iaSound.isOn && !window.iaSound.isOn()); } catch(e){}
    b.textContent = on ? 'Sound on' : 'Sound off';
    b.setAttribute('aria-pressed', on ? 'false' : 'true');
  }
  function toggleSound(){
    var on = true;
    try { on = window.iaSound ? window.iaSound.toggle() : false; } catch(e){ on = false; }
    paintSound();
    if (on) snd('confirm');
  }

  function runRefresh(){
    var fn = window.iaRefreshNow;
    if (typeof fn === 'function') { fn(); return; }
    location.replace(location.pathname + '?v=' + Date.now());
  }
  function closeSheet(){
    // بنقفل على طول: قبل كده كان بيستنى 220ms، وأي ضغطة في الفترة دي كانت بتضيع
    sheet.classList.remove('in');
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    document.dispatchEvent(new Event('ia:panel'));
  }
  function sheetOpen(){ return sheet.classList.contains('open'); }
  sheet.addEventListener('click', function(e){
    if (e.target && e.target.closest && e.target.closest('[data-sclose]')) { closeSheet(); return; }
  });
  // الزرار نفسه: ضغطة مباشرة + touchend كضمان على iOS
  var sheetX = sheet.querySelector('.ia-sclose');
  if (sheetX) {
    var closedAt = 0;
    var closeOnce = function(e){
      var now = Date.now();
      if (now - closedAt < 350) return;
      closedAt = now;
      if (e && e.cancelable && e.type === 'touchend') { try { e.preventDefault(); } catch(err){} }
      closeSheet();
    };
    sheetX.addEventListener('click', closeOnce);
    sheetX.addEventListener('touchend', closeOnce);
  }

  function fmt(ts){
    try {
      var d = new Date(ts);
      return d.toLocaleString('en-GB', { day:'numeric', month:'long', hour:'2-digit', minute:'2-digit' });
    } catch(e){ return ''; }
  }
  function getSeen(){
    try { return Number(localStorage.getItem(SEEN_KEY) || 0); } catch(e){ return 0; }
  }
  function setSeen(ts){
    try { if (ts > getSeen()) localStorage.setItem(SEEN_KEY, String(ts)); } catch(e){}
    bell.classList.remove('has-dot');
  }

  // لو الجهاز مفعّل إشعاراته، بنجيب معرّف اشتراكه مرة واحدة ونحفظه، وبكده السجل يفتح من أي صفحة
  function ensureKey(){
    var k = subKey();
    if (k) return Promise.resolve(k);
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return Promise.resolve('');
    return navigator.serviceWorker.ready.then(function(reg){
      return reg.pushManager.getSubscription();
    }).then(function(sub){
      if (!sub) return '';
      return fetch(API + '/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() })
      }).then(function(r){ return r.ok ? r.json() : null; }).then(function(d){
        if (d && d.id) { try { localStorage.setItem(SUB_KEY, d.id); } catch(e){} return d.id; }
        return '';
      });
    }).catch(function(){ return ''; });
  }
  window.iaEnsureKey = ensureKey;

  function fetchHistory(limit, cb){
    ensureKey().then(function(){ fetchHistoryNow(limit, cb); });
  }
  function fetchHistoryNow(limit, cb){
    var done = false;
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function(){ if (ctrl) { try { ctrl.abort(); } catch(e){} } if (!done) { done = true; var te = new Error('timeout'); te.kind = 'timeout'; cb(te); } }, 7000);
    fetch(historyURL(limit), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function(r){ if (!r.ok) { var e = new Error('http ' + r.status); e.status = r.status; throw e; } return r.json(); })
      .then(function(data){ if (done) return; done = true; clearTimeout(timer); cb(null, (data && data.items) || []); })
      .catch(function(err){ if (done) return; done = true; clearTimeout(timer); cb(err); });
  }

  function renderItems(items){
    list.innerHTML = '';
    if (!items.length) {
      list.innerHTML = '<div class="ia-state"><b>No notifications yet</b>The first one you get will show up here.</div>';
      return;
    }
    var seenBefore = getSeen();
    var newest = 0;
    items.forEach(function(it){
      if (it.ts && it.ts > newest) newest = it.ts;
      var fresh = !!it.ts && it.ts > seenBefore;
      var li = document.createElement('li');
      li.className = fresh ? 'is-new' : 'is-old';
      var t = document.createElement('div'); t.className = 'ia-t'; t.textContent = it.title || 'IA';
      var badge = document.createElement('span');
      badge.className = 'ia-badge';
      badge.textContent = fresh ? 'New' : 'Older';
      t.appendChild(badge);
      li.appendChild(t);
      if (it.body) {
        var b = document.createElement('div'); b.className = 'ia-b'; b.textContent = it.body;
        li.appendChild(b);
      }
      var m = document.createElement('div'); m.className = 'ia-m';
      var dot = document.createElement('i'); dot.setAttribute('aria-hidden', 'true');
      var when = document.createElement('span'); when.textContent = fmt(it.ts);
      m.appendChild(dot); m.appendChild(when);
      li.appendChild(m);
      list.appendChild(li);
    });
    setSeen(newest);
  }

  // رسالة الحالة على السبب الحقيقي: 401 مش «النت واقع»، والتأخير مش نفس انقطاع الشبكة
  function describe(err){
    if (window.iaNet && window.iaNet.kind) return window.iaNet.message(window.iaNet.kind(err));
    return { title: 'Could not load notifications', body: 'Something went wrong. Try again.', action: 'retry' };
  }

  var loading = false;
  function load(){
    if (loading) return;
    loading = true;
    list.innerHTML = '<div class="ia-state">Loading notifications…</div>';
    fetchHistory(50, function(err, items){
      loading = false;
      if (err) {
        var info = describe(err);
        var box = document.createElement('div');
        box.className = 'ia-state';
        var head = document.createElement('b'); head.textContent = info.title;
        var body = document.createElement('span'); body.className = 'ia-body'; body.textContent = info.body;
        box.appendChild(head);
        box.appendChild(body);
        if (info.action === 'activate') {
          var go = document.createElement('a');
          go.href = './'; go.className = 'ia-retry'; go.textContent = 'Home';
          go.style.textDecoration = 'none';
          box.appendChild(go);
        } else {
          var btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'ia-retry'; btn.textContent = 'Try again';
          btn.addEventListener('click', load);
          box.appendChild(btn);
        }
        list.innerHTML = '';
        list.appendChild(box);
        return;
      }
      renderItems(items);
    });
  }

  function openPanel(){
    if (typeof paintRec === 'function') paintRec();
    document.dispatchEvent(new Event('ia:panel'));
    if (sheetOpen()) closeSheet();
    panel.classList.add('open');
    void panel.offsetWidth;          // نفس الحكاية: الحالة المقفولة تتحسب قبل الحركة
    panel.classList.add('in');
    panel.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (list) list.scrollTop = 0;      // أول اختيار فوق يبان دايمًا
    paintSound();
    snd('nav');
    load();
  }
  function closePanel(){
    document.dispatchEvent(new Event('ia:panel'));
    panel.classList.remove('in');
    panel.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    setTimeout(function(){
      if (panel.classList.contains('in')) return;
      panel.classList.remove('open');
      setCardX(0, false);
      if (card) { card.style.transition = ''; card.style.transform = ''; }
      if (bdEl) { bdEl.style.transition = ''; bdEl.style.opacity = ''; }
    }, 220);
  }
  function panelOpen(){ return panel.classList.contains('open'); }

  /* ---------- الدرج بيتبع الإصبع (مش نقلة حالة عند السيب) ---------- */
  var card = panel.querySelector('.ia-card');
  var bdEl = panel.querySelector('.ia-bd');
  var cardW = 0, dragStartX = 0, dragStartY = 0, dragDx = 0, dragDir = null, dragT = 0, dragHandled = false;

  function setCardX(x, anim){
    if (!card) return;
    card.style.transition = anim ? 'transform .2s cubic-bezier(.22,.61,.36,1)' : 'none';
    card.style.transform = x ? 'translateX(' + Math.round(x) + 'px)' : '';
    if (bdEl) {
      bdEl.style.transition = anim ? 'opacity .2s ease' : 'none';
      bdEl.style.opacity = String(Math.max(0, Math.min(1, 1 - Math.abs(x) / (cardW || 1))));
    }
  }
  panel.addEventListener('touchstart', function(e){
    if (!panelOpen() || e.touches.length !== 1) { dragDir = null; return; }
    cardW = card ? card.getBoundingClientRect().width : 0;
    dragStartX = e.touches[0].clientX;
    dragStartY = e.touches[0].clientY;
    dragDx = 0; dragDir = null; dragHandled = false;
    dragT = Date.now();
  }, { passive: true });
  panel.addEventListener('touchmove', function(e){
    if (!panelOpen() || e.touches.length !== 1) return;
    var dx = e.touches[0].clientX - dragStartX;
    var dy = e.touches[0].clientY - dragStartY;
    if (!dragDir) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) dragDir = 'h';
      else if (Math.abs(dy) > 8) dragDir = 'v';
      else return;
    }
    if (dragDir !== 'h') return;
    if (e.cancelable) e.preventDefault();
    dragDx = dx;
    // يمين = قفل الدرج (الدرج نفسه على اليمين)، والشمال مقاومة خفيفة
    setCardX(dx > 0 ? dx : Math.max(-24, dx * 0.25), false);
  }, { passive: false });
  panel.addEventListener('touchend', function(){
    if (dragDir !== 'h') { dragDir = null; return; }
    var ms = Math.max(1, Date.now() - dragT);
    var v = dragDx / ms;                                   // بكسل في المللي
    // سحب الدرج ناحية الشمال = رجوع/اقفل: بنسيب القرار لإيماءة الصفحة نفسها
    if (dragDx < 0) {
      dragDir = null; dragHandled = false;
      setCardX(0, true);
      return;
    }
    var shouldClose = dragDx > Math.max(60, cardW * 0.3) || v > 0.5;
    dragDir = null; dragHandled = true;
    if (shouldClose) {
      setCardX(cardW || 400, true);
      setTimeout(closePanel, 170);
    } else {
      setCardX(0, true);                                   // يرجع مكانه بنفس الحركة
    }
  }, { passive: true });

  panel.addEventListener('click', function(e){
    var t = e.target;
    if (t && t.closest && t.closest('[data-close]')) { closePanel(); return; }
    if (t && t.closest && t.closest('[data-sound]')) { toggleSound(); return; }
    if (t && t.closest && t.closest('[data-goto]')) { closePanel(); openSheet(); return; }
    if (t && t.closest && t.closest('[data-refresh]')) { runRefresh(); }
  });
  bell.addEventListener('click', function(){ panelOpen() ? closePanel() : openPanel(); });
  document.addEventListener('keydown', function(e){
    if (e.key === 'Escape' && sheetOpen()) { closeSheet(); return; }
    if (e.key === 'Escape' && panelOpen()) closePanel();
  });

  /* ---------- نقطة «فيه جديد» ---------- */
  if (navigator.onLine !== false) {
    fetchHistory(1, function(err, items){
      if (err || !items || !items.length) return;
      var ts = items[0].ts || 0;
      if (ts > getSeen()) bell.classList.add('has-dot');
    });
  }

  /* ---------- الإيماءات: يمين→شمال = رجوع/اقفل، شمال→يمين = يفتح الدرج ---------- */
  var G = window.iaGestures || { decide: function(){ return 'none'; }, MIN: 64, SLOPE: 1.6, MAX_MS: 900 };
  var sx = 0, sy = 0, startedAt = 0, lock = null, active = false;

  function skipTarget(el){
    if (!el || !el.closest) return false;
    return !!el.closest('#chart, .chart-wrap, .thumbs, .pending, input, textarea, select, .viewer');
  }
  function isHome(){
    var p = location.pathname;
    return /\/$/.test(p) || /\/index\.html$/.test(p);
  }
  function goBack(){
    if (isHome()) return;
    if (history.length > 1) { history.back(); return; }
    location.href = './';
  }
  function viewerOpen(){ return !!document.querySelector('.viewer.open'); }
  function closeImageViewer(){
    var v = document.querySelector('.viewer.open');
    if (!v) return false;
    var btn = v.querySelector('#vclose') || v.querySelector('button');
    if (btn) { btn.click(); return true; }
    v.classList.remove('open');
    return true;
  }

  function run(action){
    if (action === 'close-sheet') { closeSheet(); return; }
    if (action === 'close-panel') { closePanel(); return; }
    if (action === 'close-viewer') { closeImageViewer(); return; }
    if (action === 'back') { goBack(); return; }
    if (action === 'open-sheet') { openSheet(); return; }
    if (action === 'open-panel') { openPanel(); return; }
  }

  document.addEventListener('touchstart', function(e){
    if (window.iaGameNoGestures) { active = false; return; }
    if (e.touches.length !== 1) { active = false; return; }
    if (skipTarget(e.target)) { active = false; return; }
    active = true; lock = null;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    startedAt = Date.now();
  }, { passive: true });

  document.addEventListener('touchmove', function(e){
    if (!active || e.touches.length !== 1) return;
    var dx = e.touches[0].clientX - sx;
    var dy = e.touches[0].clientY - sy;
    if (!lock) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * G.SLOPE) lock = 'h';
      else if (Math.abs(dy) > 14) { lock = 'v'; active = false; }
    }
  }, { passive: true });

  document.addEventListener('touchend', function(e){
    if (dragHandled) { dragHandled = false; active = false; lock = null; return; }
    if (!active) return;
    var wasH = (lock === 'h');
    active = false; lock = null;
    if (!wasH) return;
    var t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    var dx = t.clientX - sx;
    var dy = t.clientY - sy;
    run(G.decide({
      dx: dx, dy: dy, ms: Date.now() - startedAt,
      panelOpen: panelOpen(), sheetOpen: sheetOpen(),
      viewerOpen: viewerOpen(), isHome: isHome()
    }));
  }, { passive: true });

  // خطّاف للاختبار على الموقع الحقيقي (مش بيظهر في الواجهة)
  window.iaShell = {
    openPanel: openPanel, closePanel: closePanel, panelOpen: panelOpen,
    openSheet: openSheet, closeSheet: closeSheet, sheetOpen: sheetOpen,
    decide: G.decide
  };
})();
