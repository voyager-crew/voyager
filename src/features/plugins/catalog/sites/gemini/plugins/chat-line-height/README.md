# Gemini · Chat Spacing

Sets the line height and the paragraph spacing of Gemini's chat messages. Both
follow one switch, as they always have in Voyager's Gemini settings. This is
Voyager's built-in Gemini chat spacing setting, packaged as an official plugin.

## How it works

The plugin applies the line height to messages, nested text, table cells
and code in both Gemini layouts. The `body` prefix gives these rules priority
over the default line heights in the font size plugin, in either load order.
The paragraph spacing setting controls the margins between reply blocks.

The host updates the stylesheet when the sliders move and removes it when
the plugin is off.

## Delivery and control

- Ships inside the extension and updates only with a Voyager release. It is
  never published to or replaced by the online plugin catalog. Gemini, including Enterprise,
  can receive page-locator fixes through the shared Online updates setting.
- Controlled by the existing chat spacing switch and sliders in Voyager's
  Gemini settings (`gvChatLineHeightEnabled`, off by default;
  `gvChatLineHeight`, 120–220 %, default 160; `gvChatParagraphSpacing`,
  0–24 px, default 12). Its settings are read from those sliders; the values
  saved for it in the plugin list are ignored.
- A stored value outside its range renders clamped. Unlike the native modules,
  the plugin never writes the clamped value back.
- Needs no extra site access: Voyager's content script already runs on Gemini.
- Covers `gemini.google.com` only, like the native modules.

## Status

This plugin is the feature's only runtime: `src/features/plugins/sites/featureOwners.ts`
assigns the feature to it, and the plugin host admits it where the retired
native module used to start.
