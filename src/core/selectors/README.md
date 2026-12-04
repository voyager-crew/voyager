# Site page detection data

Locator fragments live in `catalog/sites/<site>/selector-data/`; [`contracts/`](contracts/) lists the keys each site may receive online; [`trust/`](trust/) gives every key a tier, checked by `__tests__/trust.test.ts`. Transport and cache: the [remote catalog](../../features/plugins/remote/README.md).

## Invariants

1. Tier A keys need independent page proof; Tier B keys trust the official catalog under the [mount rule](placement.ts); §6 protocols stay packaged.
2. A site override is never weaker than at baseline: declarative `sidebar` and `headerActions` keep their original catalog trust, while placement reads add Tier B mount safety.
3. With Online updates off or no remote data, every site behaves as the bundle does.

## Choosing a tier

Classify a key by the strongest thing any consumer does with it:

- **A**: drives a host action (click, send, stop, delete, type, navigate, open a menu), supplies stored or exported data (titles, timeline text, export roots, filenames, IDs, saved prompts), or decides which conversation, turn, account, Gem, folder or project an operation uses. Before acting, a Tier A consumer reads one captured view, then proves the whole result and its owner from independent native or bundled evidence; anything partial, reordered or conflicting reruns the whole operation on the bundle. A node found by a remote query proves nothing by itself.
- **B**: only positions, mounts, aligns or avoids Voyager's own UI. No ownership proof; zero matches fall back for that operation.
- **S6**: a packaged protocol that never travels online (see below).

A mixed-use locator is Tier A unless placement gets its own key. A fragment's filename does not decide its tier. A key that stays packaged carries a `why`: for Tier A and S6, why no replacement could be proved without trusting the replacement itself.

## Packaged boundaries

Host admission, account controls, content IDs and parsed-ID equality, destructive actions, native clone sanitizing and ARIA association stay packaged. So do send/Stop/IME/disabled checks, click sequences, editor writes, source and origin policy, HTML/MathML serialization, model metadata, CSS and Voyager-owned DOM. Gemini and AI Studio official plugin manifests stay packaged; remote timeline manifests keep their packaged data-backend, conversation and account parameters.

So a name or structure change can be repaired online only while the underlying content, identity and interaction protocols still hold. CSS, account, ID, model metadata, virtualization or image-algorithm changes still need a release.

## Rollback runbook

1. Fix the site's fragment on main and keep the failing DOM fixture; the commit must yield a higher first-parent `catalogRevision`.
2. Run the affected tests and `bun run catalog:build`; inspect each affected host file's revision, `site.locators` keys and size limits.
3. Publish through the Pages workflow, purge each affected `/catalog/hosts/<host>.json` CDN entry and fetch those URLs to check.
4. Clients apply it after their next check and a page refresh. To withdraw every fix, publish a newer host file with `site.locators` absent or empty **and** every admitted `site.selectors` value restored to its packaged value; emptying `site.locators` alone leaves semantic-key fixes active. Keep the withdrawal in later publications until a reviewed fix restores them.
5. A build with `VOYAGER_PLUGIN_CATALOG_REMOTE=off` disables the whole channel.

Locally, turning **Online updates** off and refreshing restores bundled profiles and baseline semantic reads without clearing user data or the catalog cache. Withdrawal cannot undo an action already completed.
