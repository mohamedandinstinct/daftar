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
      title: 'The log opens on devices with notifications on',
      body: 'Turn on notifications from the home screen once, then this log opens here.',
      action: 'activate'
    },
    offline: {
      title: 'No internet on this device',
      body: 'The request never left your phone. Check your connection and try again.',
      action: 'retry'
    },
    network: {
      title: 'Request did not leave your phone',
      body: 'The connection dropped before the request reached the server. Try again.',
      action: 'retry'
    },
    timeout: {
      title: 'Server took too long to answer',
      body: 'No answer in time. Try again in a moment.',
      action: 'retry'
    },
    server: {
      title: 'The notification server is rejecting requests',
      body: 'The problem is on the server, not your phone. Try again shortly.',
      action: 'retry'
    },
    busy: {
      title: 'Too many requests',
      body: 'Wait a little and try again.',
      action: 'retry'
    },
    rejected: {
      title: 'Server rejected the request',
      body: 'The request arrived and the server refused it. Try again.',
      action: 'retry'
    },
    unknown: {
      title: 'Could not load notifications',
      body: 'Something unknown went wrong. Try again.',
      action: 'retry'
    }
  };

  function message(k){
    var m = MSG[k] || MSG.unknown;
    return { kind: MSG[k] ? k : 'unknown', title: m.title, body: m.body, action: m.action };
  }

  root.iaNet = { kind: kind, message: message, kinds: Object.keys(MSG) };
})(typeof window !== 'undefined' ? window : globalThis);
