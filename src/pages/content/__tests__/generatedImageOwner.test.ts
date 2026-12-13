// @vitest-environment-options { "url": "https://gemini.google.com/app/images" }
import { afterEach, expect, it } from 'vitest';

import { generatedImageOwner } from '@/core/gemini/content/generatedImageOwner';

import { installGeminiSelectorPatch } from './geminiOnlineSelectorFixture';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  document.body.replaceChildren();
});

function page(native: boolean): HTMLButtonElement {
  const tag = native ? 'generated-image' : 'generated-media';
  document.body.innerHTML = `<model-response>
    <${tag} class="card">
      <button aria-label="Open image"><img src="https://lh3.googleusercontent.com/gg/original=s1024"></button>
      <download-generated-image-button>
        <button id="download" data-test-id="download-generated-image-button"></button>
      </download-generated-image-button>
    </${tag}>
  </model-response>`;
  return document.querySelector('#download')!;
}

async function online() {
  stop = await installGeminiSelectorPatch({ 'generatedImage.container': ['.card'] });
}

it.each([true, false])(
  'keeps the image and its button on the same card (native: %s)',
  async (native) => {
    const button = page(native);
    const image = document.querySelector('img')!;
    const card = document.querySelector('.card');
    expect(generatedImageOwner(button)).toBe(native ? card : null);
    await online();
    expect(generatedImageOwner(button)).toBe(card);
    expect(generatedImageOwner(image)).toBe(card);
  },
);

it('a card cannot borrow a generated download control for a second image', async () => {
  const button = page(false);
  const extra = document.createElement('img');
  extra.src = 'https://lh3.googleusercontent.com/upload.png';
  document.querySelector('.card')!.prepend(extra);
  await online();
  expect(generatedImageOwner(button)).toBeNull();
  extra.remove();
  expect(generatedImageOwner(button)).toBe(document.querySelector('.card'));
});

it('rejects lookalike Google image domains', async () => {
  const button = page(false);
  const image = document.querySelector('img')!;
  image.src = 'https://googleusercontent.com.wrong.example/gg/image';
  await online();
  expect(generatedImageOwner(button)).toBeNull();
  image.src = 'https://lh3.googleusercontent.com/gg/original=s1024';
  expect(generatedImageOwner(button)).toBe(document.querySelector('.card'));
});

it('an upload card outside the assistant reply cannot become generated output', async () => {
  const button = page(false);
  const card = document.querySelector('.card')!;
  document.body.append(card);
  await online();
  expect(generatedImageOwner(button)).toBeNull();
  document.querySelector('model-response')!.append(card);
  expect(generatedImageOwner(button)).toBe(document.querySelector('.card'));
});

it('rejects an unrelated button inside the same card', async () => {
  const button = page(false);
  const open = document.querySelector<HTMLButtonElement>('[aria-label="Open image"]')!;
  await online();
  expect(generatedImageOwner(open)).toBeNull();
  expect(generatedImageOwner(button)).toBe(document.querySelector('.card'));
});

it('requires a native download control for an online card match', async () => {
  const button = page(false);
  const nativeHost = button.parentElement!;
  nativeHost.replaceWith(button);
  button.removeAttribute('data-test-id');
  await online();
  const image = document.querySelector('img')!;
  expect(generatedImageOwner(image)).toBeNull();
  button.setAttribute('data-test-id', 'download-generated-image-button');
  expect(generatedImageOwner(image)).toBe(document.querySelector('.card'));
});
