# Submitting a Pull Request

Use a plain Conventional Commit title. The title becomes the squash commit header, for example `fix(export): resume the same Gemini chat after a reload`.

Fill the [four-section template](../../pull_request_template.md) in your preferred language.

- **Problem** — Describe a reproducible user impact and the expected behavior.
- **Change** — Explain how the fix works. When several components change, give a short reading order from the contract to its consumers. Link each important decision to its test and group mechanical moves together.
- **Scope** — Link the issue or the approved proposal. Confirm assignment for [restricted issues](claiming-an-issue.md). Call out affected sites, data compatibility, permission or protocol changes and work left out. Use `Refs` for partial coverage.
- **Verification** — Identify the tested commit, how to reproduce the failure and what changed. List commands and actual results, including failures or omissions. For runtime changes, record browser versions, evidence level, page or fixture and observed outcome. Name each missing check, reason and owner. See the [browser matrix](../../../.agents/skills/voyager-contribute/references/browser-testing.md).

UI changes and new features require visual evidence before review. Link redacted before/after screenshots or a short clip for timing and interactions. Keep PR-only media out of Git. The [clip skill](../../../.agents/skills/record-feature-clip/SKILL.md) uses fictional data. A draft can carry pending checks.

Run `bun run pr:size origin/main HEAD` to preview the size label on committed changes. For a stack, substitute the actual base branch. CI measures the full diff from the merge base. It counts non-test changes in mixed PRs and test changes in test-only PRs, ignoring whitespace and blank lines. The [intake policy](../../CONTRIBUTING.md) still uses GitHub's raw file and line totals.

For AI assistance, use [pr-description](../../../.agents/skills/pr-description/SKILL.md) and follow the [contributor policy](ai-assisted-pr.md). Maintainers can use [contribution-triage](../../../.agents/skills/contribution-triage/SKILL.md) for a read-only intake assessment.

## Commit Message Format

Follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` - New features
- `fix:` - Bug fixes
- `docs:` - Documentation changes
- `chore:` - Maintenance tasks
- `refactor:` - Code refactoring
- `test:` - Adding or updating tests
- `perf:` - Performance improvements
- `style:` - Formatting only
- `build:` / `ci:` - Build system or CI changes
- `deps:` - Dependency updates
- `revert:` - Reverting a commit
- `ux:` - User experience tweaks

Headers stay within 100 characters with a lowercase scope ([`commitlint.config.cjs`](../../../commitlint.config.cjs)).

---
