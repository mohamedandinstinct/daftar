/* IA — تصدير نسخة كاملة (ملاحظات + صور) في ملف JSON
   مسار واحد بيستخدمه الدفتر وكارت أول تشغيل، عشان النسخة الاحتياطية تفضل نفس الحاجة في الاتنين. */
(function(root){
  var NOTES_KEY = 'daftar.notes.v1';
  var DB_NAME = 'daftar-media';
  var STORE = 'photos';
  var LSK = 'daftar.photo.';

  function loadNotes(){
    try {
      var v = JSON.parse(localStorage.getItem(NOTES_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch(e){ return []; }
  }

  function openDB(){
    return new Promise(function(res, rej){
      if (!root.indexedDB) { rej(new Error('no-idb')); return; }
      var req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function(){
        var d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = function(){ res(req.result); };
      req.onerror = function(){ rej(req.error); };
    });
  }

  function readPhoto(db, pid){
    return new Promise(function(res){
      try {
        var tx = db.transaction(STORE, 'readonly');
        var r = tx.objectStore(STORE).get(pid);
        r.onsuccess = function(){ res(r.result || null); };
        r.onerror = function(){ res(null); };
      } catch(e){ res(null); }
    });
  }

  // الصور الجديدة مخزّنة ArrayBuffer، والقديمة كانت Blob
  function recBlob(rec){
    if (!rec) return null;
    try {
      if (rec.buf && rec.buf.byteLength) return new Blob([rec.buf], { type: rec.type || 'image/jpeg' });
      if (rec.bytes instanceof ArrayBuffer) return new Blob([rec.bytes], { type: rec.type || 'image/jpeg' });
      if (rec.blob instanceof Blob && rec.blob.size) return rec.blob;
    } catch(e){}
    return null;
  }

  function blobToDataUrl(blob){
    return new Promise(function(res, rej){
      var fr = new FileReader();
      fr.onload = function(){ res(fr.result); };
      fr.onerror = function(){ rej(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  function stamp(){
    var d = new Date();
    function p2(x){ return String(x).length < 2 ? '0' + x : String(x); }
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
  }

  var last = null;   // آخر نسخة اتجهّزت — بنسيب رابطها فترة عشان «افتح الملف» يشتغل

  /* تنزيل عادي (ديسكتوب وأندرويد) */
  function download(res){
    return new Promise(function(done){
      try {
        var a = document.createElement('a');
        a.href = res.url;
        a.download = res.name;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(done, 60);
      } catch(e){ done(); }
    });
  }

  /* على الآيفون: رابط التحميل في Safari — وجوه التطبيق المثبّت خصوصًا — بيرجع من غير ملف
     ومن غير أي رسالة. قائمة المشاركة (navigator.share بملف) هي الطريق اللي بيشتغل:
     بيختار منها «حفظ في الملفات» أو iCloud أو يبعتها لنفسه. ولو مش متاحة بننزّل عادي
     وبنرجّع 'downloaded' عشان الشاشة تقول له الحقيقة وتديله زرار «افتح الملف». */
  function deliver(res){
    if (!res || res.empty || !res.url) return Promise.resolve('nothing');
    var canShare = false;
    try {
      canShare = !!(res.file && navigator.canShare && navigator.share && navigator.canShare({ files: [res.file] }));
    } catch(e){ canShare = false; }
    if (!canShare) {
      return download(res).then(function(){ return 'downloaded'; });
    }
    return navigator.share({ files: [res.file], title: res.name })
      .then(function(){ return 'shared'; })
      .catch(function(err){
        if (err && (err.name === 'AbortError' || /abort|cancel/i.test(err.message || ''))) return 'cancelled';
        // مش مسموح (لازم ضغطة) أو فشل: ننزّل عادي، والشاشة بتقول إن ده اللي حصل
        return download(res).then(function(){ return 'downloaded'; });
      });
  }

  /* آخر طريق مسدود: نفتح الملف في تاب — من Safari يقدر يحفظه بزر المشاركة */
  function openLast(){
    if (!last || !last.url) return false;
    try { window.open(last.url, '_blank'); return true; } catch(e){ return false; }
  }

  /* exportAll(): بيجهّز الملف ويرجّع {empty, notes, photos, name, url, file} */
  function exportAll(){
    var notes = loadNotes();
    if (!notes.length) return Promise.resolve({ empty: true, notes: 0, photos: 0 });
    var ids = [];
    notes.forEach(function(n){
      (n.photos || []).forEach(function(pid){ if (ids.indexOf(pid) < 0) ids.push(pid); });
    });
    var photos = {};
    return openDB().catch(function(){ return null; }).then(function(db){
      var chain = Promise.resolve();
      ids.forEach(function(pid){
        chain = chain.then(function(){
          var legacy = null;
          try { legacy = localStorage.getItem(LSK + pid); } catch(e){}
          if (!db) { if (legacy) photos[pid] = legacy; return; }
          return readPhoto(db, pid).then(function(rec){
            var b = recBlob(rec);
            if (!b) { if (legacy) photos[pid] = legacy; return; }
            return blobToDataUrl(b).then(function(du){ photos[pid] = du; });
          }).catch(function(){ if (legacy) photos[pid] = legacy; });
        });
      });
      return chain;
    }).then(function(){
      var payload = { app: 'daftar', v: 1, exportedAt: new Date().toISOString(), notes: notes, photos: photos };
      var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var name = 'daftar-' + stamp() + '.json';
      var file = null;
      try { file = new File([blob], name, { type: 'application/json' }); } catch(e){ file = null; }
      last = { url: url, name: name };
      return { empty: false, notes: notes.length, photos: Object.keys(photos).length, name: name, url: url, file: file, blob: blob };
    });
  }

  root.iaBackup = { exportAll: exportAll, deliver: deliver, openLast: openLast, loadNotes: loadNotes };
})(typeof window !== 'undefined' ? window : globalThis);
