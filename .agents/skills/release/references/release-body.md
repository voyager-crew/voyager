# GitHub Release Body

The body of `releases/tag/v{VERSION}` is derived from the in-product note but written for developers: English and Chinese only, as tables with attribution. The tag workflow writes a default body from `generate-notes` and appends the `## 📥 Installation` and Safari blocks; after it finishes, replace the top with the curated tables. `gh release view v2.3.8` is a current example of the mixed-contributor layout.

## Layout

Top to bottom: the `en` quote line from the note, `## ✨ What's New` and `## 🐛 Bug Fixes` tables, `---`, `## 中文版`, the `zh` quote line, `## ✨ 新功能` and `## 🐛 修复` tables, `---`, `## New Contributors` (omitted when there are none), the `**Full Changelog**: https://github.com/voyager-crew/voyager/compare/v{PREV}...v{VERSION}` link, then the workflow's tail.

Why this shape: mixed-cell EN+ZH made every reader parse twice the text, and a Chinese section folded in `<details>` (1.4.0–1.4.5) went unread. Both languages stay visible, English first.

- **External PRs landed**: keep a `By` / `提交者` column. PR rows read `PR #NNN by @author`; owner rows read `—`.
- **Owner-only release**: drop that column, put `(closes #NNN)` / `（关联 #NNN）` in the description where needed, and end each language's tables with `_All changes by @Nagi-ovo unless noted._` / `_除特别注明外，均由 @Nagi-ovo 提交。_`.

Each row appears in both languages in the same order, with the same attribution: a bold title and one sentence of about 15 words.

## Procedure

1. Collect the range and the contributors:

   ```bash
   PREV_TAG=$(git describe --tags --abbrev=0 --match 'v*' v{VERSION}^)
   git log ${PREV_TAG}..v{VERSION} --oneline
   gh api repos/voyager-crew/voyager/releases/generate-notes \
     -f tag_name=v{VERSION} -f previous_tag_name=${PREV_TAG} --jq '.body'
   ```

   Drive the tables from `git log`. The `generate-notes` "What's Changed" list drops the owner's PRs (v1.4.0 lost #613, #614 and #616 that way); take only its English-only New Contributors section, verbatim. Confirm PR authors with `gh pr view <NNN>`.

2. Filter as [changelog.md](changelog.md) does: rows only for what a user can see or feel.

3. `--notes-file` replaces the whole body, so keep the workflow's tail:

   ```bash
   CURRENT=$(gh release view "v{VERSION}" --json body --jq '.body')
   TAIL=$(printf '%s\n' "$CURRENT" | awk '/^## 📥 Installation/{flag=1} flag')
   printf '%s\n\n%s\n' "$(cat release_body.md)" "$TAIL" > final_body.md
   ```

   If the tail is missing, inspect the workflow output and prepare the complete intended body; installation guidance is never dropped silently.

4. Inspect `final_body.md`, then apply the authorized update with `gh release edit "v{VERSION}" --notes-file final_body.md`. Read it back: the Installation block shows the Chrome Web Store, Edge Add-ons and Firefox buttons, and the Safari text matches the current product.
