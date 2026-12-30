import { REACT_TURN_ID_ATTRIBUTE } from '@/core/gemini/turnPairs';
import { accountIsolationService } from '@/core/services/AccountIsolationService';
import { buildConversationIdFromUrl } from '@/core/utils/conversationIdentity';

import { capturePageIdentity, routeKeyOf } from '../selectionToolbar/pageIdentity';
import {
  collectHighlightTurns,
  findHighlightTurn,
  getHighlightSelectionContext,
  resolveMountedHighlightTurnId,
  resolveStoredHighlightTurnId,
} from './dom';
import type { HighlightPage, HighlightTurns } from './page';

export const geminiHighlightTurns: HighlightTurns = {
  collect: collectHighlightTurns,
  find: findHighlightTurn,
  resolveStoredId: resolveStoredHighlightTurnId,
  resolveMountedId: resolveMountedHighlightTurnId,
};

export const geminiHighlightPage: HighlightPage = {
  platform: 'gemini',
  turns: geminiHighlightTurns,
  timelineMarkers: true,
  showsFailures: false,
  // A React reply can get its id after its text, and only then can its highlights be placed.
  observedAttributes: [REACT_TURN_ID_ATTRIBUTE],
  // A React reply that had a turn id now carries another one, or none.
  replacesReply: ({ type, oldValue, target }) =>
    type === 'attributes' &&
    !!oldValue &&
    (target as Element).getAttribute(REACT_TURN_ID_ATTRIBUTE) !== oldValue,
  isRelevant: () => true,
  // `/app/x` and `/u/0/app/x` are one route: a rewrite between them reloads nothing.
  routeKey: () => routeKeyOf(location.pathname, location.search),
  identity: capturePageIdentity,
  conversationId: () => buildConversationIdFromUrl(location.href),
  selectionContext: getHighlightSelectionContext,
  async resolveScope({ href, routeUserId, email }) {
    const resolved = await accountIsolationService.resolveAccountScope({
      pageUrl: href,
      routeUserId,
      email,
    });
    return {
      platform: 'gemini',
      accountKey: resolved.accountKey,
      accountId: resolved.accountId,
      routeUserId: resolved.routeUserId,
    };
  },
};
