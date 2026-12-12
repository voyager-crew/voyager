# Extension size budgets

Run `bun run build:all && bun run bundle:check` for Chrome, Firefox and Safari. This is part of `bun run verify:pr`. Edge needs `zip`. Use `bun run build:edge && bun run bundle:check edge` for it. CI checks each browser immediately after its production build.

For a single browser, replace `chrome` in both commands below. Rebuild after switching revisions. The check reads existing files and cannot tell if they are stale.

```sh
bun run build:chrome
bun run bundle:check chrome
```

| Metric     | Bytes counted                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| content    | All manifest content scripts and CSS across sites, including the CRXJS loader target and static imports and re-exports.          |
| background | The service worker or background scripts plus static imports and re-exports.                                                     |
| unpacked   | All files in the browser's web extension build, including deferred code, fonts and images.                                       |
| zip        | The same files compressed in memory with JSZip DEFLATE level 6, without directory entries or signing. Store archives can differ. |

Each graph counts shared modules once. A module in both graphs counts in each. Content is a union across hosts. These figures do not measure a single page load, native app size, CPU time or memory. Use `bun run test:performance` for the runtime regression suite.

The initial [limits](bundle-size-budget.json) use production builds at `ffc41724` plus 2% for each script graph and 3% for package totals, rounded up to 10,000 bytes. Negative remaining bytes fail the build. Missing entries or an unrecognized loader also fail the check.

On failure, build the base and candidate with the same toolchain. Compare the affected metric and inspect the largest changed chunks or assets. Remove unused code, defer optional imports or shrink assets first. For an intentional increase, change only the affected limits and include both measurements, the cause and the tradeoff in the PR.
