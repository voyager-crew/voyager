// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://chat.deepseek.com/" }
/**
 * Turning DeepSeek's folders off and on through `PluginHost`, at every point
 * of their start-up and while a write is still landing.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { fakeTransfer } from '@/pages/content/folder/floatingTree/__tests__/treeDriver';
import { settle } from '@/tests/memoryStorage';
import { initI18n } from '@/utils/i18n';

import { siteFolderLeases } from '../siteSession';
import {
  DATA,
  FAB,
  FILED_ATTRIBUTE,
  PANEL,
  type Page,
  ROWS,
  SECTION,
  installStorage,
  mountSidebar,
  nextPass,
  openPage,
  restoreStorage,
} from './deepseekHarness';
import { expectNothingLeftAtEveryRead, filedIds } from './lifecycleDriver';

vi.mock('webextension-polyfill', () => ({
  default: {
    get storage() {
      return globalThis.chrome.storage;
    },
    runtime: { id: 'test-extension-id', getURL: (path: string) => path },
    i18n: { getUILanguage: () => 'en' },
  },
}));

let page: Page | null = null;

const filed = (open: Page): string[] => filedIds(open.stored());

/** Nothing of the folders is on the page and no folder session is held. */
function expectGone(): void {
  expect(document.querySelector(SECTION)).toBeNull();
  expect(document.querySelector(FAB)).toBeNull();
  expect(document.querySelector(PANEL)).toBeNull();
  expect(document.querySelector(`[${FILED_ATTRIBUTE}]`)).toBeNull();
  expect(siteFolderLeases('deepseek')).toBe(0);
}

beforeAll(async () => {
  installStorage(false);
  await initI18n();
  restoreStorage();
});

beforeEach(() => {
  history.replaceState(null, '', '/');
  mountSidebar();
});

afterEach(async () => {
  await page?.close();
  page = null;
  document.body.replaceChildren();
  restoreStorage();
  vi.restoreAllMocks();
});

describe('DeepSeek folders turned off and on', () => {
  it('leaves nothing behind when turned off during any await of its start-up', async () => {
    await expectNothingLeftAtEveryRead({
      open: (settings) => openPage(installStorage(false, settings)),
      section: SECTION,
      data: DATA,
      expectGone,
    });
  });

  it('lands a write still in flight before turning back on, and keeps only the new surfaces', async () => {
    page = await openPage(installStorage(true));
    await nextPass();
    const { memory } = page;
    // Hold the next folder save, the one the drop below starts.
    const local = memory.api.local as unknown as { set: (items: object) => Promise<void> };
    const set = local.set.bind(local);
    let landSave: () => void = () => {};
    local.set = async (items) => {
      if (StorageKeys.FOLDER_DATA_DEEPSEEK in items) {
        local.set = set;
        await new Promise<void>((resolve) => (landSave = resolve));
      }
      return set(items);
    };

    const target = ROWS[1];
    const transfer = fakeTransfer({ 'text/uri-list': 'https://chat.deepseek.com/' });
    const drag = (type: string, at: EventTarget) => {
      const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
      Object.defineProperties(event, { dataTransfer: { value: transfer }, clientY: { value: 10 } });
      at.dispatchEvent(event);
    };
    drag('dragstart', document.querySelector(`.list a[href$="${target.id}"] .title`)!);
    const folder = document
      .querySelector(SECTION)!
      .shadowRoot!.querySelector('.gv-floating-folder-panel__folder-header')!;
    drag('dragover', folder);
    drag('drop', folder);
    await settle(10);

    await page.setPlugin(false);
    await settle(5);
    await page.setPlugin(true);
    await nextPass();
    // The successor waits for the save, so it cannot load the bucket without it.
    expect(filed(page)).toEqual(filedIds(DATA));

    landSave();
    await nextPass();
    await nextPass();

    expect(page.stored().folderContents.f1.map((entry) => entry.conversationId)).toContain(
      `deepseek:conv:${target.id}`,
    );
    const sections = document.querySelectorAll(SECTION);
    expect(sections).toHaveLength(1);
    expect(
      [...sections[0].shadowRoot!.querySelectorAll('a.gv-floating-folder-panel__conv-title')].map(
        (title) => title.getAttribute('href'),
      ),
    ).toContain(`https://chat.deepseek.com/a/chat/s/${target.id}`);
    expect(siteFolderLeases('deepseek')).toBe(1);
  });
});
