# Shared timeline

`TimelineEngine` composes one conversation from the owners in this directory; start at the owner
whose file header names the behavior. Each site supplies a `TimelineAdapter` (turn source,
viewport, identity, storage policy): Gemini's lives in
[`src/pages/content/timeline/`](../../pages/content/timeline/README.md), every catalog site uses
`adapters/catalog/`.

- Every route reads and edits through `TimelineDataSession`, backed by `TimelineState`. Never add a
  second store or write queue beside it and `outlineSaveQueue`.
- The background is the only writer of catalog outlines (`catalogOutlineWriter.ts`), stars (Saved
  Library) and catalog send times (`adapters/catalog/sendTimesStore.ts`). Pages read storage and
  refresh on its change events.
- Star and outline edits are refused until their store's first read succeeds (`TimelineHydration`),
  and an unverified Gemini DOM-window `u-N` never receives a stored turn's star or deep link.
- `.gemini-timeline-bar`, `.timeline-track-content` and `.timeline-style-compact` are public names:
  user plugin CSS and `src/pages/content/nativeHealth/pageEvidence.ts` select them. Keep them.
- `turnNavigator` stays the entry for old remote catalogs: keep its existing parameters and their
  engine floors compatible.
