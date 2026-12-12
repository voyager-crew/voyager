# Reading a conversation

Use `loadConversationReader(adapter, doc)` when the site is selected at runtime. The
adapter comes from the plugin host. Loading a reader imports only the selected
implementation. Reading the page does not start a Bridge runtime, request history,
mount UI, or write to storage.

A reader can outlive a route change. Its snapshots cannot. Call `read()` again after
a navigation, a remount, or a streamed update. A snapshot describes the **mounted
window**. Virtualized messages outside that window may still exist. Read
`content(message)` while the host is mounted and only for messages that need
decoding. Timeline scans can reuse the lower-level discovery and pairing functions
without reading media or copying the whole conversation.

## Where to make a change

| Concern                                                           | Owner                                                                  |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Snapshot types, mounted order, menu ownership                     | `src/core/conversation`                                                |
| Gemini Angular and React hosts, reply ownership, content proof    | `src/core/gemini`                                                      |
| ChatGPT current, legacy and public threads, composer and media    | `src/core/chatgpt`                                                     |
| ChatGPT history requests, account-bound cache and branch decoding | `src/features/conversation/chatgpt`                                    |
| AI Studio prompt routes, controls and multi-part replies          | `src/features/conversation/aistudio`                                   |
| Catalog selectors, message keys, generation and clone cleanup     | `catalog.ts` and `catalogReader.ts` in this directory                  |
| Bridge operation support and shared page execution                | `src/features/bridge/siteOperations.ts` and `src/features/bridge/page` |

Site Check and the AI Studio Bridge both read native `ms-chat-turn` hosts through
`readAiStudioTurns`. Loose selector matches are locator evidence only. AI Studio
does not register a catalog timeline or exporter. The Bridge may use a positional
key during one operation, while a snapshot without a native key returns `null`.

Use `renderedCheck(isRenderedNode)` from `core/utils/renderedElements.ts` for
strict visibility within a single synchronous pass. Conversation roots and
catalog timeline turns share `conversationVisibility()`. A modal can mark a
visible app wrapper with `data-aria-hidden`. Keep reading that conversation
while skipping hidden scrollers and turns. Never reuse visibility checks across reads.

Use the packaged site data and the existing guarded selector view. A remote
selector can be valid CSS and still point at another conversation. Keep the same
accepted view throughout one extraction. Recheck ownership after an asynchronous
wait before using an earlier host.

A missing message key or account key means the page supplied insufficient
evidence. A reply whose prompt is absent has `prompt: null`. Never fill it with
the first prompt in a shared article. Features keep their own persisted IDs and
legacy aliases. The opaque scope in `scope.ts` is for invalidating in-memory
observations and export reads on route or account changes.

The Local Bridge ships in the extension. The worker advertises implemented
operations subject to the site's grant and policy. The page handler still checks
the operation's inputs and context before acting. Changes to the wire format
belong in `packages/bridge-protocol`.

## Verification

Exercise the same synthetic page through the affected consumers in
`__tests__`. Include a hidden thread, a partial reply or a recycled item when
relevant. Site Check should report only counts, booleans and predefined status
codes. Keep message text, identifying keys, URLs and error payloads out of reports.

Run `bun run test:performance` for deterministic DOM work budgets. These tests
also run in CI with the full Vitest suite. They count traversals, clones, style
queries and geometry reads, and check the result after edits and remounts.
Keep elapsed-time measurements in a browser benchmark outside the CI gate.

Run `bun run boundaries:check` to check imports against the branch base and
detect synchronous initialization cycles in the shared modules. The Git
comparison allows existing reverse dependencies elsewhere to shrink with each
merged change.
