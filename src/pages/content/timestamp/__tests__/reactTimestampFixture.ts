/**
 * Message times on the React frontend some accounts get (#1113). The fixture keeps the structure
 * and data attributes of the reporter's Site check picks: the turns sit in an `article` in
 * `[data-chat-scrollport]`, the prompt a `section[data-test-id="user-query"]`, and the reply's
 * inner node carries `data-model-response-turn-id`. The 2.4.0 diagnostics showed one article
 * holding two prompts and two reply ids, so `chatArticle` puts every exchange in one article, the
 * newest in `latest-turn-exchange`; `exchange` keeps one article per exchange. The later picks also show a `data-turn-id` on
 * the prompt section, which Voyager's own turn source writes (the earlier picks, taken before
 * Voyager knew this UI, lack it). Values were redacted in the reports, so these are made up; the
 * default prompt id is not positional, as a native one would be.
 */
/** One exchange's wrapper with its prompt and reply sections. */
export function turn(
  prompt: string,
  replyId: string | null,
  promptTurnId: string | null = `native-${prompt.toLowerCase().replace(/\W+/g, '-')}`,
  latest = false,
): string {
  const id = replyId === null ? '' : ` data-model-response-turn-id="${replyId}"`;
  const turnId = promptTurnId === null ? '' : ` data-turn-id="${promptTurnId}"`;
  const marker = latest ? ' data-testid="latest-turn-exchange"' : '';
  return `<div${marker}>
    <section data-test-id="user-query"${turnId}>
      <div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p>${prompt}</p></div></div>
    </section>
    <section data-test-id="model-response" data-turn-status>
      <div${id} data-highlight-to-ask-host data-inline-copy-host><div><p><span>answer</span></p></div></div>
      <div role="toolbar" data-testid="chat-response-action-bar"></div>
    </section>
  </div>`;
}

/** An article holding one exchange. */
export function exchange(
  prompt: string,
  replyId: string | null,
  promptTurnId?: string | null,
): string {
  return `<article><div>${turn(prompt, replyId, promptTurnId)}</div></article>`;
}

/** One article holding every exchange of the chat, as the reporter's 2.4.0 diagnostics showed. */
export function chatArticle(...turns: string[]): string {
  return `<article><div>${turns.join('')}</div></article>`;
}

/** The wrapper that lists a chat article's exchanges. */
export function exchangeList(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-chat-scrollport] article > div')!;
}

export function mountConversation(...exchanges: string[]): HTMLElement {
  document.body.innerHTML = `<div data-chat-container>
    <div data-chat-scrollport data-id><div role="presentation">${exchanges.join('')}</div></div>
    <div data-chat-composer-dock><form><div role="textbox" data-test-id="prompt-input" data-lexical-editor="true" contenteditable="true"><p><br></p></div></form></div>
  </div>`;
  return document.querySelector<HTMLElement>('[data-chat-scrollport] [role="presentation"]')!;
}
