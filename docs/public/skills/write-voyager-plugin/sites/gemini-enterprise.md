# Voyager plugins on Gemini Enterprise

Part of the write-voyager-plugin skill: the workflow, rules and examples are in [SKILL.md](../SKILL.md), primitives and their params in [primitives.md](../primitives.md). Scaffold with `--site gemini-enterprise`.

"matches" must use these URL patterns (all of them, or a subset):
- https://vertexaisearch.cloud.google.com/*

Semantic anchors Gemini Enterprise declares (use them as { "kind": "semantic", "key": … }):
- userTurn: a user message container
- assistantTurn: an assistant message container

Gemini Enterprise does not declare thinkingBlock, codeBlock, composer, sidebar, sidePanel, headerActions, scrollContainer, composerRoot, sendButton: a plugin that relies on one of these is refused. Use a CSS selector instead.

Primitives (native ops) and an optional "theme" accent are allowed on Gemini Enterprise.
