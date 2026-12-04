# Store Recovery

For a failed store submission or an explicitly requested Firefox-only code hotfix. Read the current `.github/workflows/release.yml` inputs and the failed run first, and apply the authorization rules in [SKILL.md](../SKILL.md).

## Establish the failed stage

Inspect `gh run view {RUN_ID} --log-failed` and `gh release view "v{VERSION}" --json assets`. A later Chrome or Edge failure does not undo an existing GitHub Release or AMO submission. Firefox signing can stay quiet for several minutes; wait for an actual error before calling it stuck. Compare only the affected store's secret names (`gh secret list`) with the `secrets.*` its workflow reads, never their values.

## Chrome or Edge submission retry

The retry reuses `voyager-chrome-v{VERSION}.zip` from the existing GitHub Release; confirm that asset exists and is the intended version. A submission failure never calls for a bump, rebuild or new tag. Dispatch `release.yml` with `version={VERSION}` and exactly one store flag, `publish_only=true` (Chrome) or `publish_edge_only=true` (Edge). Reuse existing retry authorization for that version and store; a diagnosis alone authorizes no submission.

## Firefox-only code hotfix

Keep the shared three-part version and dispatch `release.yml` from `main` with a four-part version (for example `1.6.0.1`) and `publish_firefox_only=true`. First confirm the fix is on `main`, its checks pass, and the matching three-part GitHub Release exists. The run signs and submits to AMO and replaces the Firefox XPI on that release under its three-part filename, so authorization must cover both. The next normal release sorts above it (`1.6.1 > 1.6.0.1`).

## Verify recovery

Verify the selected store's actual upload or submission result; for a Firefox hotfix also the privacy and signing success and the replaced XPI with the four-part manifest version. Report submission separately from store approval. When the same failure recurs, fix the identified cause before retrying; unchanged inputs are never redispatched. A Safari failure blocks the GitHub Release and belongs in [safari-dmg.md](safari-dmg.md).
