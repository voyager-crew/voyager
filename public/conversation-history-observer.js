/**
 * Conversation History Observer — injected into the MAIN world at
 * document_start (via usageObserverLoader) so it can hook the network BEFORE
 * Gemini bootstraps and fires the conversation-load RPC.
 *
 * Gemini loads a conversation's messages through a `batchexecute` RPC
 * (rpcid `hNvQHb`) whose payload carries a server-side `[seconds, nanos]`
 * timestamp and stable response id for every turn. Captures stay buffered only until the isolated
 * content script acknowledges them; SPA navigation therefore never replays
 * already-parsed multi-megabyte responses.
 *
 * The observer starts in an `unknown` state until the document_start loader
 * confirms that the isolated-world parser is ready. It preserves only a small
 * bounded set of responses during that short race so eager conversation-load
 * RPCs are not lost.
 *
 * The fetch wrapper deliberately returns the original promise. Making it an
 * async wrapper breaks Angular's zone.js change detection (see
 * public/fetchInterceptor.js).
 *
 * Every history request also posts a small `request` start/end message, whatever
 * the capture state: export preloading waits on it instead of guessing from time
 * whether an older page is still on its way.
 *
 * For the site check's diagnostics it also counts every `batchexecute`
 * response by rpcid name (Google's RPC method names, never a URL, body or
 * parameter value) and posts the running totals as `rpc-stats`. Counting is
 * passive: it reads the request URL already in hand and sends no request.
 */
