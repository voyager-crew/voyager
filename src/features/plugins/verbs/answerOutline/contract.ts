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
    versionAttribute: {
      type: 'string',
      required: false,
      description:
        'Attribute the host changes when it regenerates an answer in place; a change drops the old directory.',
    },
  },
  description: 'Adds a collapsible directory of sections in an assistant answer.',
};
