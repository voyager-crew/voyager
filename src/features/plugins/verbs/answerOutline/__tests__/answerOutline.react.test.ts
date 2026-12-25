// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
/**
 * The Gemini answer outline on the new Gemini web app (#1113), with the parameters its shipped
 * plugin manifest contributes. A structured React reply must get an outline before its action bar.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { shouldSkipElement, stripExportArtifacts } from '@/core/utils/messageContent';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import plugin from '@/features/plugins/catalog/sites/gemini/plugins/answer-outline/plugin.json';
import { renderNativeParams } from '@/features/plugins/manifest/nativeParamSettings';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import type { SettingsSchema } from '@/features/plugins/types';
import {
  chatArticle,
  mountConversation,
  turn,
} from '@/pages/content/timestamp/__tests__/reactTimestampFixture';

import { answerOutlinePrimitive } from '../index';

/** The parameters the packaged Gemini plugin runs with. */
function shippedParams(): Record<string, string> {
  const [operation] = plugin.contributes.domOps;
  const params = renderNativeParams(
    operation.params,
    plugin.contributes.settings as SettingsSchema,
    {},
  );
  if (!params.success) throw new Error('The shipped answer outline settings are invalid');
  const validated = answerOutlinePrimitive.validateParams(params.data);
  if (!validated.success) throw new Error('The shipped answer outline parameters are invalid');
  return validated.data as Record<string, string>;
}

let scope: PluginScope;

beforeEach(() => {
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('outlines a structured reply of a React conversation', async () => {
  vi.useFakeTimers();
  mountConversation(chatArticle(turn('Question', 'r_1111111111111111', null)));
  // A reply with two headings, in the React reply's place in the suite's fixture.
  document.querySelector('[data-model-response-turn-id]')!.innerHTML =
    '<div><h2>First</h2><p>Alpha</p><h2>Second</h2><p>Beta</p></div>';

  answerOutlinePrimitive.activate(scope, shippedParams(), {
    doc: document,
    pluginId: 'voyager.gemini-answer-outline',
    settings: {},
    setTargetCounter: vi.fn(),
    adapter: requireBundledSiteAdapter('gemini'),
  });
  // The first pass runs at once; the observer refreshes 80 ms after a change.
  await vi.advanceTimersByTimeAsync(200);

  const reply = document.querySelector('section[data-test-id="model-response"]')!;
  const outline = reply.querySelector('.gv-answer-outline');
  expect(outline).not.toBeNull();
  expect(outline?.nextElementSibling?.getAttribute('data-testid')).toBe('chat-response-action-bar');

  // It repeats the headings, so exports and forks leave it out.
  const copy = reply.cloneNode(true) as HTMLElement;
  stripExportArtifacts(copy);
  expect(copy.textContent!.match(/First/g)).toHaveLength(1);
  expect(shouldSkipElement(outline!)).toBe(true);
});
