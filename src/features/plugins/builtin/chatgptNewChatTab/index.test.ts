// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://chatgpt.com/" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { DEFAULT_ENABLED_PLUGIN_IDS } from '@/features/plugins/storage/pluginDefaults';

import { activateChatGptNewChatTab } from './index';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: () => true }));

const HOSTS = ['https://chatgpt.com/*', 'https://chat.openai.com/*'];
let scope: PluginScope;
let open: ReturnType<typeof vi.spyOn>;

function press(selector: string, type: string, button: number): boolean {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button });
  document.querySelector(selector)!.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  // Live ChatGPT, December 2026.
  document.body.innerHTML = `<nav>
    <button type="button" data-initial-home-action="new-chat"><span id="label">New chat</span></button>
    <button type="button" data-initial-home-action="explore"><span id="explore">More</span></button>
    <a href="/"><span id="link">Home</span></a>
  </nav>`;
  open = vi.spyOn(window, 'open').mockReturnValue(null);
  scope = new PluginScope();
  activateChatGptNewChatTab(scope);
});

afterEach(async () => {
  await scope.dispose();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

describe('voyager.chatgpt-new-chat-tab', () => {
  it('is listed for ChatGPT only and is off until switched on', async () => {
    const plugin = (await new BuiltinPluginSource().list()).find(
      ({ id }) => id === 'voyager.chatgpt-new-chat-tab',
    );
    expect(plugin?.matches).toEqual(HOSTS);
    expect(DEFAULT_ENABLED_PLUGIN_IDS).not.toContain('voyager.chatgpt-new-chat-tab');
  });

  it.each([
    ['/c/chat-one?model=gpt-6#end', 'https://chatgpt.com/'],
    ['/g/g-abc-helper', 'https://chatgpt.com/'],
    ['/u/2/c/chat-one', 'https://chatgpt.com/u/2/'],
  ])('opens one new chat tab from %s', (path, url) => {
    history.replaceState(null, '', path);
    expect(press('#label', 'mousedown', 1)).toBe(true);
    expect(press('#label', 'auxclick', 1)).toBe(true);
    expect(open.mock.calls).toEqual([[url, '_blank', 'noopener']]);
  });

  it('leaves other clicks, other buttons and real links alone', () => {
    expect(press('#label', 'mousedown', 0)).toBe(false);
    expect(press('#label', 'click', 0)).toBe(false);
    expect(press('#label', 'auxclick', 2)).toBe(false);
    expect(press('#explore', 'auxclick', 1)).toBe(false);
    expect(press('#link', 'auxclick', 1)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('stops when switched off', async () => {
    await scope.dispose();
    expect(press('#label', 'auxclick', 1)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});
