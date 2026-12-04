import {
  FORMULA_SOURCE,
  GEM_OWNERSHIP,
  NATIVE_SEMANTIC_SELF_PROOF,
  SEND_EDITABLE_FLOOR,
} from './reasons';
import type { TrustMap } from './types';

/** Gemini and Gemini Enterprise keys `actionsContainer` to `gems.list`; split alphabetically only for the commit size limit. */
export const GEMINI_TRUST_1 = {
  actionsContainer: { tier: 'A' },
  'activity.inputs': {
    tier: 'A',
    why: 'Captures sent prompts for activity; native editor ownership proves the input.',
  },
  'activity.owner': {
    tier: 'A',
    why: 'Activity records require native composer ownership; another wrapper proves no send owner.',
  },
  'activity.send': {
    tier: 'S6',
    why: 'Native send-control association is the event protocol for activity recording.',
  },
  alignmentCanvas: { tier: 'B' },
  alignmentComposer: { tier: 'B' },
  assistantTurn: { tier: 'A', why: NATIVE_SEMANTIC_SELF_PROOF },
  broadControls: { tier: 'B' },
  'canvas.codeEditor': {
    tier: 'A',
    why: 'Exported editor content needs native editor/source grammar; another editable cannot prove code ownership.',
  },
  'canvas.codeLanguage': {
    tier: 'A',
    why: 'Exported language uses native metadata; arbitrary labels cannot prove language identity.',
  },
  'canvas.codeLine': {
    tier: 'A',
    why: 'Exported line boundaries use native editor grammar; arbitrary text nodes cannot prove source-line identity.',
  },
  'canvas.codeLines': {
    tier: 'A',
    why: 'Exported line ordering uses native editor grammar; an arbitrary collection cannot prove original source order.',
  },
  'canvas.codePanels': {
    tier: 'A',
    why: 'Supplies exported Canvas code/title; independent source/title ownership proves the panel.',
  },
  'canvas.codeTitle': {
    tier: 'A',
    why: 'Exported filename uses native title precedence; arbitrary labels cannot prove the document title.',
  },
  'canvas.documentEditors': {
    tier: 'A',
    why: 'Complete native ProseMirror immediate shells must belong to fixed Canvas owners.',
  },
  'canvas.documentTitleInputs': {
    tier: 'A',
    why: 'Exported title-input value has no independent canonical title witness.',
  },
  'canvas.documentTitles': {
    tier: 'A',
    why: 'Exported document title has no independent canonical witness outside native title metadata.',
  },
  'canvas.indicators': {
    tier: 'A',
    why: 'Native Canvas source/state indicators are the document admission witness; arbitrary marks prove no document identity.',
  },
  'canvas.proseMirror': {
    tier: 'A',
    why: 'Native ProseMirror content is the independent document-editor witness; another source cannot certify itself.',
  },
  canvasContent: { tier: 'B' },
  'canvasEntry.downloadItem': {
    tier: 'S6',
    why: 'Native download command identity is fixed interaction protocol.',
  },
  'canvasEntry.editor': {
    tier: 'A',
    why: 'Supplies exported Canvas content; arbitrary editable content cannot prove document ownership.',
  },
  'canvasEntry.menus': {
    tier: 'A',
    why: 'Native menu/download_md action and unique expanded ARIA controller must bind it to the original Canvas document.',
  },
  'canvasEntry.owner': {
    tier: 'A',
    why: 'Scopes Canvas export; arbitrary wrappers cannot prove the native editor/action owner.',
  },
  canvasOwner: { tier: 'B' },
  'chatWidth.assistantTurn': {
    tier: 'S6',
    why: 'CSS sink keeps baseline host-first order, separate from turn detection precedence.',
  },
  'chatWidth.userTurn': {
    tier: 'S6',
    why: 'CSS sink keeps the baseline width list; remote turn detection cannot alter CSS.',
  },
  'code.buttons': { tier: 'B' },
  'code.content': {
    tier: 'A',
    why: 'Exported code source follows native grammar; arbitrary text cannot prove original code.',
  },
  'code.decoration': {
    tier: 'S6',
    why: 'Native decoration is independent code-host proof, not remote placement evidence.',
  },
  'code.host': {
    tier: 'A',
    why: 'Supplies copied/exported code; independent native code and decoration prove its complete owner.',
  },
  'code.language': {
    tier: 'A',
    why: 'Exported language follows native metadata; arbitrary header text cannot prove language.',
  },
  'code.shell': {
    tier: 'S6',
    why: 'Native shell is independent code-host proof, not remote placement evidence.',
  },
  codeBlock: { tier: 'A', why: NATIVE_SEMANTIC_SELF_PROOF },
  composer: { tier: 'A', why: NATIVE_SEMANTIC_SELF_PROOF },
  'composer.candidates': {
    tier: 'A',
    why: 'Selects the editor for text insertion; independent native editor ownership is required.',
  },
  'composer.draftCandidates': {
    tier: 'A',
    why: 'Reads/writes persisted drafts; independent native editor ownership is required.',
  },
  'composer.draftEditExclusion': {
    tier: 'S6',
    why: 'Inline-edit rejection floor prevents drafts from targeting another edit session.',
  },
  'composer.draftPlaceholderHost': {
    tier: 'A',
    why: 'Draft placeholder source has native precedence; arbitrary text cannot prove input state.',
  },
  'composer.keyEditables': { tier: 'S6', why: SEND_EDITABLE_FLOOR },
  'composer.notificationGenerating': {
    tier: 'S6',
    why: 'Native generation evidence determines notification timing.',
  },
  'composer.notificationInteraction': {
    tier: 'S6',
    why: 'Native interaction evidence determines notification cancellation.',
  },
  'composer.notificationTyping': {
    tier: 'S6',
    why: 'Native typing evidence determines notification cancellation.',
  },
  'composer.semanticInput': {
    tier: 'S6',
    why: 'Independent native editable/health witness cannot certify itself remotely.',
  },
  'composer.sendContainers': {
    tier: 'A',
    why: 'Selects the owner of a send; requires independently proved editor and control.',
  },
  'composer.uploadPreview': {
    tier: 'S6',
    why: 'Native upload witness independently prevents premature send/completion.',
  },
  'composer.uploadPreviewFallback': {
    tier: 'S6',
    why: 'Native fallback upload witness independently prevents premature send/completion.',
  },
  composerRoot: { tier: 'A', why: NATIVE_SEMANTIC_SELF_PROOF },
  content: {
    tier: 'S6',
    why: 'Native sidebar content grammar supplies independent ownership evidence.',
  },
  'content.answer': {
    tier: 'A',
    why: 'Supplies saved/exported reply text; complete native reply ownership is required.',
  },
  'content.highlightRoot': {
    tier: 'A',
    why: 'Saved highlight source depends on native content boundaries; arbitrary wrappers cannot prove stable source coordinates.',
  },
  'content.timelinePreview': {
    tier: 'A',
    why: 'Stored timeline preview preference has no independent witness for a different preferred text subset.',
  },
  'content.userLines': {
    tier: 'A',
    why: 'Supplies saved/exported prompt text; complete native user-turn ownership is required.',
  },
  contentInner: {
    tier: 'S6',
    why: 'Native sidebar inner-content grammar supplies independent state/layout evidence.',
  },
  'context.images': {
    tier: 'A',
    why: 'Supplies images for stored/exported context; native source and turn ownership are required.',
  },
  'context.responses': {
    tier: 'A',
    why: 'Captured reply bodies require complete independently owned turns and native content leaves.',
  },
  'context.users': {
    tier: 'A',
    why: 'Captured prompt bodies require complete independently owned turns and native content leaves.',
  },
  controls: { tier: 'B' },
  'conversation.roots': {
    tier: 'A',
    why: 'Scopes conversation operations; must be the scrolling common ancestor of every proved turn.',
  },
  currentIcon: {
    tier: 'A',
    why: 'Current Gem icon has no independent canonical source outside the native icon field.',
  },
  currentName: {
    tier: 'A',
    why: 'Current Gem name has no independent canonical source outside the native name field.',
  },
  daily: {
    tier: 'A',
    why: 'Cached daily usage uses native value/label grammar; arbitrary numbers cannot prove this metric.',
  },
  'deepResearch.browseDomain': {
    tier: 'A',
    why: 'Exported citation domain uses native source grammar; arbitrary labels prove no domain attribution.',
  },
  'deepResearch.browseLinks': {
    tier: 'A',
    why: 'Exported citations use fixed href/source protocol; a remote link cannot prove its own provenance.',
  },
  'deepResearch.browseList': {
    tier: 'A',
    why: 'Exported browse ordering uses native source grammar; another list proves no provenance.',
  },
  'deepResearch.browseTitle': {
    tier: 'A',
    why: 'Exported citation title uses native source grammar; arbitrary text proves no citation attribution.',
  },
  'deepResearch.documentTitle': {
    tier: 'A',
    why: 'Exported filename/title has no independent canonical title witness outside the native source.',
  },
  'deepResearch.figures': {
    tier: 'A',
    why: 'Exported figure HTML comes from the native preview frame; an arbitrary frame proves no report figure.',
  },
  'deepResearch.items': {
    tier: 'A',
    why: 'Exports research items; native browse links and current-reply ownership prove each item.',
  },
  'deepResearch.menuContent': {
    tier: 'S6',
    why: 'Native menu-content grammar supplies independent action association.',
  },
  'deepResearch.menuExport': {
    tier: 'S6',
    why: 'Native export action identity is fixed interaction protocol.',
  },
  'deepResearch.menuPanel': {
    tier: 'S6',
    why: 'Native ARIA menu role supplies independent action association.',
  },
  'deepResearch.menuShare': {
    tier: 'S6',
    why: 'Native share action identity is fixed interaction protocol.',
  },
  'deepResearch.panel': {
    tier: 'A',
    why: 'Scopes research export; protocol browse evidence must belong to the current reply.',
  },
  'deepResearch.reportCandidates': {
    tier: 'A',
    why: 'Exports report text; protocol browse evidence and current-reply ownership prove the report.',
  },
  'deepResearch.reportHeadings': {
    tier: 'A',
    why: 'Exported title fallback has native precedence; arbitrary headings prove no document title.',
  },
  'deepResearch.thinkingPanels': {
    tier: 'A',
    why: 'Exports research reasoning; browse protocol and current-reply ownership prove its panel.',
  },
  'deepResearch.thought': {
    tier: 'A',
    why: 'Exported thought order uses native source grammar; arbitrary text cannot prove a thought boundary.',
  },
  'deepResearch.thoughtContent': {
    tier: 'A',
    why: 'Exported thought content uses native grammar; arbitrary text proves no thought role.',
  },
  'deepResearch.thoughtHeader': {
    tier: 'A',
    why: 'Exported thought heading uses native source grammar; arbitrary headings prove no thought role.',
  },
  descriptionEvidence: { tier: 'S6', why: GEM_OWNERSHIP },
  excluded: { tier: 'S6', why: GEM_OWNERSHIP },
  'export.assistantFallback': {
    tier: 'A',
    why: 'Legacy reply fallback uses native role/source grammar; another body cannot prove assistant attribution.',
  },
  'export.attachmentPreviewOwner': {
    tier: 'A',
    why: 'Preview-to-upload attribution is native provenance grammar; arbitrary wrapping cannot prove the same attachment.',
  },
  'export.codeOwner': {
    tier: 'A',
    why: 'Native code ownership deduplicates exported source; arbitrary ancestors cannot prove code provenance.',
  },
  'export.collectorAnswer': {
    tier: 'A',
    why: 'Answer collection uses native reply grammar; another candidate cannot prove reply role independently.',
  },
  'export.fallbackClass': {
    tier: 'A',
    why: 'Fallback content classification uses native grammar; arbitrary matching classes cannot prove source identity.',
  },
  'export.filePreviews': {
    tier: 'A',
    why: 'Exported preview metadata uses native attachment grammar; arbitrary previews cannot prove uploaded provenance.',
  },
  'export.markdown': {
    tier: 'A',
    why: 'Markdown source preference uses native grammar; another subset has no independent completeness witness.',
  },
  'export.menuResponseOwner': {
    tier: 'A',
    why: 'Menu export binds to a native reply owner; arbitrary menu ancestry cannot prove the intended reply.',
  },
  'export.messageContent': {
    tier: 'A',
    why: 'Native message source is the independent witness for content.answer; a second alias cannot prove another source.',
  },
  'export.presentedAncestor': {
    tier: 'A',
    why: 'Presented-content ancestry is native serialization grammar; arbitrary wrappers cannot prove presented source identity.',
  },
  'export.presentedContent': {
    tier: 'A',
    why: 'Presented source preference has no independent canonical-content witness for another subset.',
  },
  'export.rawCode': {
    tier: 'A',
    why: 'Raw exported code uses native source grammar; arbitrary text cannot prove original unrendered source.',
  },
  'export.responseElement': {
    tier: 'A',
    why: 'Native response element binds export to a role; another tag cannot prove response identity.',
  },
  'export.responseOwner': {
    tier: 'A',
    why: 'Native response ownership binds exported data to its reply; arbitrary ancestors cannot prove that identity.',
  },
  'export.sourcePrompt': {
    tier: 'A',
    why: 'Exported prompt provenance follows native role grammar; another text region cannot prove sent-prompt attribution.',
  },
  'export.sourcePromptMarkup': {
    tier: 'A',
    why: 'Prompt markup interpretation uses native source grammar; another wrapper cannot prove authored content.',
  },
  'export.thoughts': {
    tier: 'A',
    why: 'Exported reasoning boundaries follow native source grammar; arbitrary paragraphs cannot prove reasoning role.',
  },
  'export.uploadedFiles': {
    tier: 'A',
    why: 'Exported file inventory needs native attachment provenance; arbitrary file-like markup cannot prove it.',
  },
  'export.userImages': {
    tier: 'A',
    why: 'Exported user-image inventory needs native upload provenance; an arbitrary image cannot prove it.',
  },
  'export.userLinesFallback': {
    tier: 'A',
    why: 'Legacy prompt-line preference uses native grammar; another subset has no independent source witness.',
  },
  'export.walkMarkdown': {
    tier: 'A',
    why: 'Markdown traversal uses native serialization grammar; arbitrary wrappers cannot prove equivalent content order.',
  },
  'exportEntry.logo': {
    tier: 'A',
    why: 'Exported branding uses the native logo source; arbitrary artwork cannot prove logo identity.',
  },
  'exportLayout.alignmentCanvas': { tier: 'B' },
  'exportLayout.alignmentComposer': { tier: 'B' },
  'exportLayout.broadControls': { tier: 'B' },
  'exportLayout.canvasContent': { tier: 'B' },
  'exportLayout.canvasOwner': { tier: 'B' },
  'exportLayout.controls': { tier: 'B' },
  'exportLayout.fallbackRoot': { tier: 'B' },
  'exportLayout.fullscreenCanvas': { tier: 'B' },
  'exportLayout.inactiveCanvas': { tier: 'B' },
  'exportLayout.interactive': { tier: 'B' },
  'exportLayout.overlaySidebar': { tier: 'B' },
  'exportLayout.turns': { tier: 'B' },
  'exportOverlay.canvas': { tier: 'B' },
  'exportOverlay.composer': { tier: 'B' },
  'exportToolbar.broadControls': { tier: 'S6' },
  'exportToolbar.canvasContent': { tier: 'S6' },
  'exportToolbar.canvasOwner': { tier: 'S6' },
  'exportToolbar.controls': {
    tier: 'S6',
    why: 'Dormant compatibility fragment; the live Voyager toolbar uses exportLayout profiles.',
  },
  'exportToolbar.inactiveCanvas': { tier: 'S6' },
  fallbackRoot: { tier: 'B' },
  'fork.copyButton': {
    tier: 'S6',
    why: 'Native copy-control association is fixed host action protocol.',
  },
  'fork.copyIcon': { tier: 'S6', why: 'Native copy-icon identity is fixed host action protocol.' },
  'fork.input': {
    tier: 'A',
    why: 'Fork writes use the native fallback; repaired writes share the proved composer candidate.',
  },
  'fork.sentTextLines': {
    tier: 'A',
    why: 'Persisted fork text uses native source grammar; arbitrary text cannot prove sent-prompt provenance.',
  },
  'fork.userHost': {
    tier: 'A',
    why: 'Binds the fork to its original prompt; native user-role grammar is the independent witness.',
  },
  'formula.container': { tier: 'A', why: FORMULA_SOURCE },
  'formula.display': { tier: 'A', why: FORMULA_SOURCE },
  'formula.inline': { tier: 'A', why: FORMULA_SOURCE },
  'formula.presentation': { tier: 'A', why: FORMULA_SOURCE },
  'formula.quote': { tier: 'A', why: FORMULA_SOURCE },
  fullscreenCanvas: { tier: 'B' },
  'gems.description': {
    tier: 'A',
    why: 'Supplies stored Gem descriptions; independent native description evidence must agree.',
  },
  'gems.icon': {
    tier: 'A',
    why: 'Supplies stored Gem icons; independent native icon evidence must agree.',
  },
  'gems.list': {
    tier: 'A',
    why: 'Scopes persisted Gem catalog data; complete native Gem URL membership proves the owner.',
  },
} satisfies TrustMap;
