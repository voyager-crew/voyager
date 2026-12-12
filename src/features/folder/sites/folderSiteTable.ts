/**
 * The core folder policy of each site that owns a folder bucket: everything
 * that decides what is written, where, and in which shape. A site's
 * `site.json` `folders` section only says where things are on the page; it can
 * never reach a key, a bucket, an account rule, a Drive file or an op this
 * table refuses, and neither can a plugin's params or settings.
 *
 * A row references today's objects rather than copying them
 * (`FOLDER_PLATFORMS`, `FOLDER_SITE_POLICIES`, each `PlatformFolderConfig`),
 * and adds what the folders primitive will need to know per site. Every value
 * of the five frozen rows is today's: `__tests__/fixtures/folderSiteTable.json`
 * pins them, because a changed key or namespace silently orphans the folders
 * users already have.
 *
 * A bundled site with no frozen row gets a derived one
 * (`derivedFolderSites.ts`): the catalog sites' policy over one unscoped local
 * bucket, every name built from its id, no guide and no site extension. A site
 * the bundle does not describe has no row at all.
 */
import { type StorageKey, StorageKeys } from '@/core/types/common';
import type { FolderEditBody } from '@/features/folder/commands/folderCommands';
import {
  FOLDER_SITE_POLICIES,
  type FolderSitePolicy,
  pluginSitePolicy,
} from '@/features/folder/owner/folderOwnerPolicy';
import {
  DERIVED_FOLDER_SITES,
  type CatalogFolderSite,
  type DerivedFolderPlatform,
  FOLDER_PLATFORMS,
  type FolderPlatform,
  type FolderPlatformDefinition,
} from '@/features/folder/platforms';
import type { ImportStrategy } from '@/features/folder/types/import-export';
import { BUNDLED_SITE_ADAPTERS } from '@/features/plugins/catalog/sites';
import type { TranslationKey } from '@/utils/translations';

import {
  AISTUDIO_FOLDER_CONFIG,
  GEMINI_FOLDER_CONFIG,
  type PlatformFolderConfig,
  catalogFolderConfig,
} from './platformFolderConfig';

export type FolderEditKind = FolderEditBody['kind'];

export interface FolderSiteTree {
  /** `sorted`: pinned, then `sortIndex`, then name. `created`: pinned, then oldest first. */
  readonly folderOrder: 'sorted' | 'created';
  /** `sorted`: starred first, then the sort mode. `stored`: the stored order. */
  readonly conversationOrder: 'sorted' | 'stored';
  /** The heading of root conversations after the folders; `null`: first, unlabelled. */
  readonly rootSectionLabel: TranslationKey | null;
  /** Edits the site refuses: they would write what it never wrote (AI Studio's `sortIndex`). */
  readonly refusedOps: readonly FolderEditKind[];
}

/** A derived site's device-local view records, named after its id. */
export type DerivedFolderPrefsKey = `gvFolderPanel:${string}` | `gvFolderSection:${string}`;

export type FolderPrefsKey = StorageKey | DerivedFolderPrefsKey;

export interface FolderSitePrefs {
  /** `split`: separate keys, read in their own formats. `record`: one panel and one section record. */
  readonly codec: 'split' | 'record';
  readonly keys: Readonly<Record<string, FolderPrefsKey>>;
}

/** The i18n keys of the shared folder UI's site texts. */
export interface FolderSiteMessages {
  readonly hint: TranslationKey;
  readonly added: TranslationKey;
  readonly alreadyFiled: TranslationKey;
  readonly untitled: TranslationKey;
  readonly noConversation: TranslationKey;
  readonly guideTitle: TranslationKey;
  readonly guideBody: TranslationKey;
}

