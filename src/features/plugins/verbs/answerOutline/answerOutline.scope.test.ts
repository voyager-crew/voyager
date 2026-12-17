import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginScope } from '../../runtime/pluginScope';
import { activate, flush, outline, questions } from './__tests__/answerOutlineTestKit';

const gemini = {
  content: 'message-content',
  actions: 'message-actions',
  newChatPath: '(?:/u/\\d+)?/(?:app|gem/[^/]+)',
};

describe('answerOutline scope', () => {
  let scope: PluginScope;
  beforeEach(() => {
    scope = new PluginScope();
  });

  afterEach(async () => {
    await scope.dispose();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects a click before the route poll and rebuilds from the new account only', async () => {
    vi.useFakeTimers();
    const original = location.href;
    const turn = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    try {
      history.replaceState(null, '', '/u/0/app/abc');
      document.body.innerHTML = turn;
      activate(scope);
      const old = document.querySelector('h2')!;
      old.scrollIntoView = vi.fn();
      document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
      const stale = document.querySelector<HTMLButtonElement>('li button')!;
      history.replaceState(null, '', '/u/1/app/abc');
      stale.click();
      expect(old.scrollIntoView).not.toHaveBeenCalled();
      expect(document.querySelector(outline)).toBeNull();
      document.body.innerHTML = turn;
      await flush();
      const next = document.querySelector('h2')!;
      next.scrollIntoView = vi.fn();
      stale.click();
      expect(next.scrollIntoView).not.toHaveBeenCalled();
      document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
      document.querySelector<HTMLButtonElement>('li button')!.click();
      expect(next.scrollIntoView).toHaveBeenCalledOnce();
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('keeps a new chat that streams before it gains its conversation id', async () => {
    vi.useFakeTimers();
    const original = location.href;
    try {
      history.replaceState(null, '', '/app');
      document.body.innerHTML = `<model-response><message-content><h2>第 1 题</h2></message-content>
        <message-actions></message-actions></model-response>`;
      activate(scope, gemini);
      history.replaceState(null, '', '/app/abc');
      await vi.advanceTimersByTimeAsync(500);
      document
        .querySelector('message-content')!
        .insertAdjacentHTML('beforeend', '<h2>第 2 题</h2>');
      await flush();
      expect(document.querySelectorAll('li button')).toHaveLength(2);
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('treats an account control that appears late as the same account', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    activate(scope);
    const header = document.createElement('header');
    header.setAttribute('data-email', 'person@example.com');
    document.body.prepend(header);
    await flush();
    const target = document.querySelector('h2')!;
    target.scrollIntoView = vi.fn();
    document.querySelector<HTMLButtonElement>(outline + ' button')!.click();
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.querySelector(outline)).not.toBeNull();
    header.setAttribute('data-email', 'other@example.com');
    document.querySelector<HTMLButtonElement>('li button')!.click();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.querySelector(outline)).toBeNull();
  });

  it('latches a late account without a click and resets when it changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<header></header><model-response><message-content>${questions}
      </message-content><message-actions></message-actions></model-response>`;
    activate(scope);
    const account = (email: string) => {
      const header = document.createElement('header');
      header.setAttribute('data-email', email);
      document.querySelector('header')!.replaceWith(header);
    };
    account('alice@example.com');
    await flush();
    expect(document.querySelector(outline)).not.toBeNull();
    account('bob@example.com');
    await flush();
    expect(document.querySelector(outline)).toBeNull();
  });

  it('resets when a new chat page moves to another chat or the root', async () => {
    vi.useFakeTimers();
    const original = location.href;
    const turn = `<model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response>`;
    try {
      for (const [from, to] of [
        ['/app/abc', '/app/abc/x/y'],
        ['/', '/app/abc'],
        ['/app/abc', '/app/xyz'],
      ]) {
        history.replaceState(null, '', from);
        document.body.innerHTML = turn;
        const local = new PluginScope();
        activate(local, gemini);
        expect(document.querySelector(outline), from).not.toBeNull();
        history.replaceState(null, '', to);
        await vi.advanceTimersByTimeAsync(500);
        expect(document.querySelector(outline), to).toBeNull();
        await local.dispose();
      }
      history.replaceState(null, '', '/app');
      document.body.innerHTML = turn;
      activate(scope, gemini);
      history.replaceState(null, '', '/app/abc');
      await vi.advanceTimersByTimeAsync(500);
      expect(document.querySelector(outline)).not.toBeNull();
      history.replaceState(null, '', '/app/abc/def');
      await vi.advanceTimersByTimeAsync(500);
      expect(document.querySelector(outline)).toBeNull();
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('keeps a new chat reached through a root redirect, for /u/N and gems', async () => {
    vi.useFakeTimers();
    const original = location.href;
    try {
      for (const [landing, root, chat] of [
        ['/u/0/', '/u/0/app', '/u/0/app/abc'],
        ['/gem', '/gem/coach', '/gem/coach/abc'],
      ]) {
        history.replaceState(null, '', landing);
        document.body.innerHTML = '<main></main>';
        const local = new PluginScope();
        activate(local, gemini);
        history.replaceState(null, '', root);
        await vi.advanceTimersByTimeAsync(500);
        document.querySelector('main')!.innerHTML = `<model-response><message-content>
          <h2>第 1 题</h2></message-content><message-actions></message-actions></model-response>`;
        await flush();
        history.replaceState(null, '', chat);
        await vi.advanceTimersByTimeAsync(500);
        document
          .querySelector('message-content')!
          .insertAdjacentHTML('beforeend', '<h2>第 2 题</h2>');
        await flush();
        expect(document.querySelectorAll('li button'), chat).toHaveLength(2);
        await local.dispose();
      }
    } finally {
      history.replaceState(null, '', original);
    }
  });

  it('rechecks the account only when an account control changes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<header data-email="alice@example.com"></header><aside></aside>
      <main><model-response><message-content>${questions}</message-content>
      <message-actions></message-actions></model-response><model-response>
      <message-content><p>Hi</p></message-content></model-response></main>`;
    activate(scope);
    const timers = vi.getTimerCount();
    document.body.className = 'scrolled';
    document.querySelector('main')!.className = 'busy';
    document.querySelector('aside')!.append(document.createElement('p'));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(timers);
    document.querySelector('header')!.setAttribute('data-email', 'bob@example.com');
    await flush();
    expect(document.querySelector(outline)).toBeNull();
  });
});
