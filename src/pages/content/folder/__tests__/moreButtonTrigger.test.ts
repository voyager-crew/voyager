import { afterEach, describe, expect, it } from 'vitest';

import { clickMoreButton } from '../nativeMenuActions';

function row(html: string): HTMLElement {
  const li = document.createElement('li');
  li.innerHTML = html;
  document.body.append(li);
  return li.firstElementChild as HTMLElement;
}

describe('clickMoreButton', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('clicks the button inside a gem-icon-button host (#1157)', async () => {
    const conversation = row(
      '<gem-nav-list-item><a href="/app/abc">Chat</a>' +
        '<gem-icon-button data-test-id="actions-menu-button"><button aria-label="More"></button></gem-icon-button>' +
        '</gem-nav-list-item>',
    );
    const inner = conversation.querySelector('button')!;
    const hostClicks: EventTarget[] = [];
    let innerClicks = 0;
    inner.addEventListener('click', () => innerClicks++);
    conversation
      .querySelector('gem-icon-button')!
      .addEventListener('click', (event) => hostClicks.push(event.target!));

    const clicked = await clickMoreButton(conversation, () => true);

    expect(innerClicks).toBe(1);
    expect(clicked).toBe(inner);
    expect(hostClicks).toEqual([inner]);
  });

  it('still clicks the button itself when it carries the test id', async () => {
    const conversation = row(
      '<div class="conversation"><button data-test-id="actions-menu-button"></button></div>',
    );
    const button = conversation.querySelector('button')!;
    let clicks = 0;
    button.addEventListener('click', () => clicks++);

    expect(await clickMoreButton(conversation, () => true)).toBe(button);
    expect(clicks).toBe(1);
  });
});