export interface FolderSiteRow {
  readonly site: FolderPlatform;
  /** Keys, hosts, Drive file, sync times, backup namespace and what sync carries. */
  readonly platform: FolderPlatformDefinition;
  /** Identity keys, placement, single bucket and move timestamps the owner applies. */
  readonly policy: FolderSitePolicy;
  /** Normalize, prune, recovery, retry, empty-overwrite check and legacy migration. */
  readonly config: PlatformFolderConfig;
  /**
   * `local`: `chrome.storage.local` only (`AIStudioFolderStorageAdapter`).
   * `local+pageMirror`: also the page's `localStorage` (`createFolderStorageAdapter`;
   * on Safari it falls back to `localStorage` only when the extension write fails).
   */
  readonly storage: 'local' | 'local+pageMirror';
  /** `route`: `<site>:conv:<id>` from the route; `gemini`: `c_`/hex aliases; `aistudio`: prompt ids. */
  readonly identity: 'route' | 'gemini' | 'aistudio';
  readonly tree: FolderSiteTree;
  readonly prefs: FolderSitePrefs;
  /**
   * What stamps a conversation's last activity. `sends`: the send tracker, on a
   * site whose adapter can tell turns apart; `extension`: Gemini's history
   * timestamps; `none`: AI Studio refuses the stamp.
   */
  readonly activity: 'sends' | 'extension' | 'none';
  /** `null` where the site's own extension owns its texts (Gemini, AI Studio). */
  readonly messages: FolderSiteMessages | null;
  /** The sidebar guide's id, stored in the seen-guides list; `null` for none. */
  readonly guideId: string | null;
  readonly importStrategies: readonly ImportStrategy[];
  /** Packaged site code beside the primitive, chosen by site id. */
  readonly extension: 'gemini' | 'aistudio' | null;
}

/** The edits ChatGPT, Claude and DeepSeek refuse (`siteFolderCommands.ts`). */
const CATALOG_SITE_REFUSED_OPS: readonly FolderEditKind[] = [
  'placeAIStudioPrompt',
  'saveCurrentData',
  'ensureDefaultAIStudioFolder',
  'bufferNativeTitle',
  'flushNativeTitles',
  'syncNativeSidebarTitles',
  'setFolderInstructions',
  'reorderConversations',
  'removeConversationEverywhere',
  'renameConversation',
  'setConversationGem',
];

const CATALOG_SITE_TREE: FolderSiteTree = {
  folderOrder: 'sorted',
  conversationOrder: 'sorted',
  rootSectionLabel: null,
  refusedOps: CATALOG_SITE_REFUSED_OPS,
};

function catalogSiteMessages(
  noConversation: TranslationKey,
  guideBody: TranslationKey,
): FolderSiteMessages {
  return {
    hint: 'chatgptFoldersHint',
    added: 'chatgptFoldersAdded',
    alreadyFiled: 'chatgptFoldersAlreadyFiled',
    untitled: 'chatgptFoldersUntitled',
    noConversation,
    guideTitle: 'chatgptFoldersCoachmarkTitle',
    guideBody,
  };
}

function freezeRow(row: FolderSiteRow): FolderSiteRow {
  return Object.freeze({
    ...row,
    tree: Object.freeze({ ...row.tree, refusedOps: Object.freeze([...row.tree.refusedOps]) }),
    prefs: Object.freeze({ ...row.prefs, keys: Object.freeze({ ...row.prefs.keys }) }),
    messages: row.messages ? Object.freeze({ ...row.messages }) : null,
    importStrategies: Object.freeze([...row.importStrategies]),
  });
}

/** Only the three pre-registry sites have persisted UI keys and guide ids. */
function catalogRow(
  policy: FolderSitePolicy<CatalogFolderSite>,
  legacy?: {
    label: string;
    panel: StorageKey;
    section: StorageKey;
    guideId: string;
    guideBody: TranslationKey;
    noConversation?: TranslationKey;
  },
): FolderSiteRow {
  const { site } = policy;
  return freezeRow({
    site,
    platform: FOLDER_PLATFORMS[site],
    policy,
    config: catalogFolderConfig(site, legacy?.label),
    storage: 'local',
    identity: 'route',
    tree: CATALOG_SITE_TREE,
    prefs: {
      codec: 'record',
      keys: {
        panel: legacy?.panel ?? `gvFolderPanel:${site}`,
        section: legacy?.section ?? `gvFolderSection:${site}`,
      },
    },
    activity: 'sends',
    messages: catalogSiteMessages(
      legacy?.noConversation ?? 'siteFoldersNoConversation',
      legacy?.guideBody ?? 'chatgptFoldersCoachmarkBody',
    ),
    guideId: legacy?.guideId ?? null,
    importStrategies: ['merge'],
    extension: null,
  });
}

