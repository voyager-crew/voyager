import { describe, expect, it } from 'vitest';

import { OP_NAMES, type BridgeSite } from '@/features/bridge/protocol';
import { AISTUDIO_BRIDGE_CONFIG } from '@/features/plugins/builtin/googleAiLocalBridge/aistudio';
import { FLOW_BRIDGE_CONFIG } from '@/features/plugins/builtin/googleAiLocalBridge/flow';
import { FLOWMUSIC_BRIDGE_CONFIG } from '@/features/plugins/builtin/googleAiLocalBridge/flowmusic';
import { GEMINI_BRIDGE_CONFIG } from '@/features/plugins/builtin/googleAiLocalBridge/gemini';
import { NOTEBOOKLM_BRIDGE_CONFIG } from '@/features/plugins/builtin/googleAiLocalBridge/notebooklm';
import type { SiteBridgeConfig } from '@/features/plugins/builtin/googleAiLocalBridge/shared/runtime';

import { BRIDGE_SITE_TABLE } from '../bridgeSites';
import { SUPPORTED_BRIDGE_OPS, siteSupportsOp } from '../dispatcherConfig';

const configs = {
  gemini: GEMINI_BRIDGE_CONFIG,
  aistudio: AISTUDIO_BRIDGE_CONFIG,
  notebooklm: NOTEBOOKLM_BRIDGE_CONFIG,
  flow: FLOW_BRIDGE_CONFIG,
  flowmusic: FLOWMUSIC_BRIDGE_CONFIG,
} satisfies Record<Exclude<BridgeSite, 'chatgpt'>, SiteBridgeConfig>;

describe('Bridge capabilities match packaged handlers', () => {
  it('keeps the ChatGPT CLI operation set separate from its remote-only policy', () => {
    expect(BRIDGE_SITE_TABLE.chatgpt.bundledAllow).toEqual([]);
    expect(new Set(SUPPORTED_BRIDGE_OPS)).toEqual(new Set(OP_NAMES));
    expect([...SUPPORTED_BRIDGE_OPS].at(-1)).toBe('catalog.refresh');
    expect(OP_NAMES.filter((op) => !siteSupportsOp('chatgpt', op))).toEqual([
      'model.inspect',
      'tools.select',
    ]);
  });

  for (const [site, config] of Object.entries(configs)) {
    it(site, () => {
      const meta = Object.values(BRIDGE_SITE_TABLE).find((entry) => entry.site === site);
      if (!meta) throw new Error('Unregistered bridge site');
      const implemented = new Set([
        'conversation.open',
        'conversation.close',
        'catalog.refresh',
        ...Object.keys(config.handlers),
      ]);
      expect(new Set(meta.bundledAllow)).toEqual(implemented);
      expect(
        new Set(Array.from(SUPPORTED_BRIDGE_OPS).filter((op) => siteSupportsOp(meta.site, op))),
      ).toEqual(implemented);
    });
  }
});
