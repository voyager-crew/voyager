# Primitives (`verbs/`) and the `native` op

A primitive is packaged behaviour a manifest can call with `{ "op": "native", "handler": "<name>", "params": {…} }`. The manifest picks a primitive and configures it; it never supplies logic: no conditions, no ordering, no code. `params` is configuration, checked by the primitive's own hand-written guard before the primitive sees it ([C1, D17](../remote/DECISIONS.md)). That keeps a remote manifest data rather than remotely hosted code, and it is why `native` is safe on the same channel as CSS.

- **One folder per primitive**, `verbs/<name>/` with `contract.ts` (data only), `index.ts` and `paramsBaseline.json`; adding the folder is the whole registration. `primitiveFolders.test.ts` enforces the shape, and `publishedPrimitives.json` lists every primitive with a baseline, so add the name when you add the folder.
- **A primitive is a published API** ([D9](../remote/DECISIONS.md)): params are only added, always optional; anything breaking ships under a new name. New work declares `sinceEngine: 'next'`, which `bun run bump` stamps with the release version.
- **The contract's `description` is the documentation.** `bun run skills:build` publishes it to the public skill's `primitives.md` and the plugin schema; do not keep a hand-written list here.
- **Diagram kinds** share `codeBlockDiagram.ts`; follow the PATTERN note at its top, and give each site one `diagram-rendering` plugin listing its diagram ops.

Adding or changing a primitive: the [create-voyager-plugin skill](../../../../.agents/skills/create-voyager-plugin/SKILL.md).
