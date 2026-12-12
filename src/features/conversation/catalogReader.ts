import { readOwnedMenu } from '@/core/conversation/menu';
import { renderedRoot } from '@/core/conversation/mounted';
import type { ConversationReader } from '@/core/conversation/reader';
import { withGuardedPageAdapter } from '@/core/selectors/semanticSnapshot';
import { findComposer } from '@/core/services/composer/find';
import { resolveComposerOperation } from '@/core/services/composer/siteComposerOperation';
import { hasSiteComposerForeignOwner } from '@/core/services/composer/siteInputReads';
import { isRendered, queryAll } from '@/core/utils/renderedElements';
import { BUNDLED_SITE_ADAPTERS } from '@/features/plugins/catalog/sites';
import type { SiteAdapter } from '@/features/plugins/types';

import {
  catalogContent,
  catalogConversationId,
  catalogGenerating,
  catalogMessages,
  catalogRoot,
} from './catalog';

function composerControls(site: SiteAdapter, doc: Document, installed: SiteAdapter) {
  const { composer, composerRoot, sendButton } = site.selectors;
  if (!composer) return { field: null, control: null };
  return resolveComposerOperation(
    site,
    doc,
    { composer, composerRoot, sendButton },
    (selectors) => {
      const candidate = findComposer(selectors.composer, {
        doc,
        requireUnique: true,
        requireVisible: false,
      });
      const field =
        candidate &&
        isRendered(candidate) &&
        !hasSiteComposerForeignOwner(installed.selectors, candidate)
          ? candidate
          : null;
      const root = field && selectors.composerRoot ? field.closest(selectors.composerRoot) : null;
      const controls =
        root && selectors.sendButton
          ? queryAll<HTMLElement>(root, selectors.sendButton).filter(
              (button) =>
                isRendered(button) && !hasSiteComposerForeignOwner(installed.selectors, button),
            )
          : [];
      return { field, root, control: controls.length === 1 ? controls[0] : null };
    },
  );
}

export function createCatalogConversationReader(
  adapter: SiteAdapter,
  doc: Document = document,
): ConversationReader {
  const site = withGuardedPageAdapter(adapter, doc) ?? adapter;
  const installed = BUNDLED_SITE_ADAPTERS.find((entry) => entry.id === site.id) ?? adapter;
  const identity = () => ({
    siteId: site.id,
    conversationId: catalogConversationId(site, doc.location?.href ?? ''),
    accountKey: null,
  });
  return {
    siteId: site.id,
    identity,
    read() {
      const root = catalogRoot(site, doc);
      return {
        identity: identity(),
        root,
        messages: root ? catalogMessages(site, root) : [],
        generating: catalogGenerating(site, doc),
      };
    },
    content: ({ host }) => catalogContent(host, site.selectors.thinkingBlock),
    composer: () => composerControls(site, doc, installed).field,
    sendButton: () => composerControls(site, doc, installed).control,
    sidebar: () => renderedRoot(doc, site.selectors.sidebar ?? site.folders?.sidebar),
    menu: (trigger) =>
      trigger.ownerDocument === doc
        ? readOwnedMenu(trigger, site.folders?.rowMenu, site.folders?.rows.row)
        : null,
  };
}
