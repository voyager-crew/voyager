// Keep the replay function independent of the page observer. Install it first
// so requests for a usage refresh never feed back into capture.
(function () {
  if (window.__gvUsageObserverInstalled) return;
  window.__gvUsageObserverInstalled = true;

  var SRC = 'gv-usage-observer';
  var CMD = 'gv-usage-observer-cmd';
  // Preserve the pristine fetch for replay so we never recurse through our hook.
  var origFetch = typeof window.fetch === 'function' ? window.fetch : null;

  function post(type, payload) {
    try {
      window.postMessage({ source: SRC, type: type, payload: payload }, location.origin);
    } catch (e) {}
  }

  // --- Replay: re-issue a known usage RPC with the page's own tokens ---
  window.addEventListener('message', function (ev) {
    if (ev.source !== window) return;
    var d = ev.data;
    if (!d || d.source !== CMD) return;
    if (d.type === 'ping') {
      post('ready', {});
      return;
    }
    if (d.type !== 'replay' || !d.payload) return;

    var id = d.payload.id;
    try {
      var wiz = window.WIZ_global_data || {};
      var at = wiz.SNlM0e,
        bl = wiz.cfb2h,
        fsid = wiz.FdrFJe;
      if (!at || !origFetch) {
        post('replay-result', { id: id, error: 'no-token' });
        return;
      }
      var rpcid = d.payload.rpcid;
      var args = d.payload.args;
      var requestedSourcePath =
        typeof d.payload.sourcePath === 'string' && d.payload.sourcePath
          ? d.payload.sourcePath
          : location.pathname || '/usage';
      var freq = JSON.stringify([[[rpcid, args, null, 'generic']]]);
      var reqBody = 'f.req=' + encodeURIComponent(freq) + '&at=' + encodeURIComponent(at) + '&';
      var reqid = 100000 + (Math.floor(performance.now()) % 800000);

      var match = requestedSourcePath.match(/^\/u\/\d+(?=\/|$)/);
      var accountPrefix = match ? match[0] : '';
      // The replayed RPC originates from Gemini's usage surface even while the
      // user stays on a conversation. Some backend variants reject or return a
      // non-usage payload when this is mislabeled as `/app`.
      var sourcePath = accountPrefix + '/usage';
      var url =
        location.origin +
        accountPrefix +
        '/_/BardChatUi/data/batchexecute?rpcids=' +
        encodeURIComponent(rpcid) +
        '&source-path=' +
        encodeURIComponent(sourcePath) +
        '&bl=' +
        encodeURIComponent(bl || '') +
        '&f.sid=' +
        encodeURIComponent(fsid || '') +
        '&hl=en&_reqid=' +
        reqid +
        '&rt=c';
      origFetch
        .call(window, url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: reqBody,
          credentials: 'include',
        })
        .then(function (r) {
          return r.text();
        })
        .then(function (t) {
          post('replay-result', { id: id, body: t });
        })
        .catch(function (e) {
          post('replay-result', { id: id, error: String(e) });
        });
    } catch (e) {
      post('replay-result', { id: id, error: String(e) });
    }
  });

  post('ready', {});
})();
