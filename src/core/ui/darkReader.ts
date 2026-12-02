/**
 * Class that makes Dark Reader leave a `<style>` Voyager injects alone (#1132).
 *
 * Dark Reader rewrites each page sheet it manages, turning `var(--x)` into
 * `var(--darkreader-…--x)`, and declares the rewritten names only for variables
 * it finds declared in a sheet it manages. Voyager's tokens live in
 * contentStyle.css, a content-script sheet Dark Reader cannot read, so in a
 * rewritten sheet those references resolve to nothing and the colours go
 * transparent. Its `shouldManageStyle` skips `.stylus` sheets, which leaves ours
 * painted as with Dark Reader off, like contentStyle.css itself. `.darkreader`
 * would also be skipped, but Dark Reader removes those nodes when it turns off.
 */
export const DARK_READER_SKIP_CLASS = 'stylus';
