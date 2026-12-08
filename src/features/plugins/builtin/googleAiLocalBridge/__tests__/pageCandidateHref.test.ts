// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://gemini.google.com/app/abc" }
import { afterEach, describe, expect, it } from 'vitest';

import { pageCandidateHref, pageShowsUrl } from '../shared/domUtils';

const SHOWN = 'https://lh3.googleusercontent.com/generated-image=s1024';
const PRIVATE = 'https://drive.usercontent.google.com/download?id=private-file';

describe('pageCandidateHref', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('never takes a caller URL the page does not show', () => {
    document.body.innerHTML = `<img src="${SHOWN}">`;
    expect(pageShowsUrl(PRIVATE)).toBe(false);
    expect(pageCandidateHref(PRIVATE, SHOWN)).toBe(SHOWN);
    expect(pageCandidateHref(PRIVATE, null)).toBeNull();
  });

  it('keeps the caller URL when the page shows it, as written or resolved', () => {
    document.body.innerHTML = `<img src="${SHOWN}"><a href="/files/report.pdf">report</a>`;
    expect(pageCandidateHref(SHOWN, null)).toBe(SHOWN);
    expect(pageCandidateHref('https://gemini.google.com/files/report.pdf', null)).toBe(
      'https://gemini.google.com/files/report.pdf',
    );
  });

  it('uses the page address when the caller sends none', () => {
    expect(pageCandidateHref(undefined, SHOWN)).toBe(SHOWN);
    expect(pageCandidateHref(undefined, '')).toBeNull();
  });
});
