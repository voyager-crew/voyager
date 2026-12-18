// One document_start hook for Gemini history, usage and optional completion
// notifications. Keep request data private to this closure. Replay uses the
// original fetch captured by usage-observer.js before this script runs.
(function () {
  if (window.__gvHistoryObserverInstalled) return;
  window.__gvHistoryObserverInstalled = true;

  // A page surviving an extension update may still be running an older observer.
  // Keep this in sync with core/gemini/historyObserverMarker.ts.
  function markInstalled() {
    document.documentElement?.setAttribute('data-gv-history-observer', '3');
  }
  // WebKit may start the script before <html> exists. Only the diagnostic
  // marker can wait. The hooks must precede the page's first fetch.
  if (document.documentElement) markInstalled();
  else document.addEventListener('DOMContentLoaded', markInstalled, { once: true });

  var HISTORY_SOURCE = 'gv-history-observer';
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
      window.postMessage({ source: HISTORY_SOURCE, type: type, payload: payload }, location.origin);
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

  function onUsagePath() {
    return /^\/(?:u\/\d+\/)?usage(?:\/|$)/.test(location.pathname);
  }

  function usageSource() {
    var sourcePath = location.pathname;
    var account = sourcePath.match(/^\/u\/(\d+)(?:\/|$)/);
    return {
      accountKey: account ? 'u/' + account[1] : 'default',
      sourcePath: sourcePath,
      sourceStartedAt: Date.now(),
    };
  }

  // Gemini's processSession channel streams every reply over one long-lived GET,
  // so no request ends with a reply. A prompt is the one large forward POST
  // (about 2.5k chars; session opens and acks stay under 100), so usage is
  // refreshed from the send instead of the reply's end.
  var SESSION_PROMPT_MIN_CHARS = 1000;

  function isSessionPromptSend(method, url, body) {
    return (
      String(method || '').toUpperCase() === 'POST' &&
      String(url || '').indexOf('/v1/processSession') > -1 &&
      typeof body === 'string' &&
      body.length >= SESSION_PROMPT_MIN_CHARS
    );
  }

  function rpcOf(url) {
    var m = String(url).match(/rpcids=([^&]+)/);
    try {
      return m ? decodeURIComponent(m[1]) : '';
    } catch {
      return '';
    }
  }

  /** Pull the inner [rpcid, args, null, "generic"] tuple out of an f.req body. */
  function parseReqTuple(body) {
    try {
      if (typeof body === 'string') {
        var m = body.match(/f\.req=([^&]*)/);
        if (m) {
          var arr = JSON.parse(decodeURIComponent(m[1]));
          return arr && arr[0] && arr[0][0] ? arr[0][0] : null;
        }
      }
    } catch (e) {}
    return null;
  }

  function postUsage(type, payload) {
    try {
      window.postMessage(
        { source: 'gv-usage-observer', type: type, payload: payload },
        location.origin,
      );
    } catch (e) {}
  }

  function captureUsage(url, reqBody, respText, source) {
    // A response that outlives an account or route change cannot belong to the new usage page.
    if (location.pathname !== source.sourcePath) return;
    if (!onUsagePath()) return;
    if (String(url).indexOf('batchexecute') < 0) return;
    var tuple = parseReqTuple(reqBody);
    postUsage('capture', {
      rpcid: rpcOf(url),
      args: tuple ? tuple[1] : null,
      body: typeof respText === 'string' ? respText : '',
      accountKey: source.accountKey,
      sourcePath: source.sourcePath,
      sourceStartedAt: source.sourceStartedAt,
    });
  }

  function notifyGenComplete() {
    postUsage('generation-complete', {});
  }

  const NOTIFICATION_SOURCE = 'gemini-voyager-response-complete-observer';
  const STOP_RESPONSE_SELECTOR = [
    'button[data-test-id="stop-button"]',
    'button[aria-label="Stop response"]',
    'button[aria-label="停止回答"]',
    'button[aria-label="停止回复"]',
  ].join(', ');
  const activeRequests = new Map();
  let nextRequestId = 1;

  document.addEventListener(
    'click',
    function (event) {
      if (
        !activeRequests.size ||
        !(event.target instanceof Element) ||
        !event.target.closest(STOP_RESPONSE_SELECTOR)
      )
        return;
      // Gemini can acknowledge Stop by ending a 200 stream instead of aborting the transport.
      for (const requestId of activeRequests.keys()) activeRequests.set(requestId, true);
    },
    true,
  );

  function getUrl(input) {
    try {
      return new URL(
        typeof input === 'string' || input instanceof URL ? input : input.url,
        location.href,
      );
    } catch {
      return null;
    }
  }

  function getBodyText(init) {
    try {
      const body = init && init.body;
      if (typeof body === 'string') return body;
      if (body instanceof URLSearchParams) return body.toString();
    } catch {}
    return '';
  }

  function postNotification(type, payload) {
    try {
      window.postMessage({ source: NOTIFICATION_SOURCE, type, payload }, window.location.origin);
    } catch {}
  }

  // 仅作否决，未经实测，失效时退回 DOM。Never search prompt/answer text for ids.
  function requestIdentity(bodyText) {
    try {
      const outer = JSON.parse(new URLSearchParams(bodyText).get('f.req'));
      const inner = JSON.parse(outer[1]);
      const prompt = inner[0][0];
      return typeof prompt === 'string' ? { prompt } : {};
    } catch {
      return {};
    }
  }

  function responseConversationId(text) {
    let found = null;
    for (const line of String(text || '').split('\n')) {
      if (!line.trimStart().startsWith('[[')) continue;
      try {
        const rows = JSON.parse(line);
        for (const row of rows) {
          if (row[0] !== 'wrb.fr' || typeof row[2] !== 'string') continue;
          const payload = JSON.parse(row[2]);
          const id = payload?.[1]?.[0];
          if (typeof id !== 'string' || !/^c_[a-f0-9]{16}$/.test(id)) continue;
          if (found && found !== id.slice(2)) return null;
          found = id.slice(2);
        }
      } catch {
        /* Unknown frames provide no veto; DOM remains authoritative. */
      }
    }
    return found;
  }

  function errorOutcome(error) {
    return error?.name === 'AbortError' ? 'cancelled' : 'failed';
  }

  function postComplete(requestId, url, startedAt, outcome, responseText) {
    if (!activeRequests.has(requestId)) return;
    if (activeRequests.get(requestId)) outcome = 'cancelled';
    activeRequests.delete(requestId);
    const duration = Date.now() - startedAt;
    postNotification('request-complete', {
      requestId,
      url,
      duration,
      outcome,
      // A fast successful generation is still a completed answer; elapsed time is not evidence.
      shouldNotify: outcome === 'success',
      conversationId: responseConversationId(responseText),
    });
  }

  // gemini-session-channel.js runs first and leaves its factory here.
  const createSessionChannel = window.__gvSessionChannel;
  delete window.__gvSessionChannel;
  const observeSessionChannel =
    typeof createSessionChannel === 'function'
      ? createSessionChannel({
          enabled: () => window.__gvResponseCompleteObserverInstalled === true,
          start(payload) {
            const requestId = nextRequestId++;
            activeRequests.set(requestId, false);
            postNotification('request-start', { requestId, ...payload });
            return requestId;
          },
          finish: postComplete,
        })
      : function () {
          return function () {};
        };

  // If usage is the only consumer, discard chunks as they arrive rather
  // than retaining a second full copy of a long reply in an ArrayBuffer.
  async function drain(response) {
    if (!response.body?.getReader) return response.arrayBuffer();
    const reader = response.body.getReader();
    try {
      while (!(await reader.read()).done) {
        // Only the end of the stream matters.
      }
    } finally {
      reader.releaseLock();
    }
  }

  function observe(target, body, method) {
    if (!target) return null;
    const url = target.href;
    if (isBatchExecute(url)) {
      const request = isHistoryRequest(url) ? beginHistoryRequest(url) : null;
      const source = onUsagePath() ? usageSource() : null;
      function end() {
        if (request) post('request', { phase: 'end' });
      }
      return {
        end,
        rejected: end,
        receive(read) {
          countRpcResponse(url);
          const generation = request && claimResponseRead();
          if (generation === null && !source) return end();
          read((text) => {
            end();
            if (generation !== null) capture(request, text, generation);
            if (source) captureUsage(url, body, text, source);
          }, end);
        },
      };
    }

    // A copy RPC may mention generation in its payload. Handle all batches above.
    const usage =
      /streamgenerate|bardfrontendservice|assistant\.lamda/i.test(url) ||
      /bardfrontendservice|assistant\.lamda/i.test(body);
    const notify =
      window.__gvResponseCompleteObserverInstalled === true &&
      (target.hostname === 'gemini.google.com' ||
        target.hostname.endsWith('.gemini.google.com') ||
        target.hostname === 'business.gemini.google') &&
      (usage || /generatecontent/i.test(url) || /generatecontent/i.test(body));
    if (!usage && !notify) {
      if (isSessionPromptSend(method, url, body)) notifyGenComplete();
      return null;
    }
    const requestId = nextRequestId++;
    const startedAt = Date.now();
    if (notify) {
      activeRequests.set(requestId, false);
      postNotification('request-start', {
        requestId,
        url,
        pageUrl: location.href,
        ...requestIdentity(body),
      });
    }
    function complete(outcome, text) {
      if (usage) notifyGenComplete();
      if (notify) postComplete(requestId, url, startedAt, outcome, text);
    }

    return {
      generation: true,
      notify,
      end: complete,
      rejected(error) {
        if (notify) postComplete(requestId, url, startedAt, errorOutcome(error));
      },
      receive(read) {
        read(
          (text) => complete('success', text),
          (error) => complete(errorOutcome(error)),
        );
      },
    };
  }

  // Returning a chained promise breaks Angular change detection. Attach our
  // handlers before the caller consumes the stream and return its own promise.
  if (typeof window.fetch === 'function') {
    const fetch = window.fetch;
    window.fetch = function (input, init) {
      const watch = observe(getUrl(input), getBodyText(init));
      let promise;
      try {
        promise = fetch.apply(this, arguments);
      } catch (error) {
        watch?.rejected(error);
        throw error;
      }
      if (watch)
        promise.then(
          (response) => {
            if (watch.notify && (!response?.ok || !response.body)) {
              watch.end('failed');
              return;
            }
            watch.receive((receive, fail) => {
              try {
                const copy = response.clone();
                // Usage alone only cares when the stream ends. If notifications
                // also need the text, their single read serves both consumers.
                const result = watch.generation && !watch.notify ? drain(copy) : copy.text();
                result.then(receive, fail);
              } catch (error) {
                fail(error);
              }
            });
          },
          (error) => watch.rejected(error),
        );
      return promise;
    };
  }

  if (typeof window.XMLHttpRequest === 'function') {
    const Original = window.XMLHttpRequest;
    window.XMLHttpRequest = function () {
      const xhr = new Original();
      const open = xhr.open;
      const send = xhr.send;
      let method, url;
      xhr.open = function (verb, target) {
        method = verb;
        url = getUrl(target);
        return open.apply(xhr, arguments);
      };
      xhr.send = function (body) {
        const sessionSendThrew = observeSessionChannel(xhr, url, method, body);
        try {
          return sendObserved.apply(this, arguments);
        } catch (error) {
          sessionSendThrew();
          throw error;
        }
      };
      function sendObserved(body) {
        const watch = observe(url, typeof body === 'string' ? body : '', method);
        if (!watch) return send.apply(xhr, arguments);
        let finished = false;
        let aborted = false;
        function abort() {
          aborted = true;
        }
        function finish(outcome) {
          if (finished) return;
          finished = true;
          xhr.removeEventListener?.('abort', abort);
          xhr.removeEventListener?.('load', load);
          xhr.removeEventListener?.('loadend', done);
          if (outcome) return watch.end(outcome);
          watch.receive((receive, fail) => {
            let text;
            try {
              if (!watch.generation && xhr.responseType && xhr.responseType !== 'text')
                return fail();
              if (!watch.generation || watch.notify) text = xhr.responseText;
            } catch {
              // Completion does not require the optional text hint.
              if (!watch.generation) return fail();
            }
            receive(text);
          });
        }
        function load() {
          finish();
        }
        function done() {
          if (aborted) return finish('cancelled');
          if (watch.generation && xhr.status >= 200 && xhr.status < 300) return finish();
          finish('failed');
        }
        if (!watch.generation) xhr.addEventListener('load', load);
        if (watch.notify) xhr.addEventListener('abort', abort);
        xhr.addEventListener('loadend', done);
        try {
          return send.apply(xhr, arguments);
        } catch (error) {
          finish(errorOutcome(error));
          throw error;
        }
      }
      return xhr;
    };
    Object.setPrototypeOf(window.XMLHttpRequest, Original);
    window.XMLHttpRequest.prototype = Original.prototype;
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
