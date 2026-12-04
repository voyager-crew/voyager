# Normal Voyager Release

For a new release or interrupted preparation. Resume from verified state; never bump an already-prepared version again.

## 1. Establish scope

- Release from `main` unless the user chooses another branch. Files left by an interrupted attempt are acceptable only after checking their target version and contents.
- Derive the range from the last released tag. Match `v*`: non-release tags such as `pre-oss-rewrite` exist.

  ```bash
  PREV_TAG=$(git describe --tags --abbrev=0 --match 'v*')
  git log "${PREV_TAG}..HEAD" --format='%h %s' --no-merges
  ```

  The in-product changelog and the GitHub body use this same range. After [silent patches](#silent-patch) the changelog covers everything since the last release that has a note folder, so their fixes still reach readers.

- Classify open issues (`gh issue list --state open --limit 100`): recent bugs, `important` issues and maintainer promises, as blocking or not. Show the user the possible blockers before changing the version.
- Run `bun run release:stores`. A store still on an older version is reviewing, rejected or failed the last submission, and Chrome and Edge refuse an upload while one is in review: recover it ([store-recovery.md](store-recovery.md)) or wait, never submit over it.
- Compare secret names only, never values: `gh secret list -R voyager-crew/voyager --json name --jq '.[].name'` against the `secrets.*` names in `.github/workflows/release*.yml`. A missing Safari secret, or `VOYAGER_FIREFOX_OAUTH_CLIENT_SECRET`, blocks the GitHub Release.

## 2. Prepare the version and changelog

`bun run bump` (next patch) or `bun run bump {VERSION}` updates every version source and stamps `next` engine declarations; never type an engine version by hand. When `next` declarations land after the bump, `plugin:release:check` fails: run the same `bun run bump {VERSION}` again. The bump leaves prose and tests alone, so replace `>=next` in `docs/**` with the stamped version, and move test fixtures pinning `>=next` for a capability this release ships to that version.

### Silent patch

When the maintainer asks for a silent patch (typically a fix for a host redesign), write no note folder: the release then opens no changelog popup and lights no badge. Skip the site check in step 5; the GitHub body is still written.

Otherwise create `src/pages/content/changelog/notes/{VERSION}/` following [changelog.md](changelog.md). Account for every commit in the range first, scaled to its size:

- **15 commits or fewer**: read them yourself (`git show <sha> --stat`, the diff where the subject is ambiguous). No subagents; the transcription loss outweighs the parallelism.
- **More than 15**: still read the range yourself, and delegate only the groups where the message alone would mislead: same-scope clusters containing `fix`, `revert` or `ux`, where a later commit may cancel, narrow or exceed an earlier one. **At most 4 agents.** Pure `ci`, `docs`, `chore`, `build`, `test` or `refactor` groups are decided from their type.

Per commit, establish the actual user-facing effect, whether it matches the message, and whether it belongs in the note. Pairs that net to zero inside the window (a `revert` of a `feat`, a `fix` deleting most of the feature before it) never reach the note.

## 3. Verify the final release tree

Finish the bump, the note and any release fixes first. `bun run lint` can modify files, so run it first and inspect its diff, then:

```bash
bun run plugin:release:check
lockf -k /tmp/voyager-verify.lock bun run verify:pr
```

`plugin:release:check` stays separate from `verify:pr` because main's development tree may hold `next`. Commit and tag only after both pass. A later change to tested inputs reruns the affected checks; a build-affecting change reruns `build:all`, not only Chrome.

## 4. Commit and tag locally

Recheck status and HEAD, then stage the release paths explicitly: the version sources the bump changed (`git diff --name-only`), the note folder, and each engine file it stamped under `src/features/plugins/verbs/` and `catalog/**/plugin.json`, with only the bump's replacements. Recheck `git diff --cached --name-only` immediately before every commit: a `git mv` or earlier `git add` leaves entries in the index, and that is how unrelated work joins a release commit.

Commit as `chore(release): v{VERSION}` with the harness's attribution footer. Confirm the commit matches the tested tree, hook edits included, then `git tag "v{VERSION}"`.

## 5. Push the authorized release

Check the tag and commit against the authorization rules in [SKILL.md](../SKILL.md). Publish in this order:

1. **`git push origin main`.** `deploy-docs.yml` first publishes `create-voyager-plugin@{VERSION}` to npm (the docs tell users to run `npx create-voyager-plugin@latest`), then deploys the docs and the remote plugin catalog. Wait for the whole run before the tag: a new-version extension that fetches the catalog before the deploy caches the old one as authoritative for that version, withholding its plugin updates and site fixes until the next refresh.

   A failed `publish-cli` blocks the deploy, by design. `ENEEDAUTH` or `E403`/`E404` can mean the npm Trusted Publisher no longer matches `voyager-crew/voyager` and `deploy-docs.yml`; read the job's npm log before the user changes that setting. Manual recovery is the user's: `cd packages/create-voyager-plugin && npm publish --access public`.

   Then `npm view create-voyager-plugin version` prints `{VERSION}` and `curl -s https://voyager.nagi.fun/en/changelog | grep -c 'v{VERSION}'` is non-zero (a silent patch checks npm only). Zero means the deploy missed the bump or the note; fix it before the tag.

2. **`git push origin "v{VERSION}"`** starts the store release.

The auto-increment `workflow_dispatch` path cannot author the note; keep it for an already-prepared version or an explicit recovery decision.

## 6. Monitor CI

The release jobs wait in the `release` environment. Approving it is part of the authorized tag push, so approve it yourself, again whenever the run returns to `waiting`:

```bash
ENV_ID=$(gh api repos/voyager-crew/voyager/actions/runs/{RUN_ID}/pending_deployments --jq '.[0].environment.id')
gh api -X POST repos/voyager-crew/voyager/actions/runs/{RUN_ID}/pending_deployments \
  -F "environment_ids[]=$ENV_ID" -f state=approved -f comment="Release v{VERSION}"
```

Before a release that changes `release*.yml` or the build scripts, dispatch `release.yml` from `main` with `dry_run`: it builds, signs and notarizes everything and stops before any tag, release or submission.

Monitor with `gh run list --workflow release.yml --limit 3` and `gh run view {RUN_ID} --log-failed`. A Safari failure goes to [safari-dmg.md](safari-dmg.md) and stops the GitHub Release; an isolated store failure goes to [store-recovery.md](store-recovery.md).

## 7. Curate the GitHub release body

Follow [release-body.md](release-body.md), using the same range as the note.

## 8. Verify the published result

`gh release view "v{VERSION}" --json assets --jq '.assets[].name'` lists `voyager-chrome-v{VERSION}.zip`, `voyager-firefox-v{VERSION}.xpi`, `voyager-v{VERSION}.dmg` and `appcast.xml`. Also confirm the Safari job's notarization and privacy verification, `sparkle:edSignature` in `appcast.xml`, Chrome and Edge upload success, and AMO signing. Report the release URL, the evidence and any store review or recovery still pending; an isolated submission failure is recovered, not answered with a new version.