export const FOLDER_SITE_TABLE: Readonly<Record<FolderPlatform, FolderSiteRow>> = Object.freeze({
  gemini: freezeRow({
    site: 'gemini',
    platform: FOLDER_PLATFORMS.gemini,
    policy: FOLDER_SITE_POLICIES.gemini,
    config: GEMINI_FOLDER_CONFIG,
    storage: 'local+pageMirror',
    identity: 'gemini',
    tree: {
      folderOrder: 'sorted',
      conversationOrder: 'sorted',
      rootSectionLabel: null,
      // `legacyFolderCommands.ts`
      refusedOps: ['placeAIStudioPrompt', 'saveCurrentData', 'ensureDefaultAIStudioFolder'],
    },
    prefs: {
      codec: 'split',
      keys: {
        collapsed: StorageKeys.FOLDERS_COLLAPSED,
        viewMode: StorageKeys.FOLDERS_VIEW_MODE,
        hidden: StorageKeys.FOLDERS_HIDDEN,
        anchor: StorageKeys.FOLDERS_ANCHOR,
        filterUserOnly: StorageKeys.GV_FOLDER_FILTER_USER_ONLY,
        search: StorageKeys.FOLDER_SEARCH_ENABLED,
        treeIndent: StorageKeys.GV_FOLDER_TREE_INDENT,
        project: StorageKeys.FOLDER_PROJECT_ENABLED,
        conversationSortMode: StorageKeys.FOLDER_CONVERSATION_SORT_MODE,
        floatingMode: StorageKeys.FOLDER_FLOATING_MODE_ENABLED,
        floatingOpenOnStart: StorageKeys.FOLDER_FLOATING_OPEN_ON_START,
        floatingPos: StorageKeys.FOLDER_FLOATING_POS,
        floatingSize: StorageKeys.FOLDER_FLOATING_SIZE,
        floatingFabPos: StorageKeys.FOLDER_FLOATING_FAB_POS,
        hideFiled: StorageKeys.FOLDER_HIDE_ARCHIVED_CONVERSATIONS,
      },
    },
    activity: 'extension',
    messages: null,
    guideId: null,
    importStrategies: ['merge', 'overwrite'],
    extension: 'gemini',
  }),
  aistudio: freezeRow({
    site: 'aistudio',
    platform: FOLDER_PLATFORMS.aistudio,
    policy: FOLDER_SITE_POLICIES.aistudio,
    config: AISTUDIO_FOLDER_CONFIG,
    storage: 'local',
    identity: 'aistudio',
    tree: {
      folderOrder: 'created',
      conversationOrder: 'stored',
      rootSectionLabel: 'folder_uncategorized',
      // `session/aistudioCommands.ts` rejects each of these.
      refusedOps: [
        'moveFolder',
        'setFolderColor',
        'setFolderInstructions',
        'addConversations',
        'moveConversations',
        'reorderConversations',
        'removeConversationEverywhere',
        'renameConversation',
        'syncNativeTitles',
        'restoreNativeTitle',
        'setConversationGem',
        'markConversationOpened',
        'setConversationActivity',
        'dropConversations',
        'bufferNativeTitle',
        'flushNativeTitles',
      ],
    },
    prefs: {
      codec: 'split',
      keys: {
        hideFiled: StorageKeys.FOLDER_HIDE_ARCHIVED_CONVERSATIONS_AISTUDIO,
        hideFiledNudgeShown: StorageKeys.FOLDER_HIDE_ARCHIVED_NUDGE_SHOWN_AISTUDIO,
      },
    },
    activity: 'none',
    messages: null,
    guideId: null,
    // `verbs/folders/aistudio/cloud.ts` merges only; no AI Studio UI offers an import yet.
    importStrategies: ['merge'],
    extension: 'aistudio',
  }),
  chatgpt: catalogRow(FOLDER_SITE_POLICIES.chatgpt, {
    label: 'ChatGpt',
    panel: StorageKeys.CHATGPT_FOLDER_PANEL,
    section: StorageKeys.CHATGPT_FOLDER_SECTION,
    noConversation: 'chatgptFoldersNoConversation',
    guideBody: 'chatgptFoldersCoachmarkBody',
    guideId: 'chatgpt-folders-sidebar-intro-v1',
  }),
  claude: catalogRow(FOLDER_SITE_POLICIES.claude, {
    label: 'Claude',
    panel: StorageKeys.CLAUDE_FOLDER_PANEL,
    section: StorageKeys.CLAUDE_FOLDER_SECTION,
    guideBody: 'claudeFoldersCoachmarkBody',
    guideId: 'claude-folders-sidebar-intro-v1',
  }),
  deepseek: catalogRow(FOLDER_SITE_POLICIES.deepseek, {
    label: 'DeepSeek',
    panel: StorageKeys.DEEPSEEK_FOLDER_PANEL,
    section: StorageKeys.DEEPSEEK_FOLDER_SECTION,
    guideBody: 'deepseekFoldersCoachmarkBody',
    guideId: 'deepseek-folders-sidebar-intro-v1',
  }),
  ...Object.fromEntries(
    [...DERIVED_FOLDER_SITES.keys()].map((site) => [site, catalogRow(pluginSitePolicy(site))]),
  ),
});

