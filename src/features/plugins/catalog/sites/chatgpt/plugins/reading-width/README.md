---
id: voyager.chatgpt-reading-width
name: ChatGPT · Comfortable Reading Width
category: readability
version: 1.2.5
author: voyager-official
license: MIT
matches:
  - https://chatgpt.com/*
  - https://chat.openai.com/*
engine: '>=1.2.0'
settings:
  width: 'number (600–1600, default 768) — max reading width in pixels'
---

# ChatGPT · Comfortable Reading Width

Gives ChatGPT one **centered, adjustable reading column**. By default ChatGPT
caps every conversation turn — and the composer — at a fixed width, so the
thread feels narrow on large displays. This plugin widens that single centered
column.

## How it works

Voyager sets `--thread-content-max-width` on ChatGPT's column wrappers.
ChatGPT adds its own gutters and centers the composer and messages, so the
slider value measures the reading area. The signed-out layout uses separate
width limits on two nested composer slots. Voyager updates both.

The width slider ranges from 600 to 1600 px and defaults to 768 px. The
optional centering setting aligns user messages in the middle of the column.
Assistant text keeps its original alignment.
