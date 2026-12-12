# Gemini · Hide native "Ask Gemini" selection popup

Hides the floating menu Gemini shows when you select text on
`gemini.google.com` (the custom element `highlight-to-ask-menu`, including
「问问 Gemini」). Voyager's own highlight and quote toolbar stays, and text
selection and copy are unchanged.

## How it works

CSS only. The menu is `highlight-to-ask-menu`, which does not depend on the
button label. Angular CDK draws the floating border and shadow on the overlay
pane and its connected-position bounding box, so those wrappers are hidden
only when this menu is their sole direct child (`:has()` with `> … :only-child`).
A sibling control in the same pane stays visible. Other CDK overlays stay visible.
The engine adds `style.css` only while the plugin runs and removes it on
unmount, so the switch restores the menu without a reload. There are no DOM
ops, so the plugin adds no class, observer, or health tracking.

## Delivery and control

- Ships inside the extension and updates only with a Voyager release. It is
  never published to or replaced by the online plugin catalog.
- Controlled by the "Hide native Ask Gemini selection popup" switch in
  Voyager's Gemini layout settings (`gvHideAskGeminiBubble`, off by default).
- Needs no extra site access: Voyager's content script already runs on Gemini.
- Covers `gemini.google.com` only.
