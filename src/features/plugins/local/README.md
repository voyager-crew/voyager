# Local plugins (`local/`)

A user can import a declarative plugin they wrote, or one Create mode wrote with an AI, without publishing it. Ids are stored as `local.<id>`, a namespace no official source may claim (`sources/defaultSources.ts`). Create mode lives in `creation/`, `authoring/` and `src/pages/content/createMode/`; the script tier is [scripted/README.md](../scripted/README.md).

Decisions the code does not state on its own:

- **The gate is never weaker than the remote catalog's.** `validateLocalManifest.ts` is the catalog gate plus local-only rules (`localPluginRules.ts`), which turn a plugin that would import and then do nothing into an actionable error.
- **Host access never exceeds an official plugin's.** `matches` must stay inside a plugin platform's or a native surface's `matches` (`sites/nativeSurfaces.ts`), so enabling a local plugin requests no access an official plugin could not.
- **Every import lands disabled, re-imports included.** A new version may add a `native` op, so the user re-inspects it before turning it back on.
- **Local CSS may restyle anything,** Voyager's own UI and `--gv-*` variables included. Only `theme` on Gemini and AI Studio and the native ops a site keeps closed (`sites/hostPolicy.ts`) are refused.
- **Manifests stay on the device.** Their enable state rides the plugin-state Drive backup, but the manifests do not, and a restore may turn a local plugin off but never on. Export keeps a copy.
