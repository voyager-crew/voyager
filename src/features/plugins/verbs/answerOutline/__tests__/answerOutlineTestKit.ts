import { vi } from 'vitest';

import type { PluginScope } from '../../../runtime/pluginScope';
import { answerOutlinePrimitive } from '../index';

export const outline = '.gv-answer-outline';
export const mark = 'data-gv-answer-outline-target';
export const questions = '<h2>第 1 题</h2><h2>第 2 题</h2>';

export function activate(
  scope: PluginScope,
  params: Record<string, string> = { content: 'message-content', actions: 'message-actions' },
) {
  answerOutlinePrimitive.activate(scope, params, {
    doc: document,
    pluginId: 'test',
    settings: {},
    setTargetCounter: vi.fn(),
    adapter: {
      id: 'test',
      label: 'test',
      matches: [],
      selectors: { assistantTurn: 'model-response' },
      capabilities: new Set(),
      theme: { hostSelector: 'html', lightSelector: '.light', darkSelector: '.dark' },
    },
  });
}

export async function flush() {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(100);
}
