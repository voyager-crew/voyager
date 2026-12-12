# Gemini · Chat Font Size

Sets the text size of Gemini's chat messages, user turns and replies alike.
Code blocks follow at 0.875 of the chosen size. This is Voyager's built-in
Gemini chat font size setting, packaged as an official plugin.

## How it works

The slider sets the text size relative to the page's root font size. Both
Gemini layouts apply that value to each message and its nested text, so an
extra wrapper cannot multiply the chosen scale. At 125% on a page with a
16 px root, body text measures 20 px and code measures 17.5 px. Headings
keep their own sizes.

The plugin host updates the stylesheet when the slider moves and removes it
when the plugin is off.

## Delivery and control

- Ships inside the extension and updates only with a Voyager release. It is
  never published to or replaced by the online plugin catalog. Gemini, including Enterprise,
  can receive page-locator fixes through the shared Online updates setting.
- Controlled by the existing chat font size switch and slider in Voyager's
  Gemini settings (`gvChatFontSizeEnabled`, off by default; `gvChatFontSize`,
  80–150 %, default 100). Its `fontSize` setting is read from that slider; the
  value saved for it in the plugin list is ignored.
- A stored size outside 80–150 renders clamped. Unlike the native module, the
  plugin never writes the clamped value back.
- Needs no extra site access: Voyager's content script already runs on Gemini.
- Covers `gemini.google.com` only, like the native module.

## Status

This plugin is the feature's only runtime: `src/features/plugins/sites/featureOwners.ts`
assigns the feature to it, and the plugin host admits it where the retired
native module used to start.
