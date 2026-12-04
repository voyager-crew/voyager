# Migrate a native Gemini or AI Studio feature

The decisions (legacy keys stay the switch, no native fallback, conflict and upgrade rules) are in [`src/features/plugins/builtin/README.md`](../../../../src/features/plugins/builtin/README.md); the popup half is [Adding a row](../../../../src/pages/popup/officialPlugins/README.md#adding-a-row). Paths are relative to `src/features/plugins/` unless they start with `src/`.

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
