const AMBIENT_BROWSER_CONTEXT =
  /<in-app-browser-context\b(?=[^>]*\bsource\s*=\s*(?:"ambient-ui-state"|'ambient-ui-state'))[^>]*>[\s\S]*?<\/in-app-browser-context\s*>/gi;
const SELECTION_WRAPPER = /^#[ \t]+Selected text:[ \t]*\r?\n\s*##[ \t]+Selection[ \t]+\d+\b/i;
const REQUEST_HEADING = /^##[ \t]+My request:[ \t]*/im;

/**
 * Comments on an earlier reply, which ChatGPT sends ahead of the prompt as one line of JSON:
 * `[{ id, text, annotation, source }]`, `text` being the passage and `annotation` the comment.
 */
const RESPONSE_ANNOTATIONS =
  /^# Response annotations:[ \t]*\r?\n[\s\S]*?<response-annotations>\s*([\s\S]*?)\s*<\/response-annotations>/;

/** The first comment, or the first passage when none has one. */
function firstAnnotation(json: string): string | null {
  let items: unknown;
  try {
    items = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(items)) return null;
  for (const field of ['annotation', 'text']) {
    for (const item of items as (Record<string, unknown> | null)[]) {
      const value = item?.[field];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return null;
}

/** Match ChatGPT's displayed prompt while keeping ordinary Markdown headings. */
export function chatGptPromptPreview(raw: string): string {
  const withoutContext = raw.replace(AMBIENT_BROWSER_CONTEXT, ' ');
  const prompt = withoutContext.trimStart();
  const selectedText = SELECTION_WRAPPER.test(prompt);
  const annotations = RESPONSE_ANNOTATIONS.exec(prompt);
  if (annotations) {
    const rest = prompt.slice(annotations[0].length);
    const request = REQUEST_HEADING.exec(rest);
    const typed = request ? rest.slice(request.index + request[0].length) : rest;
    return typed.trim() || (firstAnnotation(annotations[1]) ?? prompt);
  }
  const heading = REQUEST_HEADING.exec(prompt);
  // A leading request heading alone can also be text the user typed.
  if (!heading || (!selectedText && (withoutContext === raw || heading.index !== 0))) return prompt;
  return prompt.slice(heading.index + heading[0].length);
}
