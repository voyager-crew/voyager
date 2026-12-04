# Repository-Specific Traps

Each item cost a contributor at least one review round (source PR in parentheses). Tests catch only the theme-marker and static-permission cases; review catches the rest.

## Git and PR mechanics

- **This repository squash-merges.** A merged branch later looks unmerged or conflicting. Delete it and branch fresh from `main`; a PR reopened from the old branch is a self-duplicate (#867).
- **The PR title becomes the squash header**, and the `PR Title` check runs it through commitlint. Never the branch name or "Fixes #N" (#859, #865, #867).
- **Run `git diff origin/main --stat` before opening the PR** so unrelated churn (assets, lockfiles) stays out (#865 wiped `sponsors.svg`).
- **`@codex review` triggers the automated review**; bare `@codex` does nothing. Trigger once per new head, again after a rebase or force-push, never while a run is pending (#854). The human reviewer finalizes only after Codex has covered the current head SHA.

## Reuse the sibling precedent

Reviewers treat a one-off reimplementation of an existing behavior as a defect. Grep first:

- Send/keyboard handling: the `sendBehavior` detector already handles localized labels (发送/送信/enviar), icon-only buttons and the `gvCtrlEnterSend` setting. An English-only selector or unconditional Enter handler is rejected (#854).
- Text insertion: `chatInput` inserts multiline text correctly; a bare `createTextNode` flattens prompt bodies (#854).
- Export CSS: extend a shared builder such as `buildKatexExportStyles` rather than paste CSS into a second export service (#847).
- Export DOM walking: `DOMContentExtractor` uses one shared DOM-order traversal. Gemini nests arbitrary `section`/`div`/`response-element` layers and a second path misses one (#847 took 4+ rounds).
- Body-level popovers, global listeners, overlays: copy an existing `gv-pm-*` integration (close-outside handling, teardown, theme overrides).

## Plugins and platforms

- A new site goes through the plugin system (`create-voyager-plugin`): its access is an optional grant and its content script registers dynamically. Plugins start disabled unless an approved default lists them in `DEFAULT_ENABLED_PLUGIN_IDS` (`storage/pluginDefaults.ts`). Manifest permission escalation without prior issue approval is a hard stop (#865).
- Packaged Gemini/AI Studio official plugins keep the old sync setting as their switch; follow `create-voyager-plugin`'s native migration for them.
- Platform registries are additive: never delete or narrow another platform's adapter or tests to make room for yours (#865).
- A storage-toggled feature needs a working start and destroy, at page load and on a runtime toggle. Hiding the UI is not disabling the feature (#854).

## Docs and locale mirrors

- "The docs" are 20+ surfaces: `README.md`, nine `.github/README_*.md` mirrors, ten `docs/<locale>/` trees and `docs/public/llms*.txt`. The `i18n` check covers only extension message keys, none of these (#874, #853).
- Never delete a published docs route; there is no redirect layer, so leave a localized notice at the original URL (#874).

## Theme and data correctness

- Test theme logic against a `site.json` `theme` descriptor with conflicting markers, not single signals (#859).
- Theme the whole export artifact; a dark diagram on a forced-white document is not dark-mode support (#847).
- Gemini conversation IDs are namespaced (`gemini:conv:<id>`); shared code that handles raw IDs orphans existing starred and bookmark data (#865).
- Prompt and folder data have several merge entry points (`utils/merge.ts` plus page-level Drive merges). Route a data-shape change through one shared merge helper, and keep every existing user record on conflict (#854).

## Scope discipline

- The reviewer diffs behavior against the issue's confirmed scope and blocks deviations in either direction. When an edge case tempts you to change a product constraint (such as enforcing name uniqueness), ask in the issue first (#854) and state non-goals in the PR.
- Trivially verifiable one-line fixes may go straight to a PR (#876).
