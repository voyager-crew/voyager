# Popup official plugin list

Every packaged Gemini / AI Studio official plugin is one row in a popup topic card, and that row is its only switch. The list is presentation only: whether a plugin runs and which key holds its switch belong to `featureOwners.ts` and the legacy bindings (`src/features/plugins/storage/`). Each file's header states its part; `officialPluginRegistry.test.ts` holds the contract.

## Principles

- One feature, one switch, and the switch is the row; no second copy in another card.
- Order is fixed: flipping a switch never moves a row. Topic cards are plain cards with no icons, counts or badges. Search, not nesting, finds a row.
- A row stays compact while off. Its settings and panel show only while it is on, and a panel mounts only then, so its polling and timers end with the switch.
- A row shows the **stored preference**, not what the current page decided. What the page does differently shows as the note under the row.
- The list adds no storage keys. A feature with no old key gets a default-on sync key plus a binding, so downgrade is safe: an older version reads the same keys.

## Reading and writing

- `usePopupPlugins` subscribes before its first read, so a change during that read is not lost, and rows render only after the first read lands, so a default never flashes over a stored choice.
- Older hooks keep only actions and transient state, never a copy of a persisted value: a copy read once goes stale after a restore.
- The popup resolves without `wasChangedLive`, so it does not guess the page's history, and the page can legitimately differ (a page that saw only a width change live stays off while the popup derives on). Tests assert that a row equals the stored preference, never the page state.
- Every listed plugin is legacy-bound, so the list never writes `gvPluginsState` for it; restoring the settings and plugin backups in either order then cannot disagree.
- Sliders save on commit, not on a debounce flushed at close: the popup closes without a React cleanup, so a flush is unreliable.

## Declaring a row's controls

| Control                                                                                                    | Declared as                                                                                                       | Examples                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| A choice or scalar the user sets (give the handler `updateSettings` so a change applies without a restart) | Manifest `contributes.settings` plus a value binding; booleans write at once, numbers through `sliders` on commit | Chat / edit input width, font size, line height, Gems sidebar count, usage used/remaining, formula copy format, highlight markers, timeline options |
| An enum the schema cannot express, a note, an action button, a live probe                                  | `panel` (below the settings) or `inlinePanel` (in place of the manifest's settings)                               | Timeline actions, Context Sync, Visual effects, the formula copy note                                                                               |
| A switch that is not a plain write (a permission flow)                                                     | `control`; the popup supplies it                                                                                  | Response notification                                                                                                                               |

A manifest setting reaches every surface: the popup row, the options page and the in-page Voyager panel (`src/pages/panel/features/rowOptions.ts`). A `panel` renders in the popup and options page only, never in the in-page panel.

**Permission flows.** The response notification control calls the original flow synchronously, with no `await` before the permission request: Firefox needs that request to be the gesture's first await. The undo wrapper calls the control first for the same reason. Chrome and Edge may close the popup during the prompt, so the control persists the intent first.

## Accessibility and RTL

- A row switch is labelled by the plugin name and described by its description; the options under a row are a `role="group"` with a unique `aria-label`. When a search filters out the focused row, focus stays in the search box.
- The popup sets no direction, so each topic card sets `dir="rtl"` for RTL languages. Rows and panels use logical properties only (`ps-*`, `ms-*`, `text-start`), never a physical `left`.
- Icons use `lucide-react`; add no Material Symbols.

## Adding a row

The runtime side of a migration follows [native-migration.md](../../../../.agents/skills/create-voyager-plugin/references/native-migration.md); this is the popup side, done in the same change that removes the old settings row.

1. Add the entry to `OFFICIAL_PLUGIN_ENTRIES` (`officialPluginEntries.ts`) at its position in its topic card, carrying over the old row's search words (`searchKeys`, `searchAliases`, `formerSectionTitle`). Add optional fields only when the control table above calls for one.
2. A panel goes in `officialPluginPanels.tsx` with its keys in `OFFICIAL_PANEL_KEYS`; it takes `enabled` from the row and persisted values from the snapshot.
3. Remove the old UI: the card row, its hook state and storage defaults, its section id and AI Studio allowlist entry (`nativeSiteCapabilities.ts`) and its search entry.
4. Delete strings used only by the removed row and not kept as search words or `messageKeys`, in all 10 locales; run `bun run i18n:check`.
5. Add the id to `MOVED_SWITCHES` (`__tests__/officialPluginListSwitches.ts`) and move the old card's assertions.
6. Every locale's guide page for the feature names the popup path as "**topic card title** → **manifest row name**", in that locale's strings.
