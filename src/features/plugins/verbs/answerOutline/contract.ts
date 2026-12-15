import type { PrimitiveContract } from '../contractTypes';

export const contract: PrimitiveContract = {
  name: 'answerOutline',
  sinceEngine: 'next',
  semantic: ['assistantTurn'],
  params: {
    content: {
      type: 'selector',
      required: false,
      description: 'Selector for the final answer body within an assistant turn.',
    },
    actions: {
      type: 'selector',
      required: false,
      description:
        'Native answer action bar within the same turn. The directory is placed before it.',
    },
  },
  description: 'Adds a collapsible directory of sections in an assistant answer.',
};
