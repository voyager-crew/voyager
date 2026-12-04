# Export

Start at the owner whose file header names the behavior. `index.ts` is the entry the
`conversationExport` primitive mounts; file writing lives in `src/features/export/`.

- A site with `export.messageKey` guarantees that DOM order inside each mounted window equals
  conversation order. Without that guarantee it uses `read: "mounted"`.
- Fork and export share Gemini pairing (`conversationDom.ts`) but not turn ids: keep `makeTurnId`
  (`fork/turnId.ts`) and `resolveUniqueExportTurnIds` (`selectionIds.ts`) separate.
- Final builders read Saved Library stars once per build; no page star cache takes part.
