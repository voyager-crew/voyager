# Diagram renderer comparison · [#1133](https://github.com/voyager-crew/voyager/issues/1133)

**Recommendation, 2026-12-13.** Keep Mermaid for this release. Test Pele next as an engine inside the existing renderer document. The prototype is faster on both model samples and saves space on Chrome. Adopting it also changes diagram layout, default colors and image handling. Those changes need a visual review and a decision on math support before shipping.

## Evidence

Chrome for Testing 156.0.8078.4 on macOS arm64 ran all three engines in separate extension pages. The model samples come from the same fixture as the parser test. Times are medians of 21 warm light renders per sample, including SVG sanitization. First import, extension messaging, mounting and export are outside the timer. A real Voyager request creates a fresh document, so these timings cannot predict time to first display.

| Engine                            | Sequence | Subgraphs | Rendered in both themes | PNG from dark mode |
| --------------------------------- | -------: | --------: | ----------------------: | -----------------: |
| Mermaid 11.17.2                   |   7.2 ms |   12.7 ms |                   12/12 |              12/12 |
| Mermaid 9.2.2 with the export fix |   3.4 ms |    6.5 ms |                    8/12 |               8/12 |
| Pele 1.13.0, lazy                 |   0.4 ms |    0.5 ms |                   12/12 |              12/12 |

Firefox shipped Mermaid 9.2.2 when these figures were taken. It now bundles the same Mermaid 11 as Chrome, so the runner no longer includes version 9.

Both real examples kept the Chinese labels and arrows. The other ten samples are controls. Mermaid 9 rejected the timeline, image node, styled class diagram and mind map. On the unmodified base, the second model sample also lost its light export in Mermaid 9. A comment before the final theme directive separates it from the closing `end`. The diagram source the user sees stays unchanged.

The full extension ZIP sizes below come from `bundle:check` on `7df35a898` and a second build with only the renderer implementation replaced by [pele.ts](pele.ts). The prototype has no math resolver. The figures include the split chunks.

| Build   | Base, bytes | Pele, bytes |        Reduction |
| ------- | ----------: | ----------: | ---------------: |
| Chrome  |   5,360,999 |   4,710,212 | 650,787 (12.14%) |
| Firefox |   4,758,228 |   4,710,537 |   47,691 (1.00%) |

Chrome 156.0.8078.4 and Firefox 156.0.1 loaded both the fixed extension and the prototype on an offline Gemini fixture. Each rendered both model examples in dark mode. PNG tests use Voyager's light SVG and rasterizer. The PDFs print those images through Chromium. This does not cover a live chat, a complete conversation export or Firefox's print dialog.

## Migration considerations

- `pele/lazy` loads diagram modules on demand. Retain the [isolated document](../../src/pages/mermaidRenderer/index.html), one-use authorization and SVG sanitizer for [#1054](https://github.com/voyager-crew/voyager/issues/1054). The document controls network, font and DOM access independently of the rendering engine.
- The prototype disables links and images, sets per-request IDs, sanitizes once and adds a dark palette to a copy. The original light SVG can feed the existing PNG and PDF paths. Check foreground contrast and label spacing on more real conversations and review Edge and Safari before a switch.
- The candidate passed 24 of 30 current renderer assertions. Four expect a placeholder GIF decode that Pele skips. The image label survived. Two check Mermaid's default colors and SVG structure. Keep the current tests for the shipping renderer and compare visible labels, styles and resource loads independently for a migration.
- All three engines printed raw TeX in this flowchart. Typesetting would require a measured math resolver, a review of sanitized output and export fonts, and another size check. Pele's npm metadata identifies the Obsidian project from 1.0.1 on 2026-10-06 through the tested 1.13.0 on 2026-10-31. The package name predates that project.

## Reproduce

From the repository root with normal development dependencies installed, put the optional packages in a scratch directory. This leaves the extension dependency graph unchanged.

```sh
scratch=$(mktemp -d)
printf '%s\n' '{"private":true}' > "$scratch/package.json"
bun add --cwd "$scratch" --ignore-scripts --exact pele@1.13.0 playwright-core@1.64.1
node "$scratch/node_modules/playwright-core/cli.js" install chromium
node bench/mermaid/run.mjs "$scratch" "$scratch/results"
```

Set `CHROME` to a local Chrome for Testing executable to skip the browser download. Open `results.json` in the output directory and compare the light, dark, exported PNG and PDF files for each sample. A missing PNG with a PDF may indicate the SVG fallback. Use a fresh results directory for each run.

For a size comparison, prepare two disposable copies of the same revision under the scratch directory with the same locked Voyager dependencies. In the second copy only, substitute the contents of `bench/mermaid/pele.ts` for `src/pages/mermaidRenderer/render.ts`. In each copy run `bun run build:chrome`, `bun run bundle:check chrome`, `bun run build:firefox` and `bun run bundle:check firefox`. Compare the ZIP and unpacked totals. The package in the parent directory supplies `pele/lazy` to the prototype.
