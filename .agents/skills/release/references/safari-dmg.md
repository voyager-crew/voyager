# Safari Release CI and Recovery Reference

For a failed `build-safari-release` job, or a local Safari release artifact the user explicitly asked for. Normal releases use CI; never repeat this flow locally after pushing a tag.

Read `.github/workflows/release-safari.yml` and `scripts/build-safari-release.sh` before changing the procedure, and invoke the tracked script rather than copying its pipeline, so CI and local recovery cannot drift. The release tag's commit must already be on `origin/main`, so `main` is pushed before the tag.

The old-looking bundle IDs (`com.yourCompany.Gemini-Voyager`, its `.Extension`, the iCloud container `iCloud.com.yourCompany.Gemini-Voyager`) are deliberate. Never rename them: existing Safari installs, permissions, native messaging, CloudKit data and Sparkle updates depend on them. The app itself is named `Voyager`, never `Gemini Voyager`.

## Safe local checks

These checks do not publish anything:

```bash
bun run build:safari
bash -n scripts/build-safari-release.sh
bash -n scripts/generate-sparkle-appcast.sh
```

A Debug `xcodebuild` of the `Voyager` scheme (with the AGENTS.md derived-data paths) proves compilation only, not Developer ID export, notarization, Sparkle signing, installation or live Safari behavior.

## Full local recovery build

Only when CI cannot be recovered or the user explicitly asks for a local artifact. It needs:

- a Developer ID Application identity,
- installed app and extension provisioning profiles,
- a notarytool keychain profile or Apple ID app-specific password,
- the Sparkle private key in Keychain or `SPARKLE_PRIVATE_KEY`.

Prefer a keychain profile so credentials never enter shell history:

```bash
VERSION=$(node -p "require('./package.json').version")
TAG="v${VERSION}"
OUT="/tmp/voyager-safari-${VERSION}"

VOYAGER_APP_PROFILE_NAME="{APP_PROFILE_NAME}" \
VOYAGER_EXTENSION_PROFILE_NAME="{EXTENSION_PROFILE_NAME}" \
NOTARY_KEYCHAIN_PROFILE="voyager-notary" \
scripts/build-safari-release.sh "$TAG" "$OUT"
```

The script generates:

```text
/tmp/voyager-safari-{VERSION}/voyager-v{VERSION}.dmg
/tmp/voyager-safari-{VERSION}/appcast.xml
```

Before uploading, inspect the exact artifact set and confirm the GitHub Release tag exists. Verify that existing user authorization covers uploading these artifacts and replacing any existing assets (`--clobber`); ask only if that concrete authorization is missing. Follow the publication boundaries in [SKILL.md](../SKILL.md), and wait until the automated release is no longer producing or uploading Safari artifacts:

```bash
node scripts/verify-release-privacy.mjs \
  "$OUT/voyager-v${VERSION}.dmg" "$OUT/appcast.xml"
gh release upload "$TAG" \
  "$OUT/voyager-v${VERSION}.dmg" "$OUT/appcast.xml" --clobber
```

## Failure triage

| Failure                        | Check first                                                  | Correct response                                                                         |
| ------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Missing Safari secret          | `Check required Safari release secrets` log                  | Add/rotate the named repository secret, then rerun the failed workflow.                  |
| Missing extension bundle files | `Missing Safari extension bundle files` in the build log     | Register the listed `public/` entries in `project.pbxproj`, then rerun.                  |
| Certificate import fails       | P12 secret and password; certificate expiry                  | Replace the P12/password secrets. Do not alter bundle IDs.                               |
| Provisioning profile fails     | Profile UUID, app ID, CloudKit entitlement, iCloud container | Regenerate the matching Developer ID profiles and replace the base64 secrets.            |
| Archive cannot find scheme/app | Project path and `Voyager` scheme                            | Fix stale instructions or project wiring; do not fall back to `Gemini Voyager`.          |
| Export signing fails           | Profile names, Developer ID identity, team ID                | Fix signing inputs; do not switch to ad-hoc signing.                                     |
| Binary is not universal        | `lipo -archs Voyager.app/Contents/MacOS/Voyager`             | Fix archive architecture settings before releasing.                                      |
| Notarization rejected          | `notarytool` result JSON/log                                 | Fix the reported signing/bundle problem and rebuild; never upload an unnotarized DMG.    |
| Sparkle key mismatch           | `SPARKLE_PRIVATE_KEY` vs `SUPublicEDKey`                     | Restore the matching existing private key. Never rotate the public key casually.         |
| Privacy check fails            | Exact path or secret pattern in the log                      | Remove the leak at its source and rebuild every affected artifact.                       |
| DMG/appcast missing downstream | Safari artifact upload/download steps                        | Rerun the failed job; do not create a GitHub Release without the expected Safari assets. |

After recovery, verify the workflow log shows successful notarization/stapling, `appcast.xml` has `sparkle:edSignature`, and the GitHub Release contains both Safari assets.
