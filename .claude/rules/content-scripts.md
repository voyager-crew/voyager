# Content scripts

- Classes and CSS Voyager injects use the `gv-` prefix. Shared static CSS goes in a numbered part under `src/styles/contentStyle/`; the build joins parts in file-name order, so the number is cascade order. CSS computed at runtime stays in its module and is torn down with it.
- Theme through `html[data-gv-scheme='dark' | 'light']`, which `platformTheme` stamps from each site's theme descriptor; RTL overrides through `body.gv-rtl`.
- Host DOM changes without notice. The extension context can be invalidated by an update or reload; check with `isExtensionContextInvalidatedError()`.
- Content scripts may use `chrome.storage` / `browser.storage` directly.
- Safari supports cloud sync, watermark removal and image export; verify the current Safari path and its tests before adding an `isSafari()` skip.
