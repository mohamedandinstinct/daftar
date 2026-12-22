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

  /* نسخة السيرفر مختلفة عن اللي شغال = فيه جديد */
  function isNewer(local, remote){
    if (!remote) return false;
    return String(remote) !== String(local);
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
