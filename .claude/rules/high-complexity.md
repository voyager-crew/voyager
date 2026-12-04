# High-complexity modules

Before changing logic, serialized formats, account scope or data handling in these, read the whole file, list the features it serves, keep user data intact, and run the full suite (`lockf -k /tmp/voyager-verify.lock bun run test`).

| Module | Watch for |
| --- | --- |
| `DataBackupService` | Races during unload. |
| `GoogleDriveSyncService` (`GoogleDrive*.ts`) | Per-account scope across folders, prompts, settings, plugins, starred, forks, timeline, highlights. |
| `AccountIsolationService` | Hard isolation that Drive sync relies on. |
| `features/folder`, `pages/content/folder` | Drag-and-drop and sync feedback loops. |
| `features/export`, `pages/content/export` | Host UI changes, browser differences. |
| `features/plugins/storage` | Legacy bindings decide which store is authoritative per plugin; a bound id ignores `gvPluginsState`; keep both backups restorable in either order. |
