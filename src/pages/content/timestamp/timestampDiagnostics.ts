/**
 * The site check's evidence for message timestamps on Gemini (#1113): which
 * interface the page shows, whether the collector mounted and settled, what
 * kinds of keys its turns got, how React exchanges are shaped and whether the
 * conversation-load capture ever fed it. Counts, booleans and id shapes only:
 * no turn id, conversation id, rpc payload or text leaves this module.
 */
import { GEMINI_REACT_EXCHANGE_OWNER, GEMINI_REACT_USER_TURN_HOST } from '@/core/gemini/turnOwners';
import {
  type DiagnosticRow,
  describeIdShape,
  formatHistogram,
  registerSiteCheckDiagnostics,
} from '@/core/services/siteCheckDiagnostics';
import { extractConversationIdFromUrl } from '@/core/utils/conversationIdentity';

import { getLegacyTurnIndex, REACT_TURN_ID_ATTRIBUTE, readReactReplyIds } from '../fork/turnId';
import { isGeminiConversationRoute } from '../timeline/conversationRoute';
import { latestHistoryRpcStats, watchHistoryRpcStats } from './historyRpcStats';
import { historyTimestampStore } from './historyTimestamps';
import { readMessageTimestampState } from './messageTimestampPageService';

export const TIMESTAMP_DIAGNOSTICS_NAME = 'gemini-timestamps';
const REACT_PROMPT_INPUT = '[data-test-id="prompt-input"][data-lexical-editor="true"]';
const ANGULAR_MARKERS = 'rich-textarea, input-area-v2, user-query, model-response';
const MAX_RPC_NAMES = 12;

export type GeminiInterfaceKind = 'react' | 'angular' | 'unknown';

/** The React rewrite by its Lexical prompt input or its exchange articles; Angular by its tags. */
export function detectGeminiInterface(doc: Document = document): GeminiInterfaceKind {
  if (doc.querySelector(`${REACT_PROMPT_INPUT}, ${GEMINI_REACT_EXCHANGE_OWNER}`)) return 'react';
  return doc.querySelector(ANGULAR_MARKERS) ? 'angular' : 'unknown';
}

/** A marker key's kind, as `makeServerTurnId`, `readReactTurnKey` and the positional fallback make them. */
export function markerKind(id: string): 's-' | 'rt-' | 'u-' | 'other' {
  if (id.startsWith('s-')) return 's-';
  if (id.startsWith('rt-')) return 'rt-';
  return getLegacyTurnIndex(id) !== null ? 'u-' : 'other';
}

function reactRows(doc: Document): DiagnosticRow[] {
  const articles = Array.from(doc.querySelectorAll(GEMINI_REACT_EXCHANGE_OWNER));
  const shapes: string[] = [];
  const perArticle = articles.map((article) => {
    const prompts = article.querySelectorAll(GEMINI_REACT_USER_TURN_HOST).length;
    const ids = new Set(
      Array.from(article.querySelectorAll(`[${REACT_TURN_ID_ATTRIBUTE}]`), (node) =>
        (node.getAttribute(REACT_TURN_ID_ATTRIBUTE) ?? '').trim(),
      ),
    );
    for (const id of ids) shapes.push(describeIdShape(id));
    return `${prompts}/${ids.size}`;
  });
  // How many reply ids answer each prompt, as `readReactTurnKey` pairs them: 1 is a usable key.
  const perPrompt = articles.flatMap((article) =>
    Array.from(article.querySelectorAll(GEMINI_REACT_USER_TURN_HOST), (prompt) => {
      const size = readReactReplyIds(prompt)?.size ?? 0;
      return size > 1 ? '2+' : String(size);
    }),
  );
  return [
    { key: 'articles', value: articles.length },
    {
      key: 'prompts/reply ids per article',
      value: formatHistogram(perArticle),
    },
    { key: 'reply ids per prompt', value: formatHistogram(perPrompt) },
    { key: 'reply id shapes', value: formatHistogram(shapes, 4) },
  ];
}

function historyRows(markerIds: readonly string[]): DiagnosticRow[] {
  const stats = latestHistoryRpcStats();
  const rows: DiagnosticRow[] = stats
    ? [
        { key: 'batchexecute responses', value: stats.responses },
        {
          key: 'rpcids',
          value: stats.rpcids.length
            ? stats.rpcids
                .slice(0, MAX_RPC_NAMES)
                .map(([name, n]) => `${name} ${n}`)
                .join(', ')
            : 'none',
        },
        { key: 'hNvQHb captures', value: stats.captured },
      ]
    : [{ key: 'history observer', value: 'no reply' }];
  const cid = extractConversationIdFromUrl(location.href);
  const turns = cid ? (historyTimestampStore.getTurns(cid) ?? []) : [];
  const historyIds = new Set(turns.map((turn) => turn.turnId));
  rows.push(
    { key: 'history turns (this chat)', value: turns.length },
    {
      key: 'history id list (this chat)',
      value: cid ? historyTimestampStore.hasTurnIdentityMap(cid) : false,
    },
    {
      key: 'markers matching history',
      value: markerIds.filter((id) => historyIds.has(id)).length,
    },
  );
  return rows;
}

/** The provider's rows for the page as it is now. */
export function readTimestampDiagnostics(doc: Document = document): DiagnosticRow[] {
  const kind = detectGeminiInterface(doc);
  const state = readMessageTimestampState();
  const collector = state?.collector ?? null;
  const markerIds = collector?.markerIds ?? [];
  const kinds = { 's-': 0, 'rt-': 0, 'u-': 0, other: 0 };
  for (const id of markerIds) kinds[markerKind(id)]++;
  const rows: DiagnosticRow[] = [
    { key: 'interface', value: kind },
    { key: 'route accepted', value: isGeminiConversationRoute(location.href) },
    { key: 'service running', value: state !== null },
    {
      key: 'setting on',
      value: state ? state.hydrated && state.enabled : null,
    },
    { key: 'collector mounted', value: collector !== null },
    {
      key: 'collector observing',
      value: collector ? collector.observing : null,
    },
    {
      key: 'startup window ended',
      value: collector ? collector.startupEnded : null,
    },
    { key: 'turn markers', value: markerIds.length },
    {
      key: 'marker kinds',
      value: `s- ${kinds['s-']}, rt- ${kinds['rt-']}, u- ${kinds['u-']}, other ${kinds.other}`,
    },
    { key: 'turns with a shown time', value: collector ? collector.shown : 0 },
  ];
  if (kind === 'react') rows.push(...reactRows(doc));
  rows.push(...historyRows(markerIds));
  return rows;
}

/** Contribute the rows to the site check while the timestamp feature runs. */
export function startTimestampDiagnostics(): () => void {
  const stopStats = watchHistoryRpcStats();
  const unregister = registerSiteCheckDiagnostics(TIMESTAMP_DIAGNOSTICS_NAME, () => ({
    rows: readTimestampDiagnostics(),
  }));
  return () => {
    unregister();
    stopStats();
  };
}
