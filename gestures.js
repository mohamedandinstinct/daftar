/* IA — قرار الإيماءة الأفقية (سحب يمين/شمال) كدالة صافية.
   shell.js بيستخدمها، والاختبارات بتجرّبها لوحدها من غير DOM.
   السحب من الشمال لليمين = رجوع/اقفل (زي iOS).
   السحب من اليمين للشمال = يفتح درج الإشعارات (بدل الشد لتحت — طلب محمد 24/12). */
(function(){
  if (globalThis.iaGestures) return;

  var MIN = 64;        // أقل مسافة أفقية
  var SLOPE = 1.6;     // لازم تكون أفقية أكتر من كده بالنسبة للراسي
  var MAX_MS = 900;    // السحب البطيء مش إيماءة

  // input: { dx, dy, ms, panelOpen, sheetOpen, viewerOpen, isHome }
  function decide(input){
    var i = input || {};
    var dx = Number(i.dx) || 0;
    var dy = Number(i.dy) || 0;
    var ms = Number(i.ms) || 0;
    if (Math.abs(dx) < MIN) return 'none';
    if (Math.abs(dx) < Math.abs(dy) * SLOPE) return 'none';
    if (ms > MAX_MS) return 'none';

    if (dx > 0) {                                  // من الشمال لليمين = رجوع/اقفل
      if (i.sheetOpen) return 'close-sheet';
      if (i.panelOpen) return 'close-panel';
      if (i.viewerOpen) return 'close-viewer';
      if (i.isHome) return 'none';
      return 'back';
    }
    // من اليمين للشمال = درج الإشعارات، ولو فيه حاجة مفتوحة خلاص مفيش حاجة تتعمل
    if (i.panelOpen || i.sheetOpen || i.viewerOpen) return 'none';
    return 'open-panel';
  }

  globalThis.iaGestures = { decide: decide, MIN: MIN, SLOPE: SLOPE, MAX_MS: MAX_MS };
})();
