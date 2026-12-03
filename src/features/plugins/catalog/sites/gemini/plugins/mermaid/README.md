# Gemini · Mermaid diagrams

Shows Mermaid code blocks in Gemini's replies as Mermaid diagrams. This is
Voyager's built-in Gemini Mermaid rendering, packaged as an official plugin: the
manifest contains no code of its own and invokes the first-party `mermaid`
primitive through a `native` op.

A block labelled `mermaid`, or an unlabelled one whose content reads as a complete Mermaid diagram, is drawn with Gemini's renderer and follows the page's light or dark theme. `$$…$$` math in a label is drawn as a formula (KaTeX MathML, rendered by the browser). Clicking the diagram opens it full screen. A syntax error shows an error card; the code stays one click away.

## What it adds on Gemini

The primitive is called with Gemini's code block shape (language label
`.code-block-decoration > span`, source `code[data-test-id="code-content"]`)
and three options:

- `copyButton`: the diagram's toolbar gets a **Copy** button, because the
  diagram view hides Gemini's code block together with its own copy button.
  It copies the block's source text.
- `exportImage`: PNG and PDF exports carry the drawn diagram; Markdown keeps
  the fenced source. In a dark theme the primitive also draws a light copy, so exports always carry the light diagram, as the native module's did. A block still drawing, shown as code, or whose
  plugin is off exports its source.
- `palette`: `gemini`, Gemini's blue palette, in both themes. The export copy
  uses the same palette's light variant.

The **Diagram colors** setting (`gvMermaidPalette`, a sync key) picks the
palette: `site` (default) follows the `palette` param, or `gemini`, `classic`
(Mermaid's default look) or `neutral` (grey) overrides it. A change redraws
open diagrams in place.

Gemini's code block is never moved or edited: the diagram sits in a panel just
before it, inside a shadow root, and the block is hidden with
`data-gv-diagram-hidden` only while the diagram view is chosen. Turning the
plugin off removes every panel and shows the code again.

## Delivery and control

- Ships inside the extension and updates only with a Voyager release. It is
  never published to or replaced by the online plugin catalog. Gemini, including Enterprise,
  can receive page-locator fixes through the shared Online updates setting.
- Controlled by the Mermaid switch in Voyager's Gemini settings (`gvMermaidEnabled`, on unless set
  to `false`). Its one setting, the diagram palette, is stored in `gvMermaidPalette`.
- Needs no extra site access: Voyager's content script already runs on Gemini.
- Covers `gemini.google.com` only, like the native module. Gemini Enterprise
  (`business.gemini.google`) is outside its `matches`.

## Status

This plugin is the feature's only runtime: `src/features/plugins/sites/featureOwners.ts`
assigns the feature to it, and the plugin host admits it where the retired
native module used to start.

Requires plugin engine `>=next` (the `palette` param; `copyButton` and `exportImage` need 1.9.0)
and the Gemini site adapter's `codeBlock` anchor.
