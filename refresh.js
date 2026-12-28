/* IA — قرار التحديث كدالة صافية (زي gestures.js):
   إمتى السحب يبقى تحديث، إمتى السيرفر عنده نسخة أحدث، وإيه السبب الحقيقي للفشل.
   app.js بيستخدمها، والاختبارات بتجرّبها لوحدها من غير DOM. */
(function(root){
  if (root.iaRefreshCore) return;

  var THRESH = 72;   // أقل مسافة تحت اللي تعتبر «سيب عشان تحدّث»

  /* السحب يبقى تحديث بس لو: من أول الصفحة، ومش جوه حاجة بتسكرول، ولفوق */
  function pull(input){
    var i = input || {};
    var dy = Number(i.dy) || 0;
    if (i.inScroller) return 'ignore';
    if (!i.atTop) return 'ignore';
    if (dy <= 0) return 'none';
    return dy >= (Number(i.threshold) || THRESH) ? 'ready' : 'pulling';
  }

  /* Real ordering: the id is YYYY-MM-DDTHHMM. What used to be here (any difference in text
     reads as newer) is what broke it: every game deploy moved cache while the app did not, so
     every pull or tap claimed an update and reloaded, and "you are on the latest version" was
     unreachable. An id that is not in that shape is unknown, and unknown means NO update. */
  function order(id){
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})$/.exec(String(id == null ? '' : id));
    if (!m) return null;
    return (+m[1]) * 1e8 + (+m[2]) * 1e6 + (+m[3]) * 1e4 + (+m[4]) * 1e2 + (+m[5]);
  }
  function isNewer(local, remote){
    var a = order(local), b = order(remote);
    if (a === null || b === null) return false;
    return b > a;
  }

  /* السبب الحقيقي: النت واقف ≠ السيرفر مش بيرد ≠ السيرفر رفض */
  var CAUSE = {
    offline: 'No internet on your phone',
    network: 'Request did not leave your phone',
    timeout: 'The server is not answering',
    server: 'The server is refusing right now',
    busy: 'Too many requests on the server',
    rejected: 'Server rejected the request',
    unknown: 'Unknown reason'
  };
  function cause(kind){ return CAUSE[kind] || CAUSE.unknown; }

  /* حالات المؤشر: idle → working → ok | current | fail → idle */
  function reduce(state, event){
    var e = event || {};
    if (e.type === 'start') return 'working';
    if (e.type === 'newer') return 'ok';
    if (e.type === 'same') return 'current';
    if (e.type === 'error') return 'fail';
    if (e.type === 'rest') return 'idle';
    return state;
  }

  root.iaRefreshCore = {
    THRESH: THRESH, pull: pull, isNewer: isNewer,
    cause: cause, reduce: reduce, causes: Object.keys(CAUSE)
  };
})(typeof window !== 'undefined' ? window : globalThis);
