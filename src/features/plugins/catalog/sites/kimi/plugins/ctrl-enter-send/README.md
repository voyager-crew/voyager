# Kimi · Ctrl/⌘+Enter to send

Makes **Enter insert a newline** and **Ctrl+Enter** (or **⌘+Enter** on macOS)
send from the Kimi composer. **Shift+Enter** keeps the site's normal behavior.
Enable this plugin from Voyager's popup; there are no additional settings.
Disabling it restores the site's normal keyboard handling immediately.

The plugin invokes Voyager's `sendShortcut` primitive with no params. Its
contract requires the adapter's `composer`, `composerRoot` and `sendButton`
semantic keys. Kimi chat uses a rich text editor and a div for Send.
Kimi Design uses a textarea and a button with a send icon. Both use the
`disabled` class while the composer is empty. The shortcut only activates
an enabled send control in the same editor.

This requires an extension update that ships `sendShortcut`. The manifest uses
a concrete engine floor.
