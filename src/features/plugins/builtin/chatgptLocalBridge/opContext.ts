import { readConversationId } from '@/core/chatgpt/identity';
import {
  type OpContext,
  type OpContextOptions,
  createSiteOpContext,
} from '@/features/bridge/page/opContext';

export {
  GRANT_MARGIN_MS,
  OpFailure,
  OpTermination,
  defaultSiteOpEnvironment as defaultOpEnvironment,
} from '@/features/bridge/page/opContext';
export type { OpContext, OpContextOptions, OpEnvironment } from '@/features/bridge/page/opContext';

/** The server's id of the conversation `pathname` shows; not a provisional `local-…` one. */
function namedConversation(pathname: string): string | null {
  const id = readConversationId(pathname);
  return id !== null && !id.startsWith('local-') ? id : null;
}

export function createOpContext(options: OpContextOptions): OpContext {
  return createSiteOpContext({
    ...options,
    siteLabel: 'ChatGPT',
    sameRoute(allowedRoutes, pathname) {
      // ChatGPT rewrites /c/<id> to /g/<project>/c/<id> for a project chat.
      const conversation = namedConversation(pathname);
      return (
        conversation !== null &&
        [...allowedRoutes].some((route) => namedConversation(route) === conversation)
      );
    },
  });
}
