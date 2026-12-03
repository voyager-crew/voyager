import { describe, expect, it } from 'vitest';

import { hashString } from '@/core/utils/hash';

import { chatGptHistoryTurns } from './historySources';

describe('ChatGPT history turns', () => {
  it('names the attachments of a prompt sent without text, keeping its id hash (#1120)', () => {
    const [turn] = chatGptHistoryTurns([
      {
        key: 'turn-1',
        user: '',
        attachments: [
          { name: 'photo.png', type: 'png' },
          { name: 'notes.pdf', type: 'pdf' },
        ],
        assistant: 'A cat.',
        ids: ['turn-1'],
      },
    ]);
    expect(turn.summary).toBe('📎 photo.png 📎 notes.pdf');
    // Stars and outline levels saved under the empty prompt's id keep matching.
    expect(turn.sourceHash).toBe(hashString(''));
  });

  it('summarises a prompt with text by its text alone', () => {
    const [turn] = chatGptHistoryTurns([
      {
        key: 'turn-1',
        user: 'What is this?',
        attachments: [{ name: 'photo.png', type: 'png' }],
        assistant: '',
        ids: ['turn-1'],
      },
    ]);
    expect(turn.summary).toBe('What is this?');
    expect(turn.sourceHash).toBeUndefined();
  });
});