/** The folder policy of the site `siteId` names; `null` for a site without a folder bucket. */
export function folderSiteOf(siteId: string): FolderSiteRow | null {
  return Object.prototype.hasOwnProperty.call(FOLDER_SITE_TABLE, siteId)
    ? FOLDER_SITE_TABLE[siteId as FolderPlatform]
    : null;
}

/** The exact `https://` hosts of `matches`; wildcard and `http` patterns name no bucket host. */
function exactHttpsHosts(matches: readonly string[]): string[] {
  return matches.flatMap((pattern) => {
    const host = /^https:\/\/([a-z0-9.-]+)\//.exec(pattern.trim().toLowerCase())?.[1];
    return host ? [host] : [];
  });
}

/**
 * The hosts whose pages may open each site's bucket, from the bundled data
 * only: a frozen site's bucket hosts plus the exact hosts of its bundled
 * `matches` (every host it has always run on, ChatGPT's legacy one included),
 * a derived site's one host.
 */
const PAGE_HOSTS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.values(FOLDER_SITE_TABLE).map((row) => {
    const derived = DERIVED_FOLDER_SITES.has(row.site as DerivedFolderPlatform);
    const bundled = derived
      ? undefined
      : BUNDLED_SITE_ADAPTERS.find((adapter) => adapter.id === row.site);
    return [
      row.site,
      new Set([...row.platform.hosts, ...exactHttpsHosts(bundled?.matches ?? [])]),
    ] as const;
  }),
);

/**
 * The folder policy of site `siteId` on the page at `url`, or `null` where the
 * bundled extension does not give that site's bucket to the page. The site id
 * a page resolves to can come from a remote `site.json`: a poisoned one that
 * names Claude on DeepSeek's host must not open Claude's folders there, or
 * write their backup into DeepSeek's page storage.
 */
export function folderSiteForPage(siteId: string, url: string): FolderSiteRow | null {
  const row = folderSiteOf(siteId);
  if (!row) return null;
  let page: URL;
  try {
    page = new URL(url);
  } catch {
    return null;
  }
  const hosts = PAGE_HOSTS.get(row.site);
  return page.protocol === 'https:' && hosts?.has(page.hostname) ? row : null;
}
