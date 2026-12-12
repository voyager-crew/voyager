// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://chatgpt.com/" }
/**
 * Turning ChatGPT's folders off through `PluginHost`: at every point of their
 * start-up, and with ChatGPT's row menu open or closing.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { initI18n } from '@/utils/i18n';

import { siteFolderLeases } from '../siteSession';
import { type SidebarFixture, mountSidebarFixture } from './chatgpt/chatgptSidebarFixture';
import {
  DATA,
  ENTRY,
  FAB,
  FILED_ATTRIBUTE,
  PANEL,
  PICKER,
  type Page,
  ROWS,
  SECTION,
  TARGET,
  installStorage,
  nextPass,
  openPage,
  restoreStorage,
} from './chatgptHarness';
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
let sidebar: SidebarFixture;

/** Nothing of the folders is on the page, no folder session is held, and a menu gets no entry. */
async function expectGone(): Promise<void> {
  expect(document.querySelector(SECTION)).toBeNull();
  expect(document.querySelector(FAB)).toBeNull();
  expect(document.querySelector(PANEL)).toBeNull();
  expect(document.querySelector(PICKER)).toBeNull();
  expect(document.querySelector(ENTRY)).toBeNull();
  expect(document.querySelector(`[${FILED_ATTRIBUTE}]`)).toBeNull();
  expect(siteFolderLeases('chatgpt')).toBe(0);
  const menu = sidebar.openMenu(TARGET.id);
  await nextPass();
  expect(menu.querySelector(ENTRY)).toBeNull();
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

beforeAll(async () => {
  installStorage(false);
  await initI18n();
  restoreStorage();
});

beforeEach(() => {
  history.replaceState(null, '', '/');
  sidebar = mountSidebarFixture(ROWS);
});

afterEach(async () => {
  await page?.close();
  page = null;
  sidebar.destroy();
  document.body.replaceChildren();
  restoreStorage();
  vi.restoreAllMocks();
});

describe('ChatGPT folders turned off', () => {
  it('leaves nothing behind when turned off during any await of its start-up', async () => {
    await expectNothingLeftAtEveryRead({
      open: (settings) => openPage(installStorage(false, settings)),
      section: SECTION,
      data: DATA,
      expectGone,
    });
  });

  it("takes its entry out of ChatGPT's open menu and stops adding one", async () => {
    page = await openPage(installStorage(undefined));
    await nextPass();
    const menu = sidebar.openMenu(TARGET.id);
    await nextPass();
    expect(menu.querySelectorAll(ENTRY)).toHaveLength(1);

    await page.setPlugin(false);
    await nextPass();

    expect(menu.querySelector(ENTRY)).toBeNull();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextPass();
    await expectGone();
  });

  it('opens no picker when turned off while the menu is still closing', async () => {
    page = await openPage(installStorage(undefined));
    await nextPass();
    const menu = sidebar.openMenu(TARGET.id, { exitFrames: 5 });
    await nextPass();
    // Focus never returns to the trigger, so the move still waits when the folders go off.
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {});
    menu.querySelector<HTMLElement>(ENTRY)!.click();

    await page.setPlugin(false);
    // Past the frames a closing menu is waited for.
    for (let i = 0; i < 40; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    await nextPass();

    expect(document.querySelector(PICKER)).toBeNull();
    expect(filedIds(page.stored())).toEqual(filedIds(DATA));
  });
});
