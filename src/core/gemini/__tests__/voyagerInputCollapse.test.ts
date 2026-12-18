// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import {
  GEMINI_INPUT_COLLAPSED_CLASS,
  findCollapsedGeminiComposer,
} from '../composer/voyagerInputCollapse';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('findCollapsedGeminiComposer', () => {
  it('finds only a collapsed composer', () => {
    const container = document.createElement('input-area-v2');
    document.body.append(container);
    expect(findCollapsedGeminiComposer()).toBeNull();
    container.classList.add(GEMINI_INPUT_COLLAPSED_CLASS);
    expect(findCollapsedGeminiComposer()).toBe(container);
  });
});
