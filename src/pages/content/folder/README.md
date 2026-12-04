# Gemini folders

Start at the owner whose file header names the behavior. Data lives in the page-lifetime session
([`session/geminiFolderSession.ts`](session/geminiFolderSession.ts)), which also serves cloud sync
and Folder-as-Project while folders are off; the packaged plugin's view
([`verbs/folders/gemini/view.ts`](../../../features/plugins/verbs/folders/gemini/view.ts)) attaches
to it. AI Studio has its own
[session and view](../../../features/plugins/verbs/folders/aistudio/README.md).

Account changes, sidebar remounts and destruction have different lifetimes:

- Async writes keep their original session and snapshot; imports and syncs also capture an
  activation, so a stale completion is rejected even after the user returns to the same account.
- Start document-level deletion tracking before waiting for the sidebar, in floating mode too.
  Remounts keep it; destruction removes it.
- Floating recovery is not explicit floating mode.

Integration tests compose session and view with
[`__tests__/geminiFolderManager.ts`](__tests__/geminiFolderManager.ts); UI tests use
[`__tests__/folderViewHarness.ts`](__tests__/folderViewHarness.ts). Gem icons:
[Adding Gem Support](../../../../.github/contributing/en/adding-gem-support.md).
