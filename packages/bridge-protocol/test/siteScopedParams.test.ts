import { expect, it } from 'vitest';

import { validateOpParams } from '../src';

it('preserves explicit site across every content op and rejects invalid site names', () => {
  const fixtures = [
    ['conversation.ready', {}],
    ['model.inspect', {}],
    ['model.select', { target: { preset: 'auto' } }],
    ['tools.select', { tools: [] }],
    [
      'composer.attach',
      {
        blobs: [
          { blobId: 'b1', name: 'x.txt', size: 1, sha256: '0'.repeat(64), mime: 'text/plain' },
        ],
      },
    ],
    ['composer.send', { text: 'hello' }],
    ['turns.waitReply', { conversationId: 'c1', afterUserTurnKey: 't1' }],
    ['turns.approve', { conversationId: 'c1', afterUserTurnKey: 't1', choice: 'once' }],
    ['turns.read', { conversationId: 'c1', latest: true }],
    [
      'files.download',
      {
        conversationId: 'c1',
        assistantTurnKey: 't2',
        candidate: { kind: 'media', label: 'asset', controlRef: 'ref' },
      },
    ],
  ] as const;
  for (const [op, params] of fixtures) {
    expect(validateOpParams(op, { ...params, site: 'gemini' })).toMatchObject({
      ok: true,
      value: { site: 'gemini' },
    });
    expect(validateOpParams(op, { ...params, site: 'invalid' }).ok).toBe(false);
    expect(validateOpParams(op, params)).toMatchObject({ ok: true, value: params });
  }
});
