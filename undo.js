/* IA — نافذة تراجع واحدة (زي «رجّع» في الرسايل)
   المسح بيتم على طول، والصور بتتشال من التخزين بعد ما النافذة تقفل.
   لو المستخدم مسح حاجة تانية، اللي قبلها بتتثبّت فورًا (نافذة واحدة بس). */
(function(root){
  var UNDO_MS = 30000;          // 30 ثانية: اللي بيبص بعيد بعد المسح بالغلط لسه يلحق يرجّع

  function createUndo(opts){
    opts = opts || {};
    var ms = typeof opts.ms === 'number' ? opts.ms : UNDO_MS;
    var setT = opts.setTimeout || function(fn, t){ return setTimeout(fn, t); };
    var clearT = opts.clearTimeout || function(id){ clearTimeout(id); };
    var pending = null;

    function commitPending(){
      if (!pending) return false;
      var p = pending;
      pending = null;
      clearT(p.timer);
      try { if (p.commit) p.commit(); } catch(e){}
      return true;
    }

    return {
      ms: ms,
      /* schedule({commit, revert}): بيحجز العملية. اللي قبلها بيتثبّت على طول. */
      schedule: function(handlers){
        commitPending();
        var p = { commit: handlers && handlers.commit, revert: handlers && handlers.revert, timer: 0 };
        pending = p;
        p.timer = setT(function(){ if (pending === p) commitPending(); }, ms);
        return true;
      },
      /* undo(): بيرجّع آخر حاجة اتأجلت، وبيرجّع false لو مفيش حاجة مستنية. */
      undo: function(){
        if (!pending) return false;
        var p = pending;
        pending = null;
        clearT(p.timer);
        try { if (p.revert) p.revert(); } catch(e){}
        return true;
      },
      /* commitNow(): بتثبّت المستني على طول (مثلًا لما الصفحة تتقفل). */
      commitNow: function(){ return commitPending(); },
      isPending: function(){ return !!pending; }
    };
  }

  root.iaUndo = { createUndo: createUndo, UNDO_MS: UNDO_MS };
})(typeof window !== 'undefined' ? window : globalThis);
