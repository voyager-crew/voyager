> _"Newton's third law. You got to leave something behind." — 《Interstellar》 (2014)_

### Highlights

- ⚡ **Lighter and faster**: Voyager loads about a third less code when an AI page opens, its styles are about 30% smaller, and with many folders each keystroke in the sidebar search stalls the page half as long.
- 🖍️ **Confirm before deleting a highlight with a note**: deleting one swaps the button row for "The note will be deleted too" with Keep and Delete; a highlight without a note still deletes in one click.

### New

- **Save a highlight note from the keyboard**: press :kbd:Mod+Enter: while writing a note to save it.
- **Better keyboard control**: switches, sliders and dialogs in the settings popup and the Voyager panel (:kbd:Alt+V:) work from the keyboard alone, and Tab no longer leaves the export dialog.
- **Diagnostics in the site check**: the site check report gains a "Diagnostics" section recording what each feature actually saw on the page, so we can chase problems we cannot reproduce; it holds only counts and yes/no values, never chat content.

### Fixes

- **:gemini: Gemini diagrams**: after Gemini changed how it writes code blocks, Mermaid flowcharts and WaveDrom timing diagrams all showed a syntax error; they draw again.
- **Highlights**: clicking Highlight right after selecting text no longer does nothing, highlights later in a reply now show, and Cancel discards an edited note.
- **Timeline search**: pressing Enter right after typing jumps to the matching turn instead of an earlier result.
- **Folder drag and drop**: the folder list's dashed outline no longer stays on after you drop a chat on a folder.
- **No white flash in dark mode**: the settings popup no longer flashes white before turning dark.
- **Security update**: DOMPurify, which cleans web content before Voyager shows it, is updated to 3.5.1 to close its known bypasses.
