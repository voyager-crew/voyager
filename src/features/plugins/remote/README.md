# Remote host catalog (`remote/`)

The official CSS/JSON plugins and site data ship as a snapshot in the extension, and the same data is published per host at `<base>/hosts/<host>.json` (`remote/config.ts`). A selector fix or plugin update can reach users without a store release, while the engine that reads it still ships in the package. This is Voyager's only online channel for host-page data; executable code never travels through it. Decisions and their reasons are in [DECISIONS.md](DECISIONS.md).

Where the rules live:

- **Which copy of a plugin id wins** (builtin and build-only ids, engine ranges, the `revoked` kill switch, `local.*`): `mergePluginRecords` in `sources/defaultSources.ts`.
- **When a check runs and when a cached entry counts**: `hostCatalogPolicy.ts`; the background is the only fetcher (`hostCatalogRefresh.ts`).
- **Site data and page locators**: a remote adapter applies only when its `catalogRevision` is strictly newer than the bundle's. Each host reads only its own site's data; Gemini Enterprise reads Gemini's and both AI Studio hosts read AI Studio's. Trust tiers, OFF behavior and the rollback runbook are in [core/selectors/README.md](../../../core/selectors/README.md).

## Constraints that are not visible in code

**Renaming a plugin id.** Add the old id to `catalog/sites/<site>/revoked.json`, or its bundled copy keeps running beside the renamed plugin. A plugin merely absent from the catalog keeps its bundled copy, so a build omission cannot uninstall it.

**Packaged host records.** Gemini (including Enterprise) and both AI Studio hosts publish a narrow `site` record (`packagedSiteRecord.ts`) but the complete bundled `selectors` map, on purpose: Voyager v1.9.0 requests a file for every host and applies a valid matching override wholesale, and today it rejects these records only because it does not know `composerRoot` and `sendButton`. Before removing any selector key, verify that v1.9.0 still rejects the resulting record. `label` and `theme` stay because every released parser requires them.

**New behavior goes in a new top-level section.** An older client drops a whole known section that gains a key it does not know, so new switches (`exportThread`, `exportCrawl`, `timeline`) are new top-level sections, read as the default when invalid and reported in `sectionIssues`, which fails `catalog:build` but never the adapter. Their values are in [site.schema.json](../../../../docs/public/site.schema.json).

**Privacy disclosure.** Requests omit cookies and carry no page content or account identifiers; the host still sees IP address, User-Agent and the hostname in the URL. D13/D14 require the same coverage and disclosure in every privacy locale and store-listing draft.
