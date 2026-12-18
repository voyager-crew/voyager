/**
 * Gemini DevMode MCP approval markup, reduced from a saved zh-CN page: the
 * confirmation card sits in the model turn that made the tool call, and each
 * button press inserts a user turn whose text is the button label.
 */

type Labels = readonly [secondary: readonly string[], primary: string];

export const TWO_BUTTON: Labels = [['拒绝'], '允许'];
export const THREE_BUTTON: Labels = [['不允许', '允许一次'], '始终允许'];

export function approvalCard(
  [secondary, primary]: Labels,
  { clicked = false, server = 'filesystem', args = '{"path":"/tmp"}' } = {},
): string {
  const disabled = clicked ? ' aria-disabled="true"' : '';
  const button = (kind: string, label: string) =>
    `<gem-button class="${kind}"><button${disabled}><span>${label}</span></button></gem-button>`;
  const draft = secondary.length > 1 ? ' draft-approval' : '';
  return `
    <div class="attachment-container action-card">
      <response-element class="no-md"><action-card><div class="container">
        <remy-confirmation-card-v2 class="collapsible${draft}">
          <gem-banner class="remy-confirmation-card-v2"><section class="gem-banner-container">
            <div data-test-id="gem-banner-title-slot"><h3 class="header-text">${server}</h3></div>
            <gem-button class="expand-button"><button aria-label="展开">展开</button></gem-button>
            <div data-test-id="gem-banner-description-slot">${args}</div>
            <div class="button-row"><div class="button-group">
              ${secondary.map((label) => button('secondary-button', label)).join('')}
              ${button('primary-button', primary)}
            </div></div>
          </section></gem-banner>
        </remy-confirmation-card-v2>
      </div></action-card></response-element>
    </div>`;
}

export function userTurn(text: string, id = ''): string {
  return `
    <user-query><div class="user-query-container">
      <span class="user-query-bubble-with-background" data-turn-id="${id}">
        <div class="query-text"><p class="query-text-line">${text}</p></div>
      </span>
    </div></user-query>`;
}

/** The rewritten (React) frontend: sections without message-content. */
export function reactUserTurn(text: string): string {
  return `<section data-test-id="user-query"><div><p>${text}</p></div></section>`;
}

export function reactModelTurn(body: string, actions = true): string {
  const bar = actions
    ? '<div class="actions"><button aria-label="Copy"><svg></svg>Copy</button><button>More</button></div>'
    : '';
  return `<section data-test-id="model-response"><h6 class="visually-hidden">Gemini said</h6>${body}${bar}</section>`;
}

export function modelTurn(markdown: string, actions = false): string {
  const copy = actions ? '<button data-test-id="copy-button" aria-label="Copy">Copy</button>' : '';
  return `
    <model-response><div class="response-container">
      <message-content><div class="markdown">${markdown}</div></message-content>
      ${copy}
    </div></model-response>`;
}
