---
name: voyager-contribute
description: Prepare Voyager commits, pull requests, and contribution evidence, or claim an issue and check review readiness.
---

# Voyager Contribution

Run only the stages the request includes: a readiness review delivers findings; an authorized commit or publication continues through handoff. Issue investigation goes to `issue-review`, Safari loading to `update-safari-extension`, releases to `release`.

## 1. Preflight

1. Read the linked issue and its comments. A new feature needs the maintainer's explicit approval of the approach, in the issue or as a direct instruction in this task; assignment or `/claim` only picks an owner. Outside contributors' non-`fix:` PRs need that alignment before opening: `.github/workflows/pr-gate.yml` closes them.
2. Work on one focused topic branch targeting `main`.
3. Read [repo-traps.md](references/repo-traps.md) before writing code.
4. Before any GitHub write, confirm `gh auth status` shows the account you mean to contribute as.

Preflight is complete when the issue or rationale, approval state, scope, branch and ownership of every changed file are known.

## 2. Verify

1. Run the AGENTS.md verification for the changed surface. CI proves neither that the extension loaded nor that live behavior works.
2. For runtime, UI, manifest, permission, packaging, native or plugin changes, collect the evidence in [browser-testing.md](references/browser-testing.md).
3. Record every omitted command or browser check with its reason; coverage another person must finish names the browser and owner and stays pending.

Verification is complete when every applicable check has a truthful result, the tree matches the tested snapshot, and remaining work is assigned.

## 3. Commit and publish

1. Stage only intended paths. The `commit-msg` hook checks the header against `commitlint.config.cjs`; keep the harness's attribution footer.
2. Inspect with `git show --stat --format=fuller HEAD` and `git status --short`. `HEAD` is the tested commit only while the verified paths match it.
3. When publishing is authorized, push only the topic branch and open or update a draft PR on `main`. Force-push only with explicit approval. A maintainer working outside a contribution follows the AGENTS.md push rules instead.
4. The PR states the tested commit and every pending check; write it with `pr-description`. Verify author, base, commits, files and CI with `gh` before handoff.

Publishing is complete when the draft PR reports its evidence and gaps truthfully and the user has its URL plus the pending review or CI work.
