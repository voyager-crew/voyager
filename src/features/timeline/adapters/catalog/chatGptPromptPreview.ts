const AMBIENT_BROWSER_CONTEXT =
  /<in-app-browser-context\b(?=[^>]*\bsource\s*=\s*(?:"ambient-ui-state"|'ambient-ui-state'))[^>]*>[\s\S]*?<\/in-app-browser-context\s*>/gi;
const SELECTION_WRAPPER = /^#[ \t]+Selected text:[ \t]*\r?\n\s*##[ \t]+Selection[ \t]+\d+\b/i;
const RESPONSE_ANNOTATIONS = /^(?:#[ \t]+)?Response annotations:[ \t]*(?:\r?\n|$)/i;
const REQUEST_HEADING = /^##[ \t]+My request:[ \t]*/im;
const ANNOTATION_COMMENT = /^(?:[-*][ \t]+)?(?:\*\*)?(?:Comment|Note)(?:\*\*)?:[ \t]*(\S.*)$/im;
const ANNOTATION_HEADER =
  /^(?:#+[ \t]+Annotation[ \t]+\d+\b|(?:\*\*)?(?:Selected text|Quote)(?:\*\*)?:)/i;

function firstAnnotationText(section: string): string | null {
  const comment = ANNOTATION_COMMENT.exec(section);
  if (comment?.[1]) return comment[1].trim();
  for (const rawLine of section.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('>') || ANNOTATION_HEADER.test(line)) continue;
    const stripped = line.replace(/^(?:\d+[.)]|[-*])[ \t]+/, '').trim();
    if (stripped) return stripped;
  }
  return null;
}

/** Match ChatGPT's displayed prompt while keeping ordinary Markdown headings. */
export function chatGptPromptPreview(raw: string): string {
  const withoutContext = raw.replace(AMBIENT_BROWSER_CONTEXT, ' ');
  const prompt = withoutContext.trimStart();
  const selectedText = SELECTION_WRAPPER.test(prompt);
  const annotations = RESPONSE_ANNOTATIONS.exec(prompt);
  const heading = REQUEST_HEADING.exec(prompt);

  if (annotations) {
    const afterHeading = heading ? prompt.slice(heading.index + heading[0].length) : '';
    if (afterHeading.trim()) return afterHeading;
    const body = heading
      ? prompt.slice(annotations[0].length, heading.index)
      : prompt.slice(annotations[0].length);
    return firstAnnotationText(body) ?? prompt;
  }

  // A leading request heading alone can also be text the user typed.
  if (!heading || (!selectedText && (withoutContext === raw || heading.index !== 0))) return prompt;
  return prompt.slice(heading.index + heading[0].length);
}
