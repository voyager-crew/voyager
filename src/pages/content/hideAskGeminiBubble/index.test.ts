// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app" }
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { createOfficialAdmission } from '@/features/plugins/runtime/officialAdmission';
import { OFFICIAL_PLUGIN_IDS } from '@/features/plugins/sites/featureOwners';
import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';
import type { LegacySettingSnapshot } from '@/features/plugins/storage/legacySettingBindings';
import type { PluginManifest } from '@/features/plugins/types';
import { elementValue } from '@/tests/pseudoElementPaint';

const KEY = StorageKeys.HIDE_ASK_GEMINI_BUBBLE;
const ID = OFFICIAL_PLUGIN_IDS.geminiHideAskGeminiBubble;
let plugin: PluginManifest;
let hosts: PluginHost[] = [];

function startHost(load: () => Promise<LegacySettingSnapshot>) {
  let changed: ((changes: LegacySettingSnapshot) => void) | null = null;
  const admission = createOfficialAdmission();
  admission.admit('gemini', 'hideAskGeminiBubble');
  const host = new PluginHost({
    url: location.href,
    doc: document,
    admission,
    isTopFrame: true,
    sources: [{ id: 'bundled', list: async () => [plugin] }],
    legacySettings: {
      load,
      subscribe(listener) {
        changed = listener;
        return () => {
          changed = null;
        };
      },
    },
    requestCatalogRefresh: () => {},
  });
  hosts.push(host);
  return { host, fire: (value: boolean) => changed?.({ [KEY]: value }) };
}
const mounted = () => Boolean(document.querySelector(`style[data-gv-plugin="${ID}"]`));

const askMenu = () => document.querySelector('highlight-to-ask-menu')!;
const askPane = () => document.querySelector('#ask-pane')!;
const askBox = () => document.querySelector('#ask-box')!;

beforeEach(async () => {
  plugin = (await new BundledCatalogPluginSource().list()).find((item) => item.id === ID)!;
  expect(plugin).toBeDefined();
  document.head.replaceChildren();
  document.body.innerHTML = `
    <div class="cdk-overlay-container">
      <div class="cdk-overlay-connected-position-bounding-box" id="ask-box">
        <div class="cdk-overlay-pane" id="ask-pane">
          <highlight-to-ask-menu>
            <button type="button">Ask Gemini</button>
            <button type="button">问问 Gemini</button>
          </highlight-to-ask-menu>
        </div>
      </div>
      <div class="cdk-overlay-pane" id="other-pane" role="dialog"><div role="menu">Share</div></div>
    </div>
    <button type="button" data-test-id="immersive-floating-chat-fab" aria-label="Ask Gemini">Ask Gemini</button>
    <user-selection-chip>quoted</user-selection-chip>
    <div class="gv-selection-toolbar"><button class="gv-selection-action" type="button">Quote</button></div>
    <p id="copy-target">Selectable sentence</p>
  `;
  (chrome.storage.local.get as unknown as Mock).mockResolvedValue({ gvPluginsState: {} });
});

afterEach(async () => {
  hosts.splice(0).forEach((host) => host.stop());
  await vi.waitFor(() => expect(mounted()).toBe(false));
  vi.restoreAllMocks();
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe('the packaged Ask Gemini bubble plugin', () => {
  it('keeps a standalone menu rule for Firefox versions without :has()', async () => {
    const { host } = startHost(async () => ({ [KEY]: true }));
    await host.start();
    await vi.waitFor(() => expect(mounted()).toBe(true));
    const style = document.querySelector<HTMLStyleElement>(`style[data-gv-plugin="${ID}"]`);
    // One unsupported selector invalidates the entire comma-separated rule.
    const rules = Array.from(style?.sheet?.cssRules ?? []);
    expect(
      rules.some(
        (rule) =>
          rule instanceof CSSStyleRule &&
          rule.selectorText === 'highlight-to-ask-menu' &&
          rule.style.getPropertyValue('display') === 'none',
      ),
    ).toBe(true);
  });

  it('hides the selection menu and its overlay chrome, and restores them when the switch turns off', async () => {
    const { host, fire } = startHost(async () => ({ [KEY]: true }));
    await host.start();
    await vi.waitFor(() => expect(mounted()).toBe(true));

    expect(elementValue(askMenu(), 'display')).toBe('none');
    expect(elementValue(askPane(), 'display')).toBe('none');
    expect(elementValue(askBox(), 'display')).toBe('none');

    expect(elementValue(document.querySelector('#other-pane')!, 'display')).toBeNull();
    expect(elementValue(document.querySelector('.gv-selection-toolbar')!, 'display')).toBeNull();
    expect(elementValue(document.querySelector('.gv-selection-action')!, 'display')).toBeNull();
    expect(
      elementValue(
        document.querySelector('[data-test-id="immersive-floating-chat-fab"]')!,
        'display',
      ),
    ).toBeNull();
    expect(elementValue(document.querySelector('user-selection-chip')!, 'display')).toBeNull();
    expect(elementValue(document.querySelector('#copy-target')!, 'user-select')).toBeNull();

    const copyTarget = document.querySelector('#copy-target')!;
    const range = document.createRange();
    range.selectNodeContents(copyTarget);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selection.toString()).toBe('Selectable sentence');

    fire(false);
    await vi.waitFor(() => expect(mounted()).toBe(false));
    expect(elementValue(askMenu(), 'display')).toBeNull();
    expect(elementValue(askPane(), 'display')).toBeNull();
    expect(selection.toString()).toBe('Selectable sentence');

    fire(true);
    await vi.waitFor(() => expect(mounted()).toBe(true));
    host.stop();
    await vi.waitFor(() => expect(mounted()).toBe(false));
    fire(true);
    expect(mounted()).toBe(false);
  });

  it('stays off when the setting was never stored', async () => {
    const { host } = startHost(async () => ({}));
    await host.start();
    expect(mounted()).toBe(false);
    expect(elementValue(askMenu(), 'display')).toBeNull();
  });

  it('hides the menu but keeps a same-pane sibling button when the overlay is shared', async () => {
    document
      .querySelector('#ask-pane')!
      .insertAdjacentHTML(
        'beforeend',
        '<button type="button" id="overlay-sibling">Share selection</button>',
      );
    const sibling = document.querySelector('#overlay-sibling') as HTMLButtonElement;
    const clicks = vi.fn();
    sibling.addEventListener('click', clicks);

    const { host } = startHost(async () => ({ [KEY]: true }));
    await host.start();
    await vi.waitFor(() => expect(mounted()).toBe(true));

    expect(elementValue(askMenu(), 'display')).toBe('none');
    expect(elementValue(askPane(), 'display')).toBeNull();
    expect(elementValue(askBox(), 'display')).toBeNull();

    sibling.click();
    expect(clicks).toHaveBeenCalledOnce();
    host.stop();
  });

  it('stays stopped when the enabled startup read lands after stop', async () => {
    let resolveRead!: (value: LegacySettingSnapshot) => void;
    const { host } = startHost(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );
    const starting = host.start();
    await vi.waitFor(() => expect(resolveRead).toBeTypeOf('function'));
    host.stop();
    resolveRead({ [KEY]: true });
    await starting;
    expect(mounted()).toBe(false);
  });
});
