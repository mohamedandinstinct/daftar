/* IA — قرار الإيماءة الأفقية (سحب يمين/شمال) كدالة صافية.
   shell.js بيستخدمها، والاختبارات بتجرّبها لوحدها من غير DOM.
   RTL: السحب يمين = رجوع/اقفل، والسحب شمال = اختيارات (أو الإشعارات من الرئيسية). */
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

    if (dx > 0) {                                  // سحب يمين
      if (i.sheetOpen) return 'close-sheet';
      if (i.panelOpen) return 'close-panel';
      if (i.viewerOpen) return 'close-viewer';
      if (i.isHome) return 'none';
      return 'back';
    }
    // سحب شمال
    if (i.sheetOpen || i.panelOpen) return 'none';
    if (i.isHome) return 'open-panel';
    return 'open-sheet';
  }

  globalThis.iaGestures = { decide: decide, MIN: MIN, SLOPE: SLOPE, MAX_MS: MAX_MS };
})();
