import type { LocatorLiteralException } from './types';

export const INPUT_PROTOCOLS_LITERAL_EXCEPTIONS: readonly LocatorLiteralException[] = [
  {
    file: 'src/pages/content/prompt/sentChipTargets.ts',
    kind: 'proof',
    values: {
      'model-response': 1,
      'user-query': 1,
    },
    reason:
      'Sent-chip remote bubbles reject assistant/dialog/Voyager ownership and must equal complete native bubble evidence before chip side effects.',
  },
  {
    file: 'src/features/timeline/userTextProof.ts',
    kind: 'proof',
    values: { 'model-response': 1 },
    reason:
      'Shared sent-text proof rejects assistant/editor/action ownership and requires complete native-text agreement before either chip side effects or bridge send confirmation.',
  },
];
