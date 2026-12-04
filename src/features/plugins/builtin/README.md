# Packaged official plugins

Every optional Gemini and AI Studio feature is a packaged official plugin run by `PluginHost`, as are the JS-backed features on other sites. Feature code is a fixed-id builtin here; ids, owners and the stage 7 rollback are in `sites/featureOwners.ts`. The migration recipe is [native-migration.md](../../../../.agents/skills/create-voyager-plugin/references/native-migration.md) and the popup list is [officialPlugins/README.md](../../../pages/popup/officialPlugins/README.md). This file keeps the decisions that still bind new work.

## Decisions

**The old setting stays the switch.** A bound id reads on/off from its existing sync key (`storage/legacyEnableBindingTable.ts`) and its settings from value bindings (`storage/legacyValueBindings.ts`); its `gvPluginsState` entry is ignored. Drive restores settings and plugin state as separate, non-atomic files, so one authority per plugin is what keeps either restore order consistent. A feature that had no switch got a new default-on sync key rather than a `gvPluginsState` entry. Making `gvPluginsState` the authority later is a data migration of its own (schema version, precedence, partial restores, mixed installs); entries have no per-field timestamps, so "last writer wins" cannot decide it.

**Bindings repeat production exactly.** `read` is the native reading of the key, invalid values and the missing-key default included; `derive` reproduces a native decision that read several keys or decided once per page. Values pass through the native normalizer, and a live change the native listener ignored keeps the last value. Resolvers only read; native write-backs go through `startLegacyWriteBack`.

**Shared keys stay shared.** Where one old key served both Gemini and AI Studio, the binding still does, and the popup says so. Per-site switches would be a product and data change, not a refactor.

**A binding gates its official id only.** A local plugin calling the same primitive follows its own `gvPluginsState` entry. Shared runtimes take resolved settings and never read the official switch, or "turn off the official one, turn on mine" could never work (`verbs/legacySwitchImports.test.ts`).

**No native fallback.** Turning an official plugin off starts nothing in its place, and a failed mount is reported, not covered by a second instance.

**Conflicts.** A resource is exclusive only where one runtime per page is proven (`runtime/resourceClaims.ts`); otherwise handlers stay composable. Nothing takes over live, and nothing is decided by which async work finished first (`runtime/resourceArbiter.ts`).

**Upgrades.** After an extension update an open page keeps its old runtime until its next normal load: no hot takeover, no sweep of older instances, no forced reload. A build only guarantees that its own plugins tear down completely.

**Permanent services stay outside plugins.** Page services such as the account bridge, history timestamps and Safari MAIN-world bridges stay in `NATIVE_FEATURES` (`src/pages/content/nativeFeatures.ts`). A plugin consumes them; its switch never stops them.

## User data

Only execution moved; no stored data did. A migration keeps each old key's area, missing-key default, explicit `false` and enum values, and sync-backed keys stay in the settings backup. `gvPluginsState` stays local and changes only through the background's locked writes. Turning a plugin off removes UI and listeners only, never records (drafts, stars, timeline, highlights, folders, prompts) or pending data operations.

Gemini drafts stay keyed per pathname (`gvDraft_<pathname>`), not per account. The draft primitive's `gvDraft:<site>:…` keys were not adopted for Gemini, because stripping `/u/N/` would merge accounts' new-chat drafts and lose the old ones.

Turning a plugin off is not a page teardown: account change, route change and sidebar remount keep their own lifetimes.
