// Gemini's processSession channel (a WebChannel over XHR) opens one session per
// turn: the composer opens it, a forward POST carries the turn, the reply streams
// over a backchannel GET, and the page then aborts that GET and terminates the
// session. A turn starts with its POST and ends with its session's backchannel.
// gemini-network-observer.js runs next, takes this factory and removes it.
(function () {
  if (typeof window.__gvSessionChannel === 'function') return;

  const RECONNECT_GRACE_MS = 3000;

  function isSessionChannel(target) {
    return (
      !!target &&
      target.pathname === '/v1/processSession' &&
      /^geminiweb-pa\.(?:[a-z0-9-]+\.)*google(?:apis)?\.com$/.test(target.hostname)
    );
  }

  function isNotificationPage() {
    const host = location.hostname;
    return (
      host === 'gemini.google.com' ||
      host.endsWith('.gemini.google.com') ||
      host === 'business.gemini.google'
    );
  }

  // Up to 10 bytes: 64-bit fields such as timestamps and negative ints use them all.
  function readVarint(bytes, pos, end) {
    let value = 0;
    for (let shift = 0; pos < end && shift < 70; shift += 7) {
      const byte = bytes[pos++];
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return [value, pos];
    }
    return null;
  }

  /** Length-delimited fields of one protobuf message, or null when it is not one. */
  function protoFields(bytes, start, end) {
    const fields = [];
    let pos = start;
    while (pos < end) {
      const tag = readVarint(bytes, pos, end);
      if (!tag) return null;
      pos = tag[1];
      const wire = tag[0] % 8;
      if (wire === 0) {
        const value = readVarint(bytes, pos, end);
        if (!value) return null;
        pos = value[1];
      } else if (wire === 1) pos += 8;
      else if (wire === 5) pos += 4;
      else if (wire === 2) {
        const length = readVarint(bytes, pos, end);
        if (!length || length[1] + length[0] > end) return null;
        fields.push({
          field: Math.floor(tag[0] / 8),
          start: length[1],
          end: length[1] + length[0],
        });
        pos = length[1] + length[0];
      } else return null;
    }
    return pos === end ? fields : null;
  }

  function protoField(bytes, parent, field) {
    const fields = parent && protoFields(bytes, parent.start, parent.end);
    return (fields && fields.find((entry) => entry.field === field)) || null;
  }

  /** One map entry: null unless it is a turn (top-level field 2); its text is field 9, then 1. */
  function entryIdentity(value) {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const turn = protoField(bytes, { start: 0, end: bytes.length }, 2);
    if (!turn) return null;
    const text = protoField(bytes, protoField(bytes, turn, 9), 1);
    if (!text) return {};
    try {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      return { prompt: decoder.decode(bytes.subarray(text.start, text.end)) };
    } catch {
      return {};
    }
  }

  /**
   * The turn a forward map carries, with its text when the shape matches; null
   * when no entry is a turn. 仅作否决，失效时退回 DOM。
   */
  function turnIdentity(bodyText) {
    let params;
    try {
      params = new URLSearchParams(bodyText);
    } catch {
      return null;
    }
    for (const [key, value] of params) {
      if (!/^req\d+___data__$/.test(key)) continue;
      try {
        const identity = entryIdentity(value);
        if (identity) return identity;
      } catch {
        // One undecodable entry must not hide a turn in the next.
      }
    }
    return null;
  }

  /**
   * Watch one XHR to its end, once: `ok` means it saw a 2xx response, which an
   * abort would otherwise erase. Returns a function that ends it as failed, for a
   * send that throws before any event.
   */
  function watchRequest(xhr, onEnd) {
    let finished = false;
    let aborted = false;
    let loaded = false;
    let ok = false;
    function note() {
      if (xhr.status >= 200 && xhr.status < 300) ok = true;
    }
    function abort() {
      aborted = true;
    }
    function load() {
      loaded = true;
      note();
    }
    const listeners = [
      ['readystatechange', note],
      ['progress', note],
      ['abort', abort],
      ['load', load],
      ['loadend', end],
    ];
    function end(result) {
      if (finished) return;
      finished = true;
      for (const [type, listener] of listeners) xhr.removeEventListener?.(type, listener);
      onEnd(
        result && result.thrown
          ? { aborted: false, loaded: false, ok: false }
          : { aborted, loaded, ok },
      );
    }
    for (const [type, listener] of listeners) xhr.addEventListener(type, listener);
    return function () {
      end({ thrown: true });
    };
  }

  /**
   * `enabled()` says whether notifications listen; `start(payload)` posts a
   * request start and returns its id; `finish(id, url, startedAt, outcome, text)`
   * posts its completion. Every started turn is finished.
   */
  function createSessionChannel(hooks) {
    const turns = new Map();
    const channels = new Map();

    function finishTurn(sid, turn, outcome) {
      if (turns.get(sid) !== turn) return;
      clearTimeout(turn.timer);
      turns.delete(sid);
      hooks.finish(turn.requestId, turn.url, turn.startedAt, outcome, '');
    }

    // Decide once no turn message or backchannel is in flight, after a grace for a
    // retry or a recycled backchannel. Only a delivered turn whose backchannel had a
    // 2xx response and then closed or was closed by the page counts as answered.
    function settle(sid) {
      const turn = turns.get(sid);
      if (!turn) return;
      clearTimeout(turn.timer);
      turn.timer = undefined;
      if (turn.forwards > 0 || channels.get(sid)) return;
      const end = turn.end;
      const answered = turn.delivered && !!end && end.ok && (end.aborted || end.loaded);
      turn.timer = setTimeout(function () {
        if (!turn.forwards && !channels.get(sid))
          finishTurn(sid, turn, answered ? 'success' : 'failed');
      }, RECONNECT_GRACE_MS);
    }

    function watchForward(xhr, target, body) {
      const sid = target.searchParams.get('SID');
      if (!sid) return null;
      let turn = turns.get(sid);
      if (!turn && (!hooks.enabled() || !isNotificationPage())) return null;
      const identity = turnIdentity(body);
      if (!identity) return null;
      if (!turn) {
        // The session URL carries channel and auth parameters; the path alone names it.
        const url = target.origin + target.pathname;
        const startedAt = Date.now();
        const requestId = hooks.start({ url, pageUrl: location.href, ...identity });
        turn = { requestId, url, startedAt, timer: undefined, forwards: 0, delivered: false };
        turns.set(sid, turn);
      }
      // A later turn message on the same session is a retry or a control of this turn.
      turn.forwards++;
      clearTimeout(turn.timer);
      return watchRequest(xhr, function (result) {
        if (turns.get(sid) !== turn) return;
        turn.forwards--;
        if (result.loaded && result.ok) turn.delivered = true;
        settle(sid);
      });
    }

    function watchBackchannel(xhr, target) {
      const sid = target.searchParams.get('SID');
      if (!sid) return null;
      channels.set(sid, (channels.get(sid) || 0) + 1);
      clearTimeout(turns.get(sid)?.timer);
      return watchRequest(xhr, function (result) {
        const open = (channels.get(sid) || 1) - 1;
        if (open > 0) channels.set(sid, open);
        else channels.delete(sid);
        const turn = turns.get(sid);
        if (!turn) return;
        turn.end = result;
        settle(sid);
      });
    }

    /** Returns a callback for a send that throws, so nothing stays counted as in flight. */
    return function observeSessionChannel(xhr, target, method, body) {
      let thrown = null;
      try {
        if (isSessionChannel(target)) {
          const verb = String(method || '').toUpperCase();
          if (verb === 'GET') thrown = watchBackchannel(xhr, target);
          else if (verb === 'POST' && typeof body === 'string')
            thrown = watchForward(xhr, target, body);
        }
      } catch {}
      return thrown || function () {};
    };
  }

  Object.defineProperty(window, '__gvSessionChannel', {
    value: createSessionChannel,
    configurable: true,
    writable: true,
  });
})();
