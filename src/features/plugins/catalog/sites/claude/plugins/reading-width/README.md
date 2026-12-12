---
id: voyager.claude-reading-width
name: Claude · Comfortable Reading Width
category: readability
version: 1.4.2
author: voyager-official
license: MIT
matches:
  - https://claude.ai/*
  - https://*.frame.claudeusercontent.com/*
engine: '>=1.2.0'
settings:
  width: 'number (600–1600, default 768) — max reading width in pixels'
---

# Claude · Comfortable Reading Width

Gives Claude one **centered, equal-width reading column**. By default Claude caps
each turn at a fixed width _and_ pins user messages to the right, so user input,
the thinking line, and the response don't line up. This plugin makes them share a
single centered column of the same width.

## How it works

Voyager sets `--transcript-width` on Claude's conversation scroller. Claude
uses it to size the virtual rows, messages and composer together. Older
layouts apply separate caps to the column and its padded parent. The plugin
adjusts both inside the transcript.

User messages align with the left edge of assistant replies. The width slider
ranges from 600 to 1600 px and defaults to 768 px. In a Claude document
artifact, the direct `.wrap` column includes its padding in the chosen width.
