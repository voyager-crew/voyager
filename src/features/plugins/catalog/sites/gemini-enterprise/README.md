# Gemini Enterprise

Community-maintained by [@GenCurtis](https://github.com/GenCurtis), who verifies changes on an Enterprise account.

Grant access to `https://vertexaisearch.cloud.google.com/*` and enable Chat Font Size in the plugin manager. The plugin follows open shadow roots inside `ucs-standalone-app`. The separate `business.gemini.google` integration keeps its existing behavior.

To suspend support, build the extension with `VITE_GEMINI_ENTERPRISE=off`. This excludes the adapter and plugin from discovery and skips remote catalog entries for this host. Rebuild without the variable to restore support. Existing browser grants and plugin settings are retained.
