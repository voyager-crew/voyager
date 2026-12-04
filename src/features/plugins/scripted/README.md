# Scripted plugins (`scripted/`)

A scripted plugin is a local plugin that carries JavaScript, run through `chrome.userScripts` on Chrome and Edge only. It comes only from the user (Create mode, import or paste), never from a catalog: `validateManifest` refuses the tier unless the caller passes `allowScripted`, and `__tests__/allowScriptedCallSites.test.ts` pins which callers do. The background runtime is `src/pages/background/scriptedCreations/`; the page side is `src/pages/content/scriptedGuard/`.

## Security model

- **Enable is bound to the reviewed content.** Every import lands off. Turning one on stores the review hash of its `matches` and source (`scriptedReviewHash`), and a plugin runs only while its stored content still hashes to that value; anything else pauses it as `needs-review`.
- **Never the `MAIN` world.** Each plugin runs in its own `USER_SCRIPT` world with messaging off, behind the packaged prelude (`prelude/`).
- **Voyager never summarizes code.** The review shows the full source with one warning, because any summary of what code does would be a guess.
- **The enable state stays on the device** (`device-local` in `settingsBackupPolicies.ts`): no Drive upload or restore reads or writes it.

## Known gap

Chrome exposes `chrome.userScripts` only to contexts created after the user allowed user scripts. When the popup or panel sees the API and the background worker does not, the page runs the registrar itself (`client.ts`). Until the worker restarts, its crash guard sees no registrations, so a freeze in that window is not caught.
