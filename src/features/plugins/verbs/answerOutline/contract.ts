import type { PrimitiveContract } from '../contractTypes';

export const contract: PrimitiveContract = {
  name: 'answerOutline',
  sinceEngine: '2.4.4',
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
        'Native answer action bar within the same turn. The directory waits for it and, below the answer, is placed before it.',
    },
    versionAttribute: {
      type: 'string',
      required: false,
      description:
        'Attribute the host changes when it regenerates an answer in place; a change drops the old directory.',
    },
    newChatPath: {
      type: 'string',
      required: false,
      description:
        'Regular expression for the whole path of a new, unsaved chat. Moving from it to the same path plus one segment keeps the directory; without it every path change resets it.',
    },
    position: {
      type: 'string',
      required: false,
      sinceEngine: '2.5.0',
      description: 'Where the directory sits: `above` or `below` (default) the answer body.',
    },
  },
  description: 'Adds a collapsible directory of sections in an assistant answer.',
};
