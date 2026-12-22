/* IA — تصنيف أخطاء الشبكة: كل سبب وله رسالته
   الدرج كان بيقول «يمكن النت واقع» على كل حاجة، حتى لما الطلب رجع 401 (رفض)
   أو السيرفر اتأخر. هنا بنفرّق بين الأنواع، والرسالة بتقول السبب الحقيقي. */
(function(root){
  function kind(err){
    if (!err) return 'unknown';
    if (err.kind) return err.kind;
    if (err.name === 'AbortError') return 'timeout';
    if (err.status === 401 || err.status === 403) return 'unauthorized';
    if (err.status === 429) return 'busy';
    if (typeof err.status === 'number' && err.status >= 500) return 'server';
    if (typeof err.status === 'number' && err.status > 0) return 'rejected';
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return 'offline';
    if (err.name === 'TypeError') return 'network';
    return 'unknown';
  }

  var MSG = {
    unauthorized: {
      title: 'السجل بيتفتح من الأجهزة اللي فعّلت الإشعارات',
      body: 'فعّل الإشعارات من الصفحة الرئيسية مرة واحدة، وبعدها السجل يفتح هنا.',
      action: 'activate'
    },
    offline: {
      title: 'النت واقف على الجهاز ده',
      body: 'الطلب أصلًا مخرجش من التليفون. اتأكد من الاتصال وجرّب تاني.',
      action: 'retry'
    },
    network: {
      title: 'الطلب مخرجش من التليفون',
      body: 'الاتصال اتقطع قبل ما الطلب يوصل للسيرفر. جرّب تاني.',
      action: 'retry'
    },
    timeout: {
      title: 'السيرفر اتأخر في الرد',
      body: 'الطلب راح ومجاش رد في الوقت المسموح. جرّب تاني بعد لحظة.',
      action: 'retry'
    },
    server: {
      title: 'سيرفر الإشعارات بيرفض الطلبات دلوقتي',
      body: 'المشكلة في السيرفر مش في تليفونك. جرّب تاني بعد شوية.',
      action: 'retry'
    },
    busy: {
      title: 'طلبات كتير على السجل',
      body: 'استنى شوية صغيرة وجرّب تاني.',
      action: 'retry'
    },
    rejected: {
      title: 'السيرفر رفض الطلب',
      body: 'الطلب وصل والسيرفر رفضه. جرّب تاني.',
      action: 'retry'
    },
    unknown: {
      title: 'مش قادر أجيب الإشعارات',
      body: 'حصل خطأ مش معروف. جرّب تاني.',
      action: 'retry'
    }
  };

  function message(k){
    var m = MSG[k] || MSG.unknown;
    return { kind: MSG[k] ? k : 'unknown', title: m.title, body: m.body, action: m.action };
  }

  root.iaNet = { kind: kind, message: message, kinds: Object.keys(MSG) };
})(typeof window !== 'undefined' ? window : globalThis);
