# Plugin ecosystem (`src/features/plugins`)

Plugins inject styles and DOM changes into AI chat sites. Two constraints shape the design:

1. **Chrome MV3 forbids remotely hosted code.** Data (JSON/CSS) may be downloaded and interpreted by engine code that ships in the package; JS may not. `chrome.userScripts` is the only escape hatch: a per-user toggle, Chrome/Edge only.
2. **The core is GPL-3.0 with many copyright holders.** It cannot be relicensed, so proprietary plugins must be independent works; data read by a GPL engine is not a derivative of it.

Hence declarative first: catalog plugins are data only, and new behaviour ships as a packaged primitive that a manifest can name and configure but never program ([C1](remote/DECISIONS.md)).

## Where code goes

- **Official CSS/JSON plugin:** `catalog/sites/<site>/plugins/<id>/`, with the site adapter as data in `catalog/sites/<site>/site.json`. Start with `bun run plugin:new`; the [create-voyager-plugin skill](../../../.agents/skills/create-voyager-plugin/SKILL.md) covers authoring. Discovery is `import.meta.glob`, so there is no mapping table to edit.
- **First-party feature that needs JS:** a fixed-id builtin in `builtin/`. Gemini and AI Studio features are all packaged official plugins; their binding rules are in [builtin/README.md](builtin/README.md).
- **Reusable behaviour a manifest can call:** a primitive in `verbs/<name>/` ([verbs/README.md](verbs/README.md)).
- **Updates between releases:** only data travels, through the per-host [remote catalog](remote/README.md). Executable code never does.
- **User plugins:** [local/README.md](local/README.md) for declarative imports, [scripted/README.md](scripted/README.md) for the Chrome/Edge-only script tier.
- **Safari:** keep plugins on manifest-declared sites; dynamic cross-site registration is limited there.

The contract is `types.ts`; each module under `runtime/`, `manifest/`, `sources/` and `sites/` states its own role in its header. Distribution decisions, numbered D1–D21 and C1–C7 and cited from code, are in [remote/DECISIONS.md](remote/DECISIONS.md). For features with interruptible phases, see the [state machine plan](../../../.github/docs/STATE_MACHINE_PLAN.md).

## Not done yet

- **A remote-only new site.** Host permissions and content-script registration ship in the package, so adding a site is still an extension release.
- **String and color settings.** The schema accepts them (`manifest/validate.ts`), but the popup renders only boolean, number and select controls.
- **Scripted tier on Firefox.** Its `userScripts` API differs, and AMO allows it only for user script managers.
