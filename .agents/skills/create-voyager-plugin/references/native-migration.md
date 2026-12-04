# Migrate a native Gemini or AI Studio feature

The decisions that bind a migration and the popup half are at the end of this file. Paths are relative to `src/features/plugins/` unless they start with `src/`.

Edit input width (`voyager.gemini-edit-input-width`) is the reference migration: a switch, a slider, its own lifetime, no business data, no MAIN-world bridge. Copy its shape before inventing one.

## Order of work

1. **Values.** A slider or other stored number keeps its range, normalize and derived switch reading in `src/core/utils/chatAppearanceValues.ts` or a sibling `*Values.ts`, so the native reading, the binding and the handler share one function.
2. **Manifest.** Feature code becomes a fixed-id builtin, `builtin/<site><Feature>Manifest.ts`, with relative imports (the docs plugin table imports it without the `@/` alias), registered in `builtin/index.ts`. Pure CSS or a shipped public primitive goes in `catalog/sites/{gemini,aistudio}/plugins/<id>/` instead.
3. **Owner.** Add the feature to `sites/featureOwners.ts` with `handlers: []` unless a public primitive is deliberately opened to local plugins, and `healthTracking: false` for a default-on feature.
4. **Bindings.** The enable binding in `storage/legacyEnableBindingTable.ts` reads exactly what the native code read, invalid values included; `derive` covers a decision that reads several keys or decides once per page. A feature that had no switch gets a default-on sync key in `StorageKeys` plus its backup default.
5. **Handler.** `src/pages/content/<feature>/pluginHandler.ts` hangs every effect on `PluginScope`. A native module that rewrote storage keeps that through `startLegacyWriteBack`. Register it in `src/pages/content/pluginNativeRegistration.ts`.
6. **Admission.** Replace the native start with `admission.admit('<site>', '<feature>')`, then delete the native call, its `NATIVE_FEATURES` entry and the native module. Page services the feature depends on stay.
7. **Popup.** Add the row in the same change that removes the old control, so one switch never shows twice.
8. **Docs.** The guide page in every locale names the popup path as **topic card title → row name**, in that locale's actual strings.

## Tests

- Move the native module's regressions into the handler's unit test.
- Drive the real `BuiltinPluginSource` + `PluginHost` + legacy snapshot feed through: never set, explicit off, explicit on, derived on (and its write-back), live switch and value changes, live removal before the host unmounts, off then on during a debounce (one stylesheet; observers and listeners back to baseline), not admitted (does not run), and the admission point itself drawing and subscribing to nothing.
- Mutate once each: remove the binding, remove the `admit`, remove the key guard (for example the `firstRead` check). Each must turn a test red; restore it.

`PluginScope` suffices when the feature only mounts and tears down. Use `startMachine` when an async result can outlive the phase that started it (AGENTS.md, "Keep changes incremental").

Finish with the AGENTS.md checks plus `i18n:check`, `plugin:check` and `skills:build`, then `verify-in-browser`.

## Decisions

**The old setting stays the switch.** A bound id reads on/off from its existing sync key (`storage/legacyEnableBindingTable.ts`) and its settings from value bindings (`storage/legacyValueBindings.ts`); its `gvPluginsState` entry is ignored. Drive restores settings and plugin state as separate, non-atomic files, so one authority per plugin is what keeps either restore order consistent. A feature that had no switch got a new default-on sync key rather than a `gvPluginsState` entry. Making `gvPluginsState` the authority later is a data migration of its own (schema version, precedence, partial restores, mixed installs); entries have no per-field timestamps, so "last writer wins" cannot decide it.

**Bindings repeat production exactly.** `read` is the native reading of the key, invalid values and the missing-key default included; `derive` reproduces a native decision that read several keys or decided once per page. Values pass through the native normalizer, and a live change the native listener ignored keeps the last value. Resolvers only read; native write-backs go through `startLegacyWriteBack`.

**Shared keys stay shared.** Where one old key served both Gemini and AI Studio, the binding still does, and the popup says so. Per-site switches would be a product and data change, not a refactor.

**A binding gates its official id only.** A local plugin calling the same primitive follows its own `gvPluginsState` entry. Shared runtimes take resolved settings and never read the official switch, or "turn off the official one, turn on mine" could never work (enforced by `verbs/legacySwitchImports.test.ts`).

**No native fallback.** Turning an official plugin off starts nothing in its place, and a failed mount is reported, not covered by a second instance.

**Conflicts.** A resource is exclusive only where one runtime per page is proven (`runtime/resourceClaims.ts`); otherwise handlers stay composable. Nothing takes over live, and nothing is decided by which async work finished first (`runtime/resourceArbiter.ts`).

**Upgrades.** After an extension update an open page keeps its old runtime until its next normal load: no hot takeover, no sweep of older instances, no forced reload. A build only guarantees that its own plugins tear down completely.

**Permanent services stay outside plugins.** Page services such as the account bridge, history timestamps and Safari MAIN-world bridges stay in `NATIVE_FEATURES` (`src/pages/content/nativeFeatures.ts`). A plugin consumes them; its switch never stops them.

## User data

Only execution moved; no stored data did. A migration keeps each old key's area, missing-key default, explicit `false` and enum values, and sync-backed keys stay in the settings backup. `gvPluginsState` stays local and changes only through the background's locked writes. Turning a plugin off removes UI and listeners only, never records (drafts, stars, timeline, highlights, folders, prompts) or pending data operations.

Gemini drafts stay keyed per pathname (`gvDraft_<pathname>`), not per account. The draft primitive's `gvDraft:<site>:…` keys were not adopted for Gemini, because stripping `/u/N/` would merge accounts' new-chat drafts and lose the old ones.

Turning a plugin off is not a page teardown: account change, route change and sidebar remount keep their own lifetimes.

## Popup row

The popup side, done in the same change that removes the old settings row (paths under `src/pages/popup/officialPlugins/`):

1. Add the entry to `OFFICIAL_PLUGIN_ENTRIES` (`officialPluginEntries.ts`) at its position in its topic card, carrying over the old row's search words (`searchKeys`, `searchAliases`, `formerSectionTitle`). Add optional fields only when no manifest setting can declare the control.
2. A panel goes in `officialPluginPanels.tsx` with its keys in `OFFICIAL_PANEL_KEYS`; it takes `enabled` from the row and persisted values from the snapshot.
3. Remove the old UI: the card row, its hook state and storage defaults, its section id and AI Studio allowlist entry (`nativeSiteCapabilities.ts`) and its search entry.
4. Delete strings used only by the removed row and not kept as search words or `messageKeys`, in all 10 locales; run `bun run i18n:check`.
5. Add the id to `MOVED_SWITCHES` (`__tests__/officialPluginListSwitches.ts`) and move the old card's assertions.
6. Every locale's guide page for the feature names the popup path as "**topic card title** → **manifest row name**", in that locale's strings.
