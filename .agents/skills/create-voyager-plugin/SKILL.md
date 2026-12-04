---
name: create-voyager-plugin
description: Create or change a Voyager catalog plugin, site adapter or native primitive, or turn a native Gemini/AI Studio feature into an official plugin.
metadata:
  version: '2.0.0'
---

# Create a Voyager plugin

Paths are relative to `src/features/plugins/`. The gates are `bun run plugin:check <dir>`, `bun run test src/features/plugins` and `bun run catalog:build` (inspect its diff); fix what they report. `src/features/plugins/README.md` explains the model, `remote/DECISIONS.md` the reasons.

Pick the path:

- **Catalog plugin**: a stylesheet plus `addClass`/`setAttribute`/`setStyle`/`hide`, or a `native` op on a shipped primitive. Scaffold with `bun run plugin:new <segment> --site <site>`; ships bundled and remote.
- **Site adapter**: the site redesigned, or a semantic key is missing: `catalog/sites/<site>/site.json`. An existing site's fix travels remotely; a new site needs a release.
- **Primitive**: behavior that needs events, its own state or Voyager-built DOM, so it cannot be data: `verbs/<name>/` ([verbs/README.md](../../../src/features/plugins/verbs/README.md)). Needs a release; the calling plugin usually lands in the same PR.
- **Official plugin**: a native Gemini/AI Studio feature, packaged only: [native-migration.md](references/native-migration.md).

A new primitive or site needs the maintainer's explicit approval of the approach; loading this skill grants none. A selector fix within an existing site needs none.

Judgment the gates cannot make:

- Prefer a semantic key to a raw selector; raw selectors break first on a redesign.
- Leave out a site key the host cannot honestly provide. A wrong selector fails silently in every plugin that trusts it; a missing one shows `needs-semantic`.
- Widening a site's `matches` widens every plugin under it; recheck that each still belongs there.
- Add `contributes.settings` only for values a person should control, and a one-line `changelog` when a version changes behavior.
- A plugin that needs an unreleased _fix_ to a released primitive declares `"engine": ">=next"`: merging publishes the catalog before the fix ships, and the `sinceEngine` check cannot see fixes.
- Voyager UI that carries a site's colour reads `--gv-pm-brand-h`, never a literal hue; a literal is how the Vim HUD stayed Gemini green on DeepSeek.
- A primitive is a published API: params are only added, always optional; anything breaking ships under a new name.

PR evidence: light and dark on a real conversation (site, rough length, private content redacted); the directory's `plugin:check` output; the target count measured in the page (`document.querySelectorAll(sel).length`), or before and after for pure CSS. A zero count while the site's `userTurn` matches is the `no-effect` failure: a selector is missing. Live checks use `verify-in-browser`; evidence tiers are in voyager-contribute's [browser-testing.md](../voyager-contribute/references/browser-testing.md).

A personal plugin needs no PR: point the person to https://voyager.nagi.fun/skills/write-voyager-plugin/SKILL.md. Its implementation and gate are in `local/README.md`; after changing a primitive, a site's keys or the local gate, run `bun run skills:build`.