(function () {
  if (window.__gvHistoryObserverInstalled) return;
  window.__gvHistoryObserverInstalled = true;

  // A page surviving an extension update may still be running an older observer.
  // Keep this in sync with core/gemini/historyObserverMarker.ts.
  try {
    document.documentElement.setAttribute('data-gv-history-observer', '3');
  } catch (e) {}

  var SRC = 'gv-history-observer';
  var CMD = 'gv-history-observer-cmd';
  var MAX_BUFFER_COUNT = 4;
  var MAX_CAPTURE_BYTES = 16 * 1024 * 1024;
  var MAX_BUFFER_BYTES = 24 * 1024 * 1024;
  var observerId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  var sequence = 0;
  var state = 'unknown';
  var readGeneration = 0;
  var unknownReadClaimed = false;
  var bufferedBytes = 0;
  var buffer = [];
  var RPC_NAME = /^[A-Za-z0-9_]{1,24}$/;
  var MAX_RPC_NAMES = 16;
  var rpcResponses = 0;
  var rpcCaptured = 0;
  var rpcNames = [];
  var rpcCounts = [];

  function isHistoryRequest(url) {
    var s = String(url || '');
    return s.indexOf('batchexecute') > -1 && s.indexOf('hNvQHb') > -1;
  }

  function post(type, payload) {
    try {
      window.postMessage({ source: SRC, type: type, payload: payload }, location.origin);
    } catch (e) {}
  }

  function isBatchExecute(url) {
    return String(url || '').indexOf('batchexecute') > -1;
  }

  function postRpcStats() {
    var names = [];
    for (var i = 0; i < rpcNames.length; i++) names.push([rpcNames[i], rpcCounts[i]]);
    post('rpc-stats', {
      responses: rpcResponses,
      captured: rpcCaptured,
      rpcids: names,
    });
  }

  function countName(name) {
    var index = rpcNames.indexOf(name);
    if (index < 0 && rpcNames.length >= MAX_RPC_NAMES) index = rpcNames.indexOf('other');
    if (index < 0) {
      rpcNames.push(rpcNames.length >= MAX_RPC_NAMES - 1 ? 'other' : name);
      rpcCounts.push(0);
      index = rpcNames.length - 1;
    }
    rpcCounts[index]++;
  }

  // One response arrived: count it under each rpcid its URL names, by name only.
  function countRpcResponse(url) {
    rpcResponses++;
    var match = /[?&]rpcids=([^&#]*)/.exec(String(url || ''));
    var raw = '';
    try {
      raw = match ? decodeURIComponent(match[1]) : '';
    } catch (e) {}
    var parts = raw ? raw.split(',') : [];
    if (parts.length === 0) countName('none');
    for (var i = 0; i < parts.length && i < 8; i++) {
      countName(RPC_NAME.test(parts[i]) ? parts[i] : 'invalid');
    }
    postRpcStats();
  }

  function estimateStringBytes(value) {
    return value.length * 2;
  }

  function removeAt(index) {
    var removed = buffer.splice(index, 1)[0];
    if (removed) bufferedBytes = Math.max(0, bufferedBytes - estimateStringBytes(removed.body));
  }

  function clearBuffer() {
    buffer.length = 0;
    bufferedBytes = 0;
  }

  function acknowledge(id) {
    if (typeof id !== 'string' || !id) return;
    for (var i = 0; i < buffer.length; i++) {
      if (buffer[i].id === id) {
        removeAt(i);
        return;
      }
    }
  }

  function claimResponseRead() {
    if (state === 'disabled') return null;
    if (state === 'unknown') {
      if (unknownReadClaimed) return null;
      unknownReadClaimed = true;
    }
    return readGeneration;
  }

  // A batch URL can omit /u/N. Keep the initiating page slot even if the
  // response body, or a buffered replay, arrives after account navigation.
  function beginHistoryRequest(url) {
    var match = /^\/u\/(\d+)\//.exec(location.pathname);
    post('request', { phase: 'start' });
    return { url: String(url), slot: match ? match[1] : null, startedAt: performance.now() };
  }

  function capture(request, body, generation) {
    if (generation !== readGeneration || state === 'disabled') return;
    if (typeof body !== 'string' || !body) return;

    var bytes = estimateStringBytes(body);
    if (bytes > MAX_CAPTURE_BYTES || bytes > MAX_BUFFER_BYTES) return;

    while (
      buffer.length > 0 &&
      (buffer.length >= MAX_BUFFER_COUNT || bufferedBytes + bytes > MAX_BUFFER_BYTES)
    ) {
      removeAt(0);
    }
    if (buffer.length >= MAX_BUFFER_COUNT || bufferedBytes + bytes > MAX_BUFFER_BYTES) return;

    var item = {
      id: observerId + ':' + String(++sequence),
      url: request.url,
      slot: request.slot,
      startedAt: request.startedAt,
      body: body,
    };
    buffer.push(item);
    bufferedBytes += bytes;
    rpcCaptured++;
    post('capture', item);
  }

  function configure(enabled) {
    if (enabled) {
      state = 'enabled';
      return;
    }

    state = 'disabled';
    readGeneration++;
    unknownReadClaimed = false;
    clearBuffer();
  }

  // Install the command bridge before network hooks so a fast setting read can
  // configure the observer as soon as the external script executes.
  function handleCommand(ev) {
    if (ev.source !== window || ev.origin !== location.origin) return;
    var d = ev.data;
    if (!d || d.source !== CMD) return;

    if (d.type === 'configure') {
      configure(!!(d.payload && d.payload.enabled));
      return;
    }
    if (d.type === 'ack') {
      acknowledge(d.payload && d.payload.id);
      return;
    }
    if (d.type === 'stats') {
      postRpcStats();
      return;
    }
    if (d.type === 'flush') {
      for (var i = 0; i < buffer.length; i++) {
        var item = buffer[i];
        post('capture', item);
      }
    }
  }
  window.addEventListener('message', handleCommand);

  // --- fetch hook (regular function — must not wrap the passthrough promise) ---
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch;
    window.fetch = function (input) {
      var url = typeof input === 'string' ? input : (input && (input.url || input.href)) || '';
      var p = origFetch.apply(this, arguments);
      if (isBatchExecute(url)) {
        p.then(
          function () {
            countRpcResponse(url);
          },
          function () {},
        );
      }
      if (isHistoryRequest(url)) {
        var request = beginHistoryRequest(url);
        var ended = false;
        var end = function () {
          if (ended) return;
          ended = true;
          post('request', { phase: 'end' });
        };
        p.then(function (r) {
          if (!r || typeof r.clone !== 'function') {
            end();
            return r;
          }
          var generation = claimResponseRead();
          if (generation === null) {
            end();
            return r;
          }
          try {
            // End only once the body has arrived: on a slow link it trails the headers by seconds.
            r.clone()
              .text()
              .then(function (t) {
                end();
                capture(request, t, generation);
              }, end);
          } catch (e) {
            end();
          }
          return r;
        }, end);
      }
      return p;
    };
  }

  // --- XHR hook ---
  if (typeof window.XMLHttpRequest === 'function') {
    var OrigXHR = window.XMLHttpRequest;
    window.XMLHttpRequest = function () {
      var xhr = new OrigXHR();
      var reqUrl = '';

      var origOpen = xhr.open;
      xhr.open = function (_method, url) {
        reqUrl = String(url || '');
        return origOpen.apply(xhr, arguments);
      };

      var origSend = xhr.send;
      xhr.send = function () {
        if (isBatchExecute(reqUrl)) {
          var countedUrl = reqUrl;
          xhr.addEventListener(
            'load',
            function () {
              countRpcResponse(countedUrl);
            },
            { once: true },
          );
        }
        if (isHistoryRequest(reqUrl)) {
          var request = beginHistoryRequest(reqUrl);
          xhr.addEventListener(
            'loadend',
            function () {
              post('request', { phase: 'end' });
            },
            { once: true },
          );
          xhr.addEventListener(
            'load',
            function () {
              try {
                if (xhr.responseType && xhr.responseType !== 'text') return;
                var generation = claimResponseRead();
                if (generation === null) return;
                capture(request, xhr.responseText, generation);
              } catch (e) {}
            },
            { once: true },
          );
        }
        return origSend.apply(xhr, arguments);
      };

      return xhr;
    };
    // Page code reads XMLHttpRequest.DONE and checks instanceof; keep the native constructor's statics and prototype.
    Object.setPrototypeOf(window.XMLHttpRequest, OrigXHR);
    window.XMLHttpRequest.prototype = OrigXHR.prototype;
  }

  window.addEventListener(
    'beforeunload',
    function () {
      window.removeEventListener('message', handleCommand);
      clearBuffer();
    },
    { once: true },
  );

  post('ready', { observerId: observerId });
})();
