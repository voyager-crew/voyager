// @vitest-environment-options { "url": "https://aistudio.google.com/prompts/new_chat" }
import { afterEach, expect, it, vi } from 'vitest';

import { mountAiStudioChat } from '@/features/plugins/builtin/googleAiLocalBridge/__tests__/aiStudioFixture';
import {
  readReplyAfter,
  readReplyMedia,
} from '@/features/plugins/builtin/googleAiLocalBridge/aistudio/turnReaders';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';

import { loadConversationReader } from '../readers';

afterEach(() => {
  document.body.replaceChildren();
  document.title = '';
  history.replaceState(null, '', '/prompts/new_chat');
  vi.restoreAllMocks();
});

it('follows a new AI Studio prompt through generation and save, without treating thought steps as answers', async () => {
  const page = mountAiStudioChat();
  const reader = await loadConversationReader(requireBundledSiteAdapter('aistudio'));
  expect(reader.identity().conversationId).toBeNull();
  const field = reader.composer();
  if (!(field instanceof HTMLTextAreaElement)) throw new Error('Missing prompt');
  field.value = 'question';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  reader.sendButton()?.click();
  expect(reader.read().generating).toBe(true);
  page.finish('image');
  page.save('saved-prompt');
  const { identity, messages, generating } = reader.read();
  expect(identity.conversationId).toBe('saved-prompt');
  expect(generating).toBe(false);
  expect(messages).toHaveLength(3);
  const [prompt, thought, answer] = messages;
  const reply = readReplyAfter(prompt.key ?? '') ?? [];
  expect(reply.map(({ key }) => key)).toEqual([thought.key, answer.key]);
  expect(reader.content(prompt).text).toBe('question');
  expect(reader.content(thought)).toMatchObject({ text: '', thoughts: [thought.host] });
  expect(reader.content(answer).images[0]).toBe(readReplyMedia(reply)[0].element);
  expect(messages.slice(1).every((m) => m.role === 'assistant' && m.prompt === prompt.host)).toBe(
    true,
  );
  history.replaceState(null, '', '/u/1/prompts/saved-prompt');
  const before = reader.identity();
  expect(before.conversationId).toBe(identity.conversationId);
  history.replaceState(null, '', '/u/2/prompts/saved-prompt');
  expect(reader.identity().accountKey).not.toBe(before.accountKey);
});

it('uses the same mounted turns for diagnostics and Bridge when only loose selector matches remain', async () => {
  document.body.innerHTML =
    '<aside><div data-turn-role="User" id="old"></div><div data-turn-role="Model"></div></aside>';
  const reader = await loadConversationReader(requireBundledSiteAdapter('aistudio'));
  expect(reader.read().messages).toHaveLength(0);
  expect(readReplyAfter('old')).toBeNull();
});
