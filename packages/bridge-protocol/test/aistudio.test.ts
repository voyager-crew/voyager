/**
 * Protocol 0.7.0: the `aistudio` site, its run settings on `model.select`, the
 * model a new chat opens with, and the placeholder ids `composer.send` marks.
 */
import { describe, expect, it } from 'vitest';

import {
  isBridgeSite,
  MAX_SYSTEM_INSTRUCTION_LENGTH,
  validateOpParams,
  validateOpResult,
} from '../src';

const PROMPT_ID = '11XVTPnE30jhqOL4MF9fogEyHKkw4_nES';

describe('aistudio protocol additions', () => {
  it('names aistudio as a bridge site', () => {
    expect(isBridgeSite('aistudio')).toBe(true);
    expect(
      validateOpParams('turns.read', { site: 'aistudio', conversationId: PROMPT_ID, latest: true })
        .ok,
    ).toBe(true);
  });

  it('opens a new chat with a model id, and refuses one on an existing chat', () => {
    expect(
      validateOpParams('conversation.open', { site: 'aistudio', new: true, model: 'lyria-3.5' }),
    ).toEqual({ ok: true, value: { site: 'aistudio', new: true, model: 'lyria-3.5' } });
    for (const model of ['', 'a b', '../x', '-lead', 'x'.repeat(129)]) {
      expect(validateOpParams('conversation.open', { new: true, model }).ok).toBe(false);
    }
    const existing = validateOpParams('conversation.open', {
      conversationId: PROMPT_ID,
      model: 'gemini-4-neon',
    });
    expect(existing.ok).toBe(false);
  });

  it('carries AI Studio run settings on model.select options', () => {
    const options = {
      aspectRatio: '16:9',
      duration: '4',
      count: 2,
      resolution: '1K',
      systemInstruction: '',
      outputFormat: 'images-only',
      background: 'transparent',
    };
    expect(
      validateOpParams('model.select', {
        site: 'aistudio',
        target: { mode: 'chat', model: 'gemini-nano-banana-3', thinking: 'high' },
        options,
      }),
    ).toEqual({
      ok: true,
      value: {
        site: 'aistudio',
        target: { mode: 'chat', model: 'gemini-nano-banana-3', thinking: 'high' },
        options,
      },
    });
    for (const bad of [
      { background: 'clear' },
      { resolution: 'x'.repeat(33) },
      { outputFormat: '' },
      { systemInstruction: 'x'.repeat(MAX_SYSTEM_INSTRUCTION_LENGTH + 1) },
    ]) {
      const result = validateOpParams('model.select', {
        target: { mode: 'chat', model: 'm' },
        options: bad,
      });
      expect(result.ok).toBe(false);
    }
  });

  it('carries the Flow Music Ghostwriter and Producer choices', () => {
    const target = { mode: 'chat', model: 'Lyria 3.5' };
    const options = { ghostwriter: 'pro', producer: 'fast' };
    expect(validateOpParams('model.select', { site: 'flowmusic', target, options })).toEqual({
      ok: true,
      value: { site: 'flowmusic', target, options },
    });
    for (const bad of [{ ghostwriter: 'deluxe' }, { producer: 'slow' }]) {
      expect(validateOpParams('model.select', { target, options: bad }).ok).toBe(false);
    }
  });

  it('marks a placeholder conversation id on composer.send', () => {
    const base = {
      conversationId: 'aistudio-new-chat',
      url: 'https://aistudio.google.com/prompts/new_chat',
      userTurnKey: 'turn-1',
    };
    expect(validateOpResult('composer.send', { ...base, ephemeral: true })).toEqual({
      ok: true,
      value: { ...base, ephemeral: true },
    });
    expect(validateOpResult('composer.send', base)).toEqual({ ok: true, value: base });
    expect(validateOpResult('composer.send', { ...base, ephemeral: 'yes' }).ok).toBe(false);
  });

  it('reports the id a conversation got after its reply on turns.waitReply', () => {
    const base = { assistantTurnKey: 'turn-2', status: 'complete', elapsedMs: 10, evidence: {} };
    const conversation = {
      conversationId: PROMPT_ID,
      url: `https://aistudio.google.com/prompts/${PROMPT_ID}`,
    };
    expect(validateOpResult('turns.waitReply', { ...base, conversation })).toEqual({
      ok: true,
      value: { ...base, conversation },
    });
    for (const bad of [
      { conversationId: 'a/b', url: conversation.url },
      { conversationId: PROMPT_ID, url: 'http://aistudio.google.com/' },
      { conversationId: PROMPT_ID },
    ]) {
      expect(validateOpResult('turns.waitReply', { ...base, conversation: bad }).ok).toBe(false);
    }
  });
});
