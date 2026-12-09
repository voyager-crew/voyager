import { setLayout } from './sidebarRuntimeHarness';

export interface ReactSidebarOptions {
  rows?: number;
  /** How the link's `data-conversation-id` is written; `null` leaves it off. */
  idAttribute?: (hex: string) => string | null;
  /** Whether the link carries `/app/<id>`. */
  href?: boolean;
  /** Rows sit in the chat area instead of the sidenav. */
  rowsOutsideSidenav?: boolean;
  /** Rows sit directly in the sidenav, with no list of their own. */
  rowsInSidenav?: boolean;
  /** Give the list and rows a layout box. */
  laidOut?: boolean;
}

/**
 * Gemini's rebuilt sidebar as one user's reports showed it (#1113): an Angular
 * shell with `bard-sidenav`, and StyleX rows with no overflow container,
 * chats section or all-conversations list. Class names are the reported ones.
 */
export function mountReactGeminiSidebar(options: ReactSidebarOptions = {}) {
  const {
    rows = 3,
    idAttribute = (hex) => `c_${hex}`,
    href = true,
    rowsOutsideSidenav = false,
    rowsInSidenav = false,
    laidOut = true,
  } = options;
  const ids = Array.from({ length: rows }, (_, index) =>
    (0xabc0 + index).toString(16).padStart(16, '0'),
  );
  const row = (hex: string, index: number) => {
    const value = idAttribute(hex);
    const attribute = value === null ? '' : ` data-conversation-id="${value}"`;
    const link = href ? ` href="/app/${hex}"` : '';
    return `<div class="xjp7ctv"><div data-test-id="conversation" data-wxt-delete-attached><a${attribute} data-base-ui-tooltip-trigger data-ve-uid="${index}" aria-current="${index === 0 ? 'page' : 'false'}"${link}><span><div><span data-test-id="conversation-title"><bdi>Secret chat ${index + 1}</bdi></span></div></span></a></div></div>`;
  };
  const rowsHtml = ids.map(row).join('');
  const list = `<div class="x78zum5 xdt5ytf">${rowsHtml}</div>`;
  const sidenavBody = rowsInSidenav
    ? rowsHtml
    : `<div aria-hidden="false"><div class="x1t3mt7q"><h2>Chats</h2>${rowsOutsideSidenav ? '' : list}</div></div>`;
  const appRoot = document.createElement('chat-app-orchestrator');
  appRoot.id = 'app-root';
  appRoot.innerHTML = `<chat-app class="side-nav-open lr26"><main class="chat-app">
    <bard-sidenav><side-nav-sparkle-button></side-nav-sparkle-button>
      <div class="x1top"><a href="/app">New chat</a></div>${sidenavBody}
    </bard-sidenav>
    <div class="chat-area">${rowsOutsideSidenav ? list : ''}</div>
  </main></chat-app>`;
  document.body.append(appRoot);
  const sidenav = appRoot.querySelector<HTMLElement>('bard-sidenav')!;
  const rowEls = Array.from(appRoot.querySelectorAll<HTMLElement>('[data-test-id="conversation"]'));
  const listEl = rowsInSidenav ? sidenav : appRoot.querySelector<HTMLElement>('.x78zum5')!;
  setLayout(sidenav, 280, 800);
  if (laidOut) {
    setLayout(listEl, 260, 40 * rows);
    for (const el of rowEls) setLayout(el, 260, 40);
  }
  return { appRoot, sidenav, list: listEl, rows: rowEls, ids };
}
