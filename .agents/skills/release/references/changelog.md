# In-Product Changelog

The note is the folder `src/pages/content/changelog/notes/{VERSION}/`, one file per locale. Readers see it after the update and on the site's changelog pages; the GitHub body is separate ([release-body.md](release-body.md)). The tests in `src/pages/content/changelog/__tests__/` require all ten locales, the opening quote, valid markers, and in every locale the same sections (`NOTE_SECTION_HEADERS` in `noteSections.ts`), entry counts, markers and images as `en`.

The site rebuilds from `main` whenever the notes or `package.json` change, so pushing the bumped `main` publishes the note before the tag: it must be final by then.

## What goes in

Include user-visible `feat` and `fix`, and `perf` a user would notice. Skip `chore`, `style`, `refactor`, `ci`, `build`, `test`, `docs` (unless it is a new guide a user would care about), sponsor and README updates, version bumps, and commits that cancel out within the window. If a user could not see or feel it, skip it.

## Style

- `### Highlights` holds the one to three changes worth reading first, each led by an emoji (`- 🎛️ **{Title}**: …`). Leave out a section with nothing in it.
- Each entry is a **bold, product-like title** ("Sidebar auto-hide", not "Implement sidebar auto-hide functionality"), a colon, and a one-line description. Needing two lines usually means two entries. No commit-speak ("implement X", "refactor Y").
- An optional feature carries `_(off by default)_` / `_（默认关闭）_` after its title, in every locale.
- Link docs sparingly, `[→ Docs](/guide/{slug})`, never to a stub.
- Markers: `:gemini: Gemini` (ids are the keys of `PLATFORM_LOGOS` in `src/core/icons/platformLogos.ts`; keep the space and the name), `:kbd:Alt+V:` instead of a hand-typed shortcut, `:switch:<plugin id>:` and `:choice:<plugin id>:<key>:` for targets listed in `src/pages/content/changelog/switchTargets.ts`. At most one switch per entry, after the sentence that introduces the setting; a `:choice:` that turns something on pairs with its plugin's `:switch:`.
- One screenshot at most, for the headline feature. Put it in `docs/public/assets/promotion/` and append `![{alt}](https://github.com/voyager-crew/voyager/raw/main/docs/public/assets/promotion/{file}.png)` to that entry in every locale, with localized alt text. The extension shows only bundled images: add a copy under `public/` (registered in the Xcode project, as AGENTS.md says) and a case in `getPromotionRuntimePath` (`src/pages/content/changelog/index.ts`), or the current-note test fails.

## Opening quote

Every note opens with one quote. It is chosen, not filled in: a line that merely occupies the slot is worse than taking longer.

1. **Ask the maintainer first** whether they have a line in mind; their pick usually fits best.
2. Otherwise run `bun run changelog:quotes` (every shipped quote) and collect 3–5 candidates, mainly from films and anime, from works not yet used.
3. Verify each, and give the maintainer the candidates with one line on how each fits. The note does not ship without their pick.

The bar: it fits this release's highlights without explanation (for security, privacy or permission releases, a line about responsibility, restraint, trust or care); a casual viewer likely recognizes the line or the work, an iconic line rather than a minor scene; it is really said in the work in these words, checked against the film, script or a reliable transcript, never a fan list or memory ("We need to go deeper" is not in _Inception_); it reads as a small wink, not a poster or an inside joke; and it translates naturally into all ten locales, using the work's official title and translation where one exists.

Format, as the first line of every locale:

```markdown
> _"{the quote}" — 《{Work Title}》 ({Year})_
```

```markdown
> _「{引语}」——《{作品名}》（{年份}）_
```

## Authoring order

Write and polish `zh` first: it is the maintainer's voice and reads best as the source. Render `en` from it (`en` is the fallback for any missing locale), then the other eight from `en`, with each language's own punctuation. Read the prior note in each locale first; each has an established voice. Keep titles short, especially in Chinese. Arabic is written as natural RTL text; the viewer handles direction.
