---
name: voyager-contribute
description: Prepare a Voyager contribution, claim an issue, coordinate independent review or verify a candidate for publication.
---

# Voyager contributions

Follow the requested stages. For incoming PR admission use [contribution-triage](../contribution-triage/SKILL.md). For releases use [release](../release/SKILL.md).

## Scope

- Read the reported issue and comments. Search for existing work before claiming. Follow the [assignment rules](../../../.github/contributing/en/claiming-an-issue.md) for a claim. For a feature, establish maintainer approval of the approach separately from assignment.
- Check the [intake policy](../../../.github/CONTRIBUTING.md) and [repository traps](references/repo-traps.md) before implementation. Identify the intended base, branch, affected sites, entry points and data at risk. Keep unrelated edits out of the change.

## Evidence

1. Reproduce the problem. Apply the [test criteria](../../../.github/contributing/en/testing-strategy.md) to decide which proof belongs in the suite. Run the checks in [AGENTS.md](../../../AGENTS.md) and the [required workflow](../../../.github/contributing/en/required-workflow.md). For bundle changes follow the [size budget](../../../scripts/bundle-size.md).
2. For runtime, UI, permission, packaging, native or plugin changes, use the [browser matrix](references/browser-testing.md). Record the highest level actually reached per browser and the tested revision. Collect shareable visual evidence with [verify-in-browser](../verify-in-browser/SKILL.md) or [record-feature-clip](../record-feature-clip/SKILL.md).
3. For independent reviews, multiple models or conflicting reports, follow the [review procedure](references/review.md). A review-only request ends with findings. For authorized fixes, verify the resulting candidate again.

## Publication

Stage only intended paths when committing. Inspect the commit and worktree after hooks. Reuse results only for matching inputs. Name every remaining check, reason and owner.

Confirm the intended account and remote before any GitHub write. When publication is authorized, push the topic branch and open or update a draft against the requested base (default `main`). Use [pr-description](../pr-description/SKILL.md) for the body. Keep force pushes, readiness changes and merging within explicit authorization. Read back the author, base, head, files, body and checks before handing off the PR URL.
