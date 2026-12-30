import { act } from 'react';

import { describe, expect, it, vi } from 'vitest';

import { BundledCatalogPluginSource } from '@/features/plugins/sources/BundledCatalogPluginSource';

import {
  container,
  nativeSetSliderValue,
  pluginState,
  renderSettings,
  setPluginSetting,
} from './pluginManagerHarness';

const plugins = (await new BundledCatalogPluginSource().list()).filter(
  (plugin) => plugin.contributes.settings?.fontSize?.type === 'number',
);

it('cancels a draft and clamps typed Enterprise percentages on blur', async () => {
  const plugin = plugins.find((item) => item.id === 'voyager.gemini-enterprise-chat-font-size')!;
  pluginState.current = {
    [plugin.id]: { enabled: true, installedAt: 0, settings: { fontSize: 140 } },
  };
  await renderSettings(plugin);
  const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
  act(() => {
    input.focus();
    nativeSetSliderValue(input, 12);
  });
  act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(input.value).toBe('140');
  for (const [draft, expected] of [
    [999, 150],
    [1, 80],
  ]) {
    act(() => {
      input.focus();
      nativeSetSliderValue(input, draft);
    });
    act(() => input.blur());
    act(() => vi.advanceTimersByTime(200));
    expect(setPluginSetting).toHaveBeenLastCalledWith(plugin.id, 'fontSize', expected);
  }
});

describe.each(plugins)('$name font size', (plugin) => {
  it('saves a typed value only on Enter, preserves it on reopen, and resets only the font size', async () => {
    pluginState.current = {
      [plugin.id]: {
        enabled: true,
        installedAt: 0,
        settings: { fontSizeEnabled: true, fontSize: 117, lineHeight: 165 },
      },
    };
    await renderSettings(plugin);
    const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    const track = container.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(input.value).toBe('117');
    expect(track.value).toBe('117');
    act(() => {
      input.focus();
      nativeSetSliderValue(input, 102);
    });
    act(() => vi.advanceTimersByTime(200));
    expect(setPluginSetting).not.toHaveBeenCalled();
    expect(track.value).toBe('117');
    act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(track.value).toBe('102');
    act(() => vi.advanceTimersByTime(200));
    expect(setPluginSetting).toHaveBeenLastCalledWith(plugin.id, 'fontSize', 102);

    const reset = container.querySelector<HTMLButtonElement>(
      'button[aria-label="themeColorReset (100%)"]',
    )!;
    act(() => reset.click());
    expect(input.value).toBe('100');
    expect(track.value).toBe('100');
    act(() => vi.advanceTimersByTime(200));
    expect(setPluginSetting).toHaveBeenLastCalledWith(plugin.id, 'fontSize', 100);
  });
});

describe.each(plugins.filter((plugin) => plugin.contributes.settings?.fontSize?.enabledBy))(
  '$name optional font size',
  (plugin) => {
    it('keeps disabled controls inert', async () => {
      pluginState.current = {
        [plugin.id]: {
          enabled: true,
          installedAt: 0,
          settings: { fontSizeEnabled: true, fontSize: 102 },
        },
      };
      await renderSettings(plugin);
      const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
      const track = container.querySelector<HTMLInputElement>('input[type="range"]')!;
      const toggle = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      act(() => toggle.click());
      expect(input.disabled).toBe(true);
      expect(track.disabled).toBe(true);
      expect(
        container.querySelector<HTMLButtonElement>('button[aria-label="themeColorReset (100%)"]')!
          .disabled,
      ).toBe(true);
      expect(input.value).toBe('102');
    });
  },
);
