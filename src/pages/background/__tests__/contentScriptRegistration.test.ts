import { describe, expect, it, vi } from 'vitest';

import {
  type ContentScriptRegistry,
  registerContentScripts,
  unregisterRegisteredContentScripts,
} from '../contentScriptRegistration';

/** Mimics Chrome: one unknown id rejects the whole call and removes nothing. */
function fakeRegistry(initial: readonly string[]) {
  const registered = new Set(initial);
  const scripting: ContentScriptRegistry = {
    getRegisteredContentScripts: vi.fn(async () =>
      [...registered].map((id) => ({ id, js: [], matches: [] })),
    ) as unknown as ContentScriptRegistry['getRegisteredContentScripts'],
    unregisterContentScripts: vi.fn(async (filter?: { ids?: string[] }) => {
      const ids = filter?.ids ?? [];
      const missing = ids.find((id) => !registered.has(id));
      if (missing) throw new Error(`Nonexistent script ID '${missing}'`);
      for (const id of ids) registered.delete(id);
    }) as unknown as ContentScriptRegistry['unregisterContentScripts'],
  };
  return { scripting, registered };
}

describe('unregisterRegisteredContentScripts', () => {
  it('drops only the ids that exist so a never-registered companion cannot block the batch', async () => {
    const { scripting, registered } = fakeRegistry(['gv-plugin-content-script', 'gv-other']);

    const removed = await unregisterRegisteredContentScripts(scripting, [
      'gv-plugin-content-script',
      'gv-plugin-embedded-content-script',
      'gv-plugin-claude-usage-main',
    ]);

    expect(removed).toEqual(['gv-plugin-content-script']);
    expect([...registered]).toEqual(['gv-other']);
    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: ['gv-plugin-content-script'],
    });
  });

  it('is a no-op when none of the ids are registered', async () => {
    const { scripting } = fakeRegistry(['gv-other']);
    await expect(
      unregisterRegisteredContentScripts(scripting, ['gv-plugin-content-script']),
    ).resolves.toEqual([]);
    expect(scripting.unregisterContentScripts).not.toHaveBeenCalled();
  });

  it('unregisters one id at a time when the registry cannot be listed, so an absent id blocks nothing', async () => {
    const { scripting, registered } = fakeRegistry(['gv-plugin-content-script']);
    (scripting.getRegisteredContentScripts as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('boom'),
    );

    await expect(
      unregisterRegisteredContentScripts(scripting, [
        'gv-plugin-content-script',
        'gv-plugin-embedded-content-script',
      ]),
    ).resolves.toEqual(['gv-plugin-content-script']);
    expect(registered.size).toBe(0);
  });
});

/**
 * Mimics Safari after it failed to load its saved registrations: it lists
 * nothing, yet a persistent registration of a saved id collides with the row.
 */
function safariWithStaleRows(staleIds: readonly string[]) {
  const stale = new Set(staleIds);
  const registered = new Map<string, chrome.scripting.RegisteredContentScript>();
  const registerContentScripts = vi.fn(
    async (scripts: chrome.scripting.RegisteredContentScript[]) => {
      if (scripts.some((script) => script.persistAcrossSessions && stale.has(script.id))) {
        throw new Error(
          'Invalid call to scripting.registerContentScripts(). Failed to add content script.',
        );
      }
      for (const script of scripts) registered.set(script.id, script);
    },
  );
  return { scripting: { registerContentScripts }, registered };
}

const pluginScript = (id: string): chrome.scripting.RegisteredContentScript => ({
  id,
  js: ['assets/loader.js'],
  matches: ['https://chatgpt.com/*'],
  persistAcrossSessions: true,
});

describe('registerContentScripts', () => {
  it('registers a script Safari still holds a stale saved row for, for this session', async () => {
    const { scripting, registered } = safariWithStaleRows(['gv-plugin-content-script']);

    await registerContentScripts(
      scripting,
      [pluginScript('gv-plugin-content-script'), pluginScript('gv-plugin-embedded')],
      'safari',
    );

    expect(registered.get('gv-plugin-content-script')).toMatchObject({
      matches: ['https://chatgpt.com/*'],
      persistAcrossSessions: false,
    });
    expect(registered.has('gv-plugin-embedded')).toBe(true);
  });

  it('keeps registrations persistent when Safari accepts them', async () => {
    const { scripting, registered } = safariWithStaleRows([]);

    await registerContentScripts(scripting, [pluginScript('gv-plugin-content-script')], 'safari');

    expect(scripting.registerContentScripts).toHaveBeenCalledTimes(1);
    expect(registered.get('gv-plugin-content-script')?.persistAcrossSessions).toBe(true);
  });

  it('leaves Chrome failures to the caller without a second attempt', async () => {
    const { scripting, registered } = safariWithStaleRows(['gv-plugin-content-script']);

    await expect(
      registerContentScripts(scripting, [pluginScript('gv-plugin-content-script')], 'chrome'),
    ).rejects.toThrow('Failed to add content script');

    expect(scripting.registerContentScripts).toHaveBeenCalledTimes(1);
    expect(registered.size).toBe(0);
  });

  it('treats a registration without persistAcrossSessions as persistent', async () => {
    const { scripting, registered } = safariWithStaleRows(['gv-plugin-content-script']);
    const { persistAcrossSessions: _omitted, ...defaulted } = pluginScript(
      'gv-plugin-content-script',
    );
    // Safari applies the API default, so the omitted flag hits the stale row like an explicit one.
    scripting.registerContentScripts.mockImplementationOnce(async () => {
      throw new Error('Failed to add content script.');
    });

    await registerContentScripts(scripting, [defaulted], 'safari');

    expect(registered.get('gv-plugin-content-script')?.persistAcrossSessions).toBe(false);
  });

  it('still rejects when the session retry fails too, as for an invalid match pattern', async () => {
    const error = new Error('Invalid match pattern');
    const scripting = { registerContentScripts: vi.fn(async () => Promise.reject(error)) };

    await expect(
      registerContentScripts(scripting, [pluginScript('gv-plugin-content-script')], 'safari'),
    ).rejects.toBe(error);
    expect(scripting.registerContentScripts).toHaveBeenCalledTimes(2);
    expect(scripting.registerContentScripts).toHaveBeenLastCalledWith([
      expect.objectContaining({ persistAcrossSessions: false }),
    ]);
  });

  it('does not retry a session registration Safari refuses', async () => {
    const error = new Error('Invalid match pattern');
    const scripting = { registerContentScripts: vi.fn(async () => Promise.reject(error)) };

    await expect(
      registerContentScripts(
        scripting,
        [{ ...pluginScript('gv-session'), persistAcrossSessions: false }],
        'safari',
      ),
    ).rejects.toBe(error);
    expect(scripting.registerContentScripts).toHaveBeenCalledTimes(1);
  });
});
