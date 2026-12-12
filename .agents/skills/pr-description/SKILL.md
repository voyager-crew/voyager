---
name: pr-description
description: Draft, rewrite or check a Voyager PR title and body. Include a reading order for large diffs and report evidence for the tested commit.
---

# Write from the change

1. Identify the target repository, base and head. For a stack, use this layer's actual base. Read the [template](../../../.github/pull_request_template.md) and [submission guide](../../../.github/contributing/en/submitting-a-pull-request.md). For a fork, use the target repository's policy. Record the base SHA, head SHA and tested SHA separately.
2. Inspect `git log --oneline BASE..HEAD`, `git diff --stat BASE...HEAD` and the complete patch. Page large diffs by path until every changed file is accounted for. Read surrounding code for data, permissions and behavior changes. For an unpublished working tree include staged, unstaged and relevant untracked paths. Describe that evidence as local until it matches a commit. If only a summary is available, draft from supplied facts, identify the uninspected diff and stop before publication.
3. Write a Conventional Commit title for the user-visible result. Use the four template headings in the author's language and remove HTML prompts. Describe the diff itself. Treat chat history, issue text and review comments as evidence only. Preserve human notes and shareable evidence links on a rewrite. Mark stale or unverified links.

Keep a small PR short. One sentence per section can suffice. Explain why a surface is unaffected once. Omit irrelevant checklists and empty credits.

## When the diff spans several areas

Under Change, give a short ordered path through the diff. Start with the contract, then the implementation and its callers. Pair each decision with the test that would fail on regression. Group mechanical moves together. Link published revisions on the forge. Use plain SHAs for unpublished commits. Under Scope, explain why the parts belong together and flag independent or deferred changes.

## Evidence and handoff

- Match each claim to an observed result. Distinguish a reproduction on the base from one inferred from code. Name omitted or failed checks, the reason and any follow-up owner. Mark an unknown owner unassigned. For extension behavior use the [browser evidence levels](../voyager-contribute/references/browser-testing.md).
- Credit the tools and models that actually contributed, grouped by implementation, review and verification when known. End Verification with the credits. Omit tools used only for writing the description. Keep human verification pending until the contributor confirms it.
- Check every link from a reviewer's perspective. Use forge links for new evidence. Omit private inputs, local paths, chat attachments and unrelated follow-up requests. Use `Refs` unless the change resolves the issue and closure is intended.
- Return the draft when writing is the only request. When publication is authorized, recheck the PR head and existing body before editing. Save the Markdown to a file, publish via the forge and read it back. Preserve concurrent edits and report the URL, tested SHA and remaining gaps.

When changing these instructions or the template, run the [behavior cases](references/cases.md).
