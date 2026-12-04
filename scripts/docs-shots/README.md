# Docs screenshot rig

Takes guide screenshots of Voyager's own UI on a local Gemini replica in a throwaway Chrome for
Testing, with no account and no real AI. Usage is in the headers of `run.ts`, `do.ts` and
`createMode.ts` (build `dist_chrome_dev` first, e.g. `bun run dev:chrome`); scenes stage the page
through `window.__replica` in `replica/replica.js`.

The replica mirrors only what Voyager reads from
`src/features/plugins/catalog/sites/gemini/site.json` and `selector-data/`; when a scene finds
nothing, compare the two. Keep its look neutral: it stands behind Voyager's controls and must not
imitate Gemini. Behavior is still proven on the real site (`verify-in-browser`).
