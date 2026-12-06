import { StorageKeys } from '@/core/types/common';
import { type ReleaseAnnouncement, releaseAnnouncement } from '@/core/utils/changelogNotifyMode';
import { EXTENSION_VERSION } from '@/core/utils/version';
import { getCurrentLanguage } from '@/utils/i18n';
import type { AppLanguage } from '@/utils/language';
import { loadTranslations } from '@/utils/translations';

import { closeChangelogModal, createChangelogModal } from './modal';
import {
  compareVersions,
  noteBody,
  notePath,
  pickNoteLocale,
  unseenNoteVersions,
  withoutOpeningQuote,
} from './noteSections';
import { rewriteChangelogDocUrls, rewriteChangelogImageUrls } from './urlRewrite';

/**
 * One loader per language file, e.g. './notes/2.2.0/en.md'.
 * Kept in this lazily-loaded runtime module so the 510-entry glob map and
 * modal UI never bloat the content script when the current version is already read.
 */
const changelogModules = import.meta.glob('./notes/*/*.md', {
  query: '?raw',
  import: 'default',
  eager: false,
}) as Record<string, () => Promise<string>>;

/** Every release with a note, from the note folders' names. */
const NOTED_VERSIONS = [
  ...new Set(Object.keys(changelogModules).map((path) => path.split('/')[2] ?? '')),
].filter(Boolean);

function newestNoteAtOrBefore(version: string): string | undefined {
  return NOTED_VERSIONS.filter((noted) => compareVersions(noted, version) <= 0)
    .sort(compareVersions)
    .at(-1);
}

const FORCE_POPUP_VERSIONS: ReadonlySet<string> = new Set(['1.4.5']);
const FORCE_POPUP_READ_GATE_SECONDS = 15;

export async function readAnnouncementRuntime(stored?: Record<string, unknown>): Promise<{
  announcement: ReleaseAnnouncement;
  readVersion: string | undefined;
}> {
  const data: Record<string, unknown> =
    stored ??
    (await chrome.storage.local.get([
      StorageKeys.CHANGELOG_NOTIFY_MODE,
      StorageKeys.CHANGELOG_DISMISSED_VERSION,
    ]));
  const readVersion = data[StorageKeys.CHANGELOG_DISMISSED_VERSION] as string | undefined;
  const unread = readVersion
    ? unseenNoteVersions(NOTED_VERSIONS, readVersion, EXTENSION_VERSION)
    : NOTED_VERSIONS;
  const announcement = releaseAnnouncement({
    mode: data[StorageKeys.CHANGELOG_NOTIFY_MODE],
    readVersion,
    currentVersion: EXTENSION_VERSION,
    forcePopup: FORCE_POPUP_VERSIONS.has(EXTENSION_VERSION),
    hasUnreadNotes: unread.length > 0,
  });
  return { announcement, readVersion };
}

async function loadNoteBody(version: string, lang: AppLanguage): Promise<string | null> {
  const locale = pickNoteLocale(lang, (language) =>
    Boolean(changelogModules[`./notes/${notePath(version, language)}`]),
  );
  const loader = locale ? changelogModules[`./notes/${notePath(version, locale)}`] : undefined;
  if (!loader) return null;
  return noteBody(await loader()) || null;
}

function gatherNotes(notes: readonly { version: string; body: string }[]): string {
  return notes
    .map(({ version, body }, index) => {
      const rest = withoutOpeningQuote(body);
      const quote = index === 0 ? body.slice(0, body.length - rest.length).trim() : '';
      return [quote, `## v${version}`, rest].filter(Boolean).join('\n\n');
    })
    .join('\n\n');
}

export async function showChangelogModalRuntime(
  version = EXTENSION_VERSION,
  applyReadGate = true,
): Promise<HTMLDivElement | null> {
  const stored = await chrome.storage.local.get(StorageKeys.CHANGELOG_DISMISSED_VERSION);
  const dismissedVersion = stored[StorageKeys.CHANGELOG_DISMISSED_VERSION] as string | undefined;

  const lang = await getCurrentLanguage();
  const unseen =
    version === EXTENSION_VERSION && dismissedVersion
      ? unseenNoteVersions(NOTED_VERSIONS, dismissedVersion, version)
      : [];
  const versions = unseen.length ? unseen : [newestNoteAtOrBefore(version) ?? version];
  const notes = (
    await Promise.all(
      versions.map(async (noteVersion) => ({
        version: noteVersion,
        body: await loadNoteBody(noteVersion, lang),
      })),
    )
  ).filter((note): note is { version: string; body: string } => Boolean(note.body));
  if (!notes.length) return null;

  const extracted =
    notes.length === 1 && notes[0]!.version === version ? notes[0]!.body : gatherNotes(notes);
  const localizedContent = rewriteChangelogDocUrls(rewriteChangelogImageUrls(extracted), lang);

  const [{ marked }, { default: DOMPurify }] = await Promise.all([
    import('marked'),
    import('dompurify'),
    loadTranslations(lang),
  ]);
  const rawHtml = await marked.parse(localizedContent);
  const sanitizedHtml = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'br',
      'hr',
      'ul',
      'ol',
      'li',
      'strong',
      'em',
      'code',
      'pre',
      'a',
      'img',
      'blockquote',
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'class'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|chrome-extension:|moz-extension:)/i,
  });

  try {
    await chrome.storage.local.set({
      [StorageKeys.CHANGELOG_DISMISSED_VERSION]: EXTENSION_VERSION,
    });
  } catch {
    return null;
  }

  const readGateSeconds =
    applyReadGate && FORCE_POPUP_VERSIONS.has(version) ? FORCE_POPUP_READ_GATE_SECONDS : 0;
  const overlay = await createChangelogModal(sanitizedHtml, lang, readGateSeconds, applyReadGate);
  document.body.appendChild(overlay);
  overlay.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
  return overlay;
}

export function closeChangelogOverlayRuntime(overlay: HTMLDivElement): void {
  closeChangelogModal(overlay);
}
