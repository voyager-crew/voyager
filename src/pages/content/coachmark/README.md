# Coachmarks

Reuse the primitives here; keep each guide beside its feature. Gemini guides register in
`createOnboardingCoachmarks` (`src/pages/content/onboardingCoachmarks.ts`). A plugin-site guide
starts from its plugin's lifecycle (e.g. `src/features/plugins/verbs/folders/folderGuide.ts`) and
passes `rtl`, since those sites have no `body.gv-rtl`, and a `signal` that aborts with the plugin
scope. A guide's eligibility check has no side effects, its mount cleans up after a partial
failure, and it ships with a debug trigger and tests.
