import { describe, expect, it } from 'vitest';

import { LEASED_OPS, taskNeedsLease } from '../runtimeMessages';

const download = (controlRef: unknown) => ({
  conversationId: 'nb',
  assistantTurnKey: 'nb-studio',
  candidate: { kind: 'button', label: 'Overview', controlRef },
});

describe('taskNeedsLease', () => {
  it('leases every op that dispatches page events', () => {
    for (const op of LEASED_OPS) expect(taskNeedsLease(op, {})).toBe(true);
  });

  it('leases a download only when it must open a Studio card menu', () => {
    expect(taskNeedsLease('files.download', download('nb:audio:0'))).toBe(true);
    expect(taskNeedsLease('files.download', download('nb:media:0'))).toBe(false);
    expect(taskNeedsLease('files.download', download('nb:audio:x'))).toBe(false);
    expect(taskNeedsLease('files.download', download(7))).toBe(false);
    expect(taskNeedsLease('files.download', null)).toBe(false);
    expect(taskNeedsLease('turns.read', download('nb:audio:0'))).toBe(false);
  });
});
