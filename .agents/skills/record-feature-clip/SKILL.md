---
name: record-feature-clip
description: Record a short Voyager interaction for a PR or demo, prepare an MP4 or animated preview, and check the clip for privacy and playback.
---

# Record one interaction

Choose one visible result. Start just before the action and hold on the outcome. Use the real extension with fictional data. A still image is enough when motion adds no evidence.

## Choose the source

- **Voyager UI or reproducible behavior on a fixture.** Use the isolated recorder below. It loads the Chrome dev build in a temporary profile on the local [replica](../../../scripts/docs-shots/replica/index.html). Report this as a fixture run.
- **Host DOM, permissions, browser differences or release behavior.** Follow [verify-in-browser](../verify-in-browser/SKILL.md) with the affected browser and artifact. Capture only the relevant region. If private information cannot stay out of every frame, skip the recording and report the gap. A fixture cannot establish live behavior.

## Record on the replica

Use Bun, OpenSSL, Chrome for Testing, FFmpeg with libx264 and ffprobe. Set `CHROME_BIN` to the browser executable if the rig cannot find it. Run from the repo root. Use a fresh output name each time.

```sh
__DEV__=true bun x vite build --config vite.config.chrome.ts --mode development
bun run clip output/search.mp4
```

This example searches for Mermaid in the real Voyager panel. For another interaction, write a local scene in `output/scene.ts` and run `bun run clip output/feature.mp4 output/scene.ts`. See the [working example](../../../scripts/docs-shots/recordClip.ts) and [rig methods](../../../scripts/docs-shots/rig.ts). Export an optional async `prepare(rig)` for setup and a default async function for the recorded steps. Use trusted input and assert the observable result before returning. The scene runs locally with your permissions. Use only code you trust.

Move idle setup outside the capture. Preserve timing inside a reproduction. Label any edited timing in a demo. The recorder holds the final frame and rejects clips over 12 seconds or 1,500,000 bytes. Shorten a long scene or split independent actions.

## Check and hand off

1. Play the entire clip. Check the initial state, legibility, visible action, final result and loop boundary. Inspect every frame for personal data, drafts, notifications, URLs and credentials. Recapture any unsafe take.
2. Prefer a silent 30 fps H.264 MP4. Use the [conversion commands](references/formats.md) only for trimming or an animated WebP or GIF. Verify the final file after conversion.
3. Report the local path, dimensions, duration, bytes, browser version, tested revision, fixture or live site and observed result. Keep PR media in ignored `output/`. Share externally only when authorized, then verify the reviewer-accessible attachment. Keep missing proof explicit in the [PR body](../pr-description/SKILL.md).
