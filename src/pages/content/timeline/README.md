# Gemini timeline: owners and lifecycle

The engine and the owners of state, hierarchy, rail, preview, navigation and interactions live in
[`src/features/timeline/`](../../../features/timeline/README.md). This directory holds what Gemini
supplies: adapter, storage policy, turns and timestamps.

## Owners whose file name does not say it

| Behavior                                                                   | Owner                                                                        |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Builtin `voyager.gemini-timeline` start and `geminiTimeline*` settings     | `pluginHandler.ts`                                                           |
| Waiting for both timestamp page caches before a data session exists        | `features/timeline/adapters/gemini/activateSharedGeminiTimeline.ts`          |
| Gemini route/DOM lifetime and synchronous stop                             | `startGeminiTimelineRail.ts`                                                 |
| Selector discovery, turn collection; the only native-health reporter       | `GeminiTimelineTurnSource.ts`                                                |
| Star display, Library hydration, verified legacy aliases                   | `features/timeline/TimelineState.ts`                                         |
| Star persistence and cloud merges                                          | [Saved Library store](../../../features/savedLibrary/starStore.ts)           |
| Persisted rail width/position, including the v1 pixel to v2 percent change | `features/timeline/TimelineRailPlacement.ts`                                 |
| Timestamp opt-in and the shared page cache                                 | [`messageTimestampPageService`](../timestamp/messageTimestampPageService.ts) |
| The page-lifetime history timestamp store                                  | [`historyTimestampPageService`](../timestamp/historyTimestampPageService.ts) |

## Lifecycle boundaries

- Plugin scope abort stops the rail before the plugin cleanup ledger drains. The builtin and a
  local `turnNavigator` with `dataBackend: "shared"` claim one `timeline-rail` resource; turning
  off the holder hands it over.
- A viewport rebind keeps conversation state; a path change creates a fresh engine. Teardown
  cancels each owner's listeners, observers, timers and frames, and closing a surface cancels
  work that has not shown anything yet.
- Rail cleanup stops neither timestamp page service. Timestamp owners subscribe to the history
  store but never start or stop it; `gvTimelineEnabled` controls only the rail, and message times
  follow `gvShowMessageTimestamps`.
- State and timestamp owners capture the conversation URL, so delayed work keeps its account and
  conversation.

## Invariants

- A mounted `u-N` is a DOM-window position. Resolve it through `TimelineState` (a complete history
  mapping) before any star or hierarchy edit.
- [`@/core/gemini/turnSelectors`](../../../core/gemini/turnSelectors.ts) keys are not
  interchangeable: detection order decides which selector the timeline stores.
- A state repaint keeps the user's manual rail scroll. Sync to the native viewport only for
  navigation, native scrolling or a layout change.
- Highlights reach the rail only as data: `highlight/highlightTimelineAnnotations.ts` publishes to
  `features/timeline/timelineAnnotations.ts`, and neither side reads the other's DOM.
  `gv-highlight-mark--annotated` is a public name that custom plugins style.
