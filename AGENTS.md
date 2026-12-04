# AGENTS.md — Voyager

Mechanical rules live in checks that report themselves: `bun run lint:check` (oxlint plus `scripts/oxlint-plugin-voyager`), `typecheck`, `i18n:check`, `filesize:check`, `plugin:check`, `selectors:check`, commitlint and the pre-commit size hook. This file holds only what they cannot catch.

## Working in this repo

- Worktrees share the checkout: run `git status --short --branch -uall` before editing, preserve work that is not yours, and recheck status and HEAD before committing or pushing. One editor per file; verify a delegate's findings before reporting them.
- Read the matching file before editing; not every client auto-loads `.claude/rules/`:

| Change                                                          | Read                                    |
| --------------------------------------------------------------- | --------------------------------------- |
| `src/**/*.ts(x)`                                                | `.claude/rules/typescript.md`           |
| `src/pages/content/**`, `src/styles/contentStyle/**`            | `.claude/rules/content-scripts.md`      |
| `src/locales/**`, message fragments                             | `.claude/rules/i18n.md`                 |
| Storage, backup, account isolation, Drive sync, folders, export | `.claude/rules/high-complexity.md`      |
| Reviewing a diff; writing or deleting tests                     | `CODING_STANDARDS.md`                   |
| Plugins, sites, primitives, docs guides, releases               | the matching skill in `.agents/skills/` |

## Protected behavior

- Preserve user data and serialized formats, especially localStorage; legacy keys and cleanup paths may serve migrations. Scope page-derived state, caches, backups and delayed work to its platform and account; keep `/u/<index>/` routes.
- No page or feature gets direct `<all_urls>` access without the owner's explicit approval.
- Full page loads and new requests to a host site's endpoints need the owner's explicit approval; lint flags both, and the approval is recorded by raising the file's allowance in `scripts/oxlint-plugin-voyager/baseline.json`.

## Where changes belong

- Feature logic in `src/features/*/services/` or hooks; content modules in `src/pages/content/` stay self-contained. Shared services and storage in `src/core/services/`; storage keys in `src/core/types/storageKeys/` (the backup test classifies each).
- Timeline and highlights: start from the owner map in `src/pages/content/timeline/README.md`. Plugins: `src/features/plugins/README.md`; host data that must update without a release travels only in the catalog host files (`src/features/plugins/remote/`).
- A plugin option is declared once, as a manifest setting with a value binding; a popup `panel` holds only what no manifest can declare (`src/pages/popup/officialPlugins/README.md`).
- Native features register a start/stop module in `src/pages/content/nativeFeatures.ts`; one listed in `src/features/plugins/sites/featureOwners.ts` runs only as its official plugin.
- A feature with phases an async result can outlive runs on `startMachine` (`src/features/plugins/runtime/stateMachine.ts`), not on hand-written flags or generation counters.
- Keep listener, observer and timer cleanup beside setup; sidebar remount, account change and teardown have different lifetimes.

## Verification

- Before a PR or a push to `main`: `bun run test:changed`, `typecheck` and `lint:check` on the final tree, plus `panel:check` or `cli:build` when the change reaches them. CI runs the rest; after pushing `main`, watch its run and fix forward.
- Anything a host page shows (content scripts, injected CSS, MAIN-world code) is proven on the live page with the `verify-in-browser` skill, with screenshots. Visual changes: check light and dark.
- Queue any full suite behind `lockf -k /tmp/voyager-verify.lock bun run verify:pr`; a failure that passes alone is load, not a regression.
- Implement the minimum; inspect sibling implementations before adding an abstraction. Features need a test that catches a real regression; a bug fix adds one only for a genuine coverage gap.
- Asked to push without branch instructions: fast-forward `origin/main`, never force-push. Link issues with `Fixes #n`. After a fix lands and posting is authorized, tell the reporter in their language that it ships in the next version.
