# AGENTS.md — Voyager

Browser extension (Chrome, Firefox, Safari, Edge) that adds features to AI chat sites. Bun, TypeScript, Vitest.

- Preserve user data and stored formats; scope page-derived state to its platform and account.
- Never edit `dist_*` build output or commit secrets.
- Verify with `bun run test:changed`, `bun run typecheck` and `bun run lint:check`. Before a code PR, run `bun run verify:pr`.
- For contributions, follow [voyager-contribute](.agents/skills/voyager-contribute/SKILL.md). For incoming PRs, use [contribution-triage](.agents/skills/contribution-triage/SKILL.md).
