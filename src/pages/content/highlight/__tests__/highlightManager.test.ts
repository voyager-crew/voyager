import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountIsolationService } from '@/core/services/AccountIsolationService';

import { buildHighlightAnchor } from '../anchor';
import { HighlightManager } from '../manager';
import { FakeHighlightClient, published } from './fakeHighlightClient';
import { installConversation, makeRecord, selectText } from './fixtures';

vi.mock('@/core/services/AccountIsolationService', () => ({
  detectAccountContextFromDocument: vi.fn(() => ({ routeUserId: '0', email: null })),
  accountIsolationService: {
    resolveAccountScope: vi.fn(async () => ({
      accountKey: 'route:0',
      accountId: 1,
      routeUserId: '0',
      emailHash: null,
    })),
  },
}));

describe('HighlightManager rendering and navigation', () => {
  const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'scrollIntoView',
  );
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    vi.mocked(accountIsolationService.resolveAccountScope).mockReset();
    window.history.replaceState(null, '', '/app/test');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('gv-highlight-style')?.remove();
    if (scrollIntoViewDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoViewDescriptor);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('renders persisted marks and publishes a timeline annotation for each', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));

    await manager.init();

    expect(document.querySelector('.gv-highlight-mark')?.textContent).toBe('target');
    expect(published().map(({ id, turnId }) => ({ id, turnId }))).toEqual([
      { id: 'highlight-1', turnId: 's-1111111111111111' },
    ]);
    expect(manager.navigateToHighlight('highlight-1', 'auto')).toBe('highlight');
    const mark = document.querySelector<HTMLElement>('.gv-highlight-mark')!;
    expect(document.activeElement).toBe(mark);
    expect(mark.classList.contains('gv-highlight-active')).toBe(true);
    expect(mark.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'center',
      inline: 'nearest',
    });

    manager.destroy();
  });

  it("publishes a highlight's turn, place in it and colour, and can hide only the timeline markers", async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const turn = document.querySelector<HTMLElement>('.conversation-container')!;
    vi.spyOn(turn, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 400));
    const rects = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('gv-highlight-mark')
          ? new DOMRect(0, 400, 40, 20)
          : new DOMRect();
      });
    const manager = new HighlightManager(
      new FakeHighlightClient([makeRecord(anchor, { color: '#123456' })]),
    );

    await manager.init();

    expect(document.querySelector<HTMLElement>('.gv-highlight-mark')?.style.backgroundColor).toBe(
      'rgba(18, 52, 86, 0.3)',
    );
    expect(published()).toEqual([
      {
        id: 'highlight-1',
        turnId: 's-1111111111111111',
        progress: 0.75,
        color: '#123456',
        label: 'Open saved highlight',
        title: 'target',
      },
    ]);

    manager.setTimelineMarkersEnabled(false);
    expect(published()).toEqual([]);
    expect(document.querySelector('.gv-highlight-mark')?.textContent).toBe('target');

    manager.setTimelineMarkersEnabled(true);
    expect(published()).toHaveLength(1);
    manager.destroy();
    rects.mockRestore();
  });

  it('uses the five persistent palette slots when editing a highlight', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(
      new FakeHighlightClient([makeRecord(anchor, { color: '#333333' })]),
    );
    manager.setColorPalette(['#111111', '#222222', '#333333', '#444444', '#555555']);
    await manager.init();

    document.querySelector<HTMLElement>('.gv-highlight-mark')?.click();
    const swatches = document.querySelectorAll<HTMLButtonElement>('.gv-highlight-swatch');
    expect(swatches).toHaveLength(5);
    expect(swatches[2].getAttribute('aria-pressed')).toBe('true');
    expect(swatches[4].style.backgroundColor).toBe('rgb(85, 85, 85)');
    manager.destroy();
  });

  it('saves editor changes through the scoped client and removes the annotation on delete', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const scope = {
      accountKey: 'email:editor-account',
      accountId: 2,
      routeUserId: '1',
      emailHash: 'editor-account',
    };
    vi.mocked(accountIsolationService.resolveAccountScope).mockResolvedValue(scope);
    const client = new FakeHighlightClient([makeRecord(anchor)]);
    const update = vi.spyOn(client, 'update');
    const remove = vi.spyOn(client, 'delete');
    const manager = new HighlightManager(client);
    await manager.init();

    const mark = document.querySelector<HTMLElement>('.gv-highlight-mark')!;
    mark.click();
    const note = document.querySelector<HTMLTextAreaElement>('.gv-highlight-note')!;
    note.value = 'Saved from the editor';
    document.querySelectorAll<HTMLButtonElement>('.gv-highlight-swatch')[1].click();
    document.querySelector<HTMLButtonElement>('.gv-highlight-popover-button-primary')!.click();
    await vi.waitFor(() => expect(document.querySelector('.gv-highlight-popover')).toBeNull());

    expect(update).toHaveBeenCalledExactlyOnceWith(
      { platform: 'gemini', accountKey: scope.accountKey, accountId: 2, routeUserId: '1' },
      'gemini:conv:test',
      'highlight-1',
      { note: 'Saved from the editor', color: 'green' },
    );
    expect(accountIsolationService.resolveAccountScope).toHaveBeenCalledTimes(2);
    expect(mark.classList).toContain('gv-highlight-mark-green');
    // Ticks use deeper preset colours than the text tints so a few pixels still read.
    expect(published()[0]?.color).toBe('#24a148');

    mark.click();
    expect(document.querySelector<HTMLTextAreaElement>('.gv-highlight-note')?.value).toBe(
      'Saved from the editor',
    );
    document.querySelector<HTMLButtonElement>('.gv-highlight-popover-button-danger')!.click();
    document.querySelector<HTMLButtonElement>('.gv-highlight-popover-button-destructive')!.click();
    await vi.waitFor(() => expect(document.querySelector('.gv-highlight-mark')).toBeNull());

    expect(remove).toHaveBeenCalledExactlyOnceWith(
      { platform: 'gemini', accountKey: scope.accountKey, accountId: 2, routeUserId: '1' },
      'gemini:conv:test',
      'highlight-1',
    );
    expect(accountIsolationService.resolveAccountScope).toHaveBeenCalledTimes(3);
    expect(document.querySelector('.gv-highlight-popover')).toBeNull();
    expect(published()).toEqual([]);
    expect(response.textContent).toBe('Alpha target Omega');
    manager.destroy();
  });

  it('does not show a timeline marker for a highlight inside hidden content', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const modelResponse = response.closest<HTMLElement>('model-response');
    if (!modelResponse) throw new Error('Expected model response');
    modelResponse.style.display = 'none';
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));

    await manager.init();

    expect(document.querySelector('.gv-highlight-mark')?.textContent).toBe('target');
    expect(published()).toEqual([]);
    manager.destroy();
  });

  it('discards a stale account scope when the route changes during initialization', async () => {
    installConversation();
    window.history.replaceState(null, '', '/u/0/app/test');
    type ResolvedAccountScope = Awaited<
      ReturnType<typeof accountIsolationService.resolveAccountScope>
    >;
    let releaseFirstScope = (_scope: ResolvedAccountScope): void => {};
    const firstScopePromise = new Promise<ResolvedAccountScope>((resolve) => {
      releaseFirstScope = resolve;
    });
    vi.mocked(accountIsolationService.resolveAccountScope)
      .mockImplementationOnce(() => firstScopePromise)
      .mockResolvedValueOnce({
        accountKey: 'route:1',
        accountId: 2,
        routeUserId: '1',
        emailHash: null,
      });
    const client = new FakeHighlightClient([]);
    const manager = new HighlightManager(client);
    const initializing = manager.init();

    window.history.replaceState(null, '', '/u/1/app/test');
    releaseFirstScope({
      accountKey: 'route:0',
      accountId: 1,
      routeUserId: '0',
      emailHash: null,
    });
    await initializing;

    expect(client.listScopes).toHaveLength(1);
    expect(client.listScopes[0].routeUserId).toBe('1');
    manager.destroy();
  });

  it('refreshes a startup default scope before saving a new highlight', async () => {
    const response = installConversation();
    window.history.replaceState(null, '', '/app/test');
    vi.mocked(accountIsolationService.resolveAccountScope)
      .mockResolvedValueOnce({
        accountKey: 'default',
        accountId: 1,
        routeUserId: null,
        emailHash: null,
      })
      .mockResolvedValue({
        accountKey: 'email:resolved-account',
        accountId: 2,
        routeUserId: null,
        emailHash: 'resolved-account',
      });
    const client = new FakeHighlightClient([]);
    const manager = new HighlightManager(client);
    await manager.init();

    await expect(manager.createFromRange(selectText(response, 'target'))).resolves.toBe(true);

    expect(client.createScopes.at(-1)?.accountKey).toBe('email:resolved-account');
    expect(client.listScopes.at(-1)?.accountKey).toBe('email:resolved-account');
    manager.destroy();
  });

  it('falls back to the owning turn when the quote cannot be resolved', async () => {
    const response = installConversation('Completely different response');
    const unresolved = makeRecord({
      quote: { exact: 'missing quote', prefix: 'before', suffix: 'after' },
      position: { start: 10, end: 23 },
      sourceTextHash: 'old-hash',
    });
    const user = document.querySelector<HTMLElement>('.user-query-bubble-with-background');
    if (!user) throw new Error('Expected user turn');
    user.scrollIntoView = vi.fn();
    const manager = new HighlightManager(new FakeHighlightClient([unresolved]));

    await manager.init();

    expect(document.querySelector('.gv-highlight-mark')).toBeNull();
    expect(manager.navigateToHighlight('highlight-1', 'auto')).toBe('turn');
    expect(user.scrollIntoView).toHaveBeenCalled();
    expect(response.textContent).toBe('Completely different response');

    manager.destroy();
  });

  it('removes a stale mark instead of highlighting changed response text', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));
    await manager.init();
    const mark = document.querySelector<HTMLElement>('.gv-highlight-mark');
    if (!mark) throw new Error('Expected rendered mark');

    mark.textContent = 'changed';
    await new Promise((resolve) => window.setTimeout(resolve, 180));

    expect(document.querySelector('.gv-highlight-mark')).toBeNull();
    expect(response.textContent).toBe('Alpha changed Omega');

    manager.destroy();
  });

  it('keeps retrying an exact hash after the owning turn appears first', async () => {
    const source = document.createElement('div');
    source.textContent = 'Before target after';
    document.body.appendChild(source);
    const anchor = buildHighlightAnchor(source, selectText(source, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const response = installConversation('Loading response');
    window.history.replaceState(null, '', '/app/test#gv-highlight-highlight-1');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));

    await manager.init();
    expect(document.querySelector('.gv-highlight-mark')).toBeNull();
    response.textContent = 'Before target after';
    await new Promise((resolve) => window.setTimeout(resolve, 180));

    expect(document.querySelector('.gv-highlight-mark')?.textContent).toBe('target');
    expect(document.querySelector('.gv-highlight-mark')?.classList).toContain(
      'gv-highlight-active',
    );

    manager.destroy();
  });

  it('renders a highlight made in a later content block of the same reply', async () => {
    installConversation();
    const host = document.querySelector('model-response')!;
    host.insertAdjacentHTML(
      'beforeend',
      '<message-content id="second">Beta target Gamma</message-content>',
    );
    const second = document.getElementById('second')!;
    const anchor = buildHighlightAnchor(second, selectText(second, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));

    await manager.init();

    expect(second.querySelector('.gv-highlight-mark')?.textContent).toBe('target');
    expect(document.getElementById('response')!.querySelector('.gv-highlight-mark')).toBeNull();
    manager.destroy();
  });

  it('finishes cleanup when the extension context is already gone', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));
    await manager.init();
    vi.mocked(chrome.runtime.onMessage.removeListener).mockImplementationOnce(() => {
      throw new Error('Extension context invalidated.');
    });

    expect(() => manager.destroy()).not.toThrow();

    expect(document.querySelector('.gv-highlight-mark')).toBeNull();
    expect(document.getElementById('gv-highlight-style')).toBeNull();
    expect(response.textContent).toBe('Alpha target Omega');
  });

  it('removes injected marks, timeline annotations, listeners, and styles on cleanup', async () => {
    const response = installConversation();
    const anchor = buildHighlightAnchor(response, selectText(response, 'target'));
    if (!anchor) throw new Error('Expected anchor');
    const manager = new HighlightManager(new FakeHighlightClient([makeRecord(anchor)]));

    await manager.init();
    manager.destroy();

    expect(document.querySelector('.gv-highlight-mark')).toBeNull();
    expect(published()).toEqual([]);
    expect(document.getElementById('gv-highlight-style')).toBeNull();
    expect(chrome.runtime.onMessage.removeListener).toHaveBeenCalled();
    expect(response.textContent).toBe('Alpha target Omega');
  });
});
