# Browser verification

For changes to extension runtime, UI, manifests, permissions, packaging, native integration or plugins.

## Evidence

Report only the highest level actually reached:

- **Build**: the command succeeds and the artifact exists.
- **Loaded**: that artifact is enabled once in the browser with no manifest or load error.
- **Live**: after reloading the extension and the target tab, the changed workflow works and existing state is intact. `dist_chrome_dev` reloads itself, so only the tab needs a refresh; [verify-in-browser](../../verify-in-browser/SKILL.md) covers confirming the loaded build.

For `Loaded` and `Live`, record the browser, exact version, tested revision, scenario, result and redacted evidence. Label a [replica recording](../../record-feature-clip/SKILL.md) as a fixture even when it runs the real extension. Only the target site can establish `Live`.

## Route by risk

| Change                                                                                          | Required evidence before review is complete                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docs, comments or test-only work                                                                | Relevant automated checks; say why browsers do not apply.                                                                                                                                          |
| Pure logic with no browser API or visible change                                                | The AGENTS.md checks plus focused tests.                                                                                                                                                           |
| Popup, content script, background, shared CSS, storage or plugin runtime                        | The AGENTS.md checks, then `Loaded` and `Live` on Chrome and Firefox. Add Edge for Chromium-specific, manifest, permission or packaging behavior; add Safari whenever Safari behavior is affected. |
| Browser-specific code, permissions, native messaging, Swift, signing, packaging or release work | `Loaded` and `Live` on each affected browser, builds for the others, and the feature's regression checks. Use the Safari or release skill where it applies.                                        |
| Bundled official or builtin plugin                                                              | `Live` on Chrome, Edge, Firefox and Safari before merge unless the manifest supports fewer browsers, plus the plugin checks below.                                                                 |

Missing hardware may be covered by another contributor: record `Needs <browser> test; owner: @name`. A draft PR may stay open, but it is not review-ready until the evidence is in.

Firefox loads `dist_firefox/manifest.json` through `about:debugging`; Safari follows `update-safari-extension`. `build:all` and `verify:pr` skip Edge (its zip step needs `zip`), so CI's `Build (edge)` covers it.

## Baseline smoke

For each required browser:

- Exactly one enabled Voyager artifact, with no manifest or startup error.
- The changed workflow, from the popup, on every affected site.
- No new errors in the popup, service worker and page consoles.
- After reloading the extension and the page, no duplicated UI, listeners, styles or notifications.
- Existing settings and stored data intact.
- Visual changes in light and dark, narrow and wide, with alignment and spacing checked.
- `/u/<index>/...` account scope kept when the feature is account-sensitive.

## Plugin checks

For `src/features/plugins/catalog/`, catalog mappings, or builtin/native plugins:

- The plugin appears once, from the intended bundled source.
- Its default state matches the nearest sibling plugin unless an approved migration says otherwise.
- Enable, disable, re-enable and reload: state persists and teardown leaves nothing duplicated.
- Every declared site works and unrelated sites are unchanged; builtin JS plugins pass both start and stop.
- Shared screenshots and recordings never show account data, conversations, tokens, signing identities or native handoff URLs.
