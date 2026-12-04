---
name: release
description: Prepare, publish, or recover a Voyager release. Use for version bumps and releases, failed store submissions, or Safari release failures.
metadata:
  version: '1.5.0'
---

# Voyager Release

Repository scripts and `.github/workflows/release*.yml` are the source of truth; a release tag runs the whole pipeline in CI.

## Choose the requested workflow

- New release, version bump, or interrupted release preparation: [normal-release.md](references/normal-release.md).
- Failed Chrome or Edge submission, or an urgent Firefox-only hotfix: [store-recovery.md](references/store-recovery.md).
- Safari CI failure or an explicitly requested local recovery artifact: [safari-dmg.md](references/safari-dmg.md).
- Store listing copy about the plugin catalog connection (Chrome, Edge, Firefox): [store-listing-plugin-catalog.md](references/store-listing-plugin-catalog.md).

## Authorization and publication boundaries

The user's request and existing approval define the scope; loading this skill grants no additional permission. Complete authorized preparation and verification, and reuse approval for the same version, destination, and action. A diagnosis or preparation request does not by itself authorize publication.

Before a tag push, store submission or replacement upload, verify that the concrete action is authorized. Ask only when it is not, or when the version, scope or a possible blocker needs a decision; prepare the reviewable result first.

- A tag push publishes the GitHub Release, the Safari build and Sparkle feed, and the AMO, Chrome Web Store and Edge Add-ons submissions.
- Moving a published tag requires explicit authorization for that operation and is allowed only while no release artifacts have been produced. Otherwise recover the affected store or prepare a new version; never silently retag.
- Preserve unrelated changes and stage release paths explicitly. Never bypass hooks with `--no-verify`.
- Never run a local Safari release or upload a DMG while CI is producing the release.
- Failed required checks block tagging and publication. Fix failures caused by the authorized work and rerun affected checks; ask only when resolving a blocker needs new scope or a risk decision. An accepted unresolved failure remains reported as failed and never bypasses artifact signing, notarization, or privacy requirements.

## Completion

For preparation, report the version, scoped changes, verification results, and remaining publication step. For diagnosis, report the failing stage, evidence, and the concrete recovery path. Do not advance either request into publication automatically.

For publication or recovery, verify the actual result: GitHub assets and body, Safari notarization, privacy evidence and signed Sparkle feed, and each requested store's outcome. Submission is not availability, and a GitHub Release alone proves neither Safari nor any store.
