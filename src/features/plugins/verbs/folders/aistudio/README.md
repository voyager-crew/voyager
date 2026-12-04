# AI Studio folders

AI Studio's folders run as the official `voyager.aistudio-folders` plugin over a session the page holds, and the two have different lifetimes:

- **The session is the data half** ([`aistudioFolderSession.ts`](../../../../../pages/content/folder/session/aistudioFolderSession.ts)): the repository, the sync-to-local migration, the account scope, the popup's cloud-sync answers and the commands. The content script's start point holds it for the page's lifetime, so it outlives the plugin.
- **This folder is the view** (entered from [`activate.ts`](activate.ts)), attached only while the plugin runs. Turning the plugin off removes every view effect and suspends edits and the account poll, but keeps the storage and message listeners. An account release resets the tree, dialogs and library selection; a nav rebuild re-injects the panel.

Each module's header states its own part. Sidebar width is a separate official plugin; turning it off leaves the folders running.
