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
      /^geminiweb-pa\.[a-z0-9.-]*\.google(?:apis)?\.com$/.test(target.hostname)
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

  function readVarint(bytes, pos) {
    let value = 0;
    for (let shift = 0; pos < bytes.length && shift < 35; shift += 7) {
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
      const tag = readVarint(bytes, pos);
      if (!tag) return null;
      pos = tag[1];
      const wire = tag[0] % 8;
      if (wire === 0) {
        const value = readVarint(bytes, pos);
        if (!value) return null;
        pos = value[1];
      } else if (wire === 1) pos += 8;
      else if (wire === 5) pos += 4;
      else if (wire === 2) {
        const length = readVarint(bytes, pos);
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

  /**
   * A forward map whose message is a turn (top-level field 2), with its text
   * (field 9, then 1) when the shape matches; null for every other message.
   * 仅作否决，失效时退回 DOM。
   */
  function turnIdentity(bodyText) {
    try {
      for (const [key, value] of new URLSearchParams(bodyText)) {
        if (!/^req\d+___data__$/.test(key)) continue;
        const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const turn = protoField(bytes, { start: 0, end: bytes.length }, 2);
        if (!turn) continue;
        const text = protoField(bytes, protoField(bytes, turn, 9), 1);
        if (!text) return {};
        try {
          const decoder = new TextDecoder('utf-8', { fatal: true });
          return { prompt: decoder.decode(bytes.subarray(text.start, text.end)) };
        } catch {
          return {};
        }
      }
    } catch {}
    return null;
  }

  /**
   * `enabled()` says whether notifications listen; `start(payload)` posts a
   * request start and returns its id; `finish(id, url, startedAt, outcome, text)`
   * posts its completion.
   */
  function createSessionChannel(hooks) {
    const turns = new Map();
    const channels = new Map();

    function finishTurn(sid, outcome) {
      const turn = turns.get(sid);
      if (!turn) return;
      clearTimeout(turn.timer);
      turns.delete(sid);
      hooks.finish(turn.requestId, turn.url, turn.startedAt, outcome, '');
    }

    function startTurn(target, body) {
      const sid = target.searchParams.get('SID');
      // A turn message on a session already answering is a control, not a new turn.
      if (!sid || turns.has(sid) || !hooks.enabled() || !isNotificationPage()) return;
      const identity = turnIdentity(body);
      if (!identity) return;
      // The session URL carries channel and auth parameters; the path alone names it.
      const url = target.origin + target.pathname;
      const startedAt = Date.now();
      const requestId = hooks.start({ url, pageUrl: location.href, ...identity });
      turns.set(sid, { requestId, url, startedAt, timer: undefined });
    }

    function watchBackchannel(xhr, target) {
      const sid = target.searchParams.get('SID');
      if (!sid) return;
      channels.set(sid, (channels.get(sid) || 0) + 1);
      clearTimeout(turns.get(sid)?.timer);
      let aborted = false;
      xhr.addEventListener('abort', function () {
        aborted = true;
      });
      xhr.addEventListener('loadend', function () {
        const open = (channels.get(sid) || 1) - 1;
        if (open > 0) channels.set(sid, open);
        else channels.delete(sid);
        const turn = turns.get(sid);
        if (!turn || open > 0) return;
        // The page aborts the backchannel once the turn is done.
        if (aborted) return finishTurn(sid, 'success');
        // The channel may recycle a server-closed backchannel; wait for its successor.
        const outcome = xhr.status >= 200 && xhr.status < 300 ? 'success' : 'failed';
        turn.timer = setTimeout(function () {
          if (!channels.has(sid)) finishTurn(sid, outcome);
        }, RECONNECT_GRACE_MS);
      });
    }

    return function observeSessionChannel(xhr, target, method, body) {
      try {
        if (!isSessionChannel(target)) return;
        const verb = String(method || '').toUpperCase();
        if (verb === 'GET') watchBackchannel(xhr, target);
        else if (verb === 'POST' && typeof body === 'string') startTurn(target, body);
      } catch {}
    };
  }

  Object.defineProperty(window, '__gvSessionChannel', {
    value: createSessionChannel,
    configurable: true,
    writable: true,
  });
})();
