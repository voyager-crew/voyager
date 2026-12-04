import {
  COMPOSER_WITNESS,
  GUIDE_OVERLAY_FLOOR,
  INTERRUPTED_REPLY_FLOOR,
  VIM_CROSS_SITE_EDIT,
  VIM_EDITABLE,
  VIM_EDIT_ACTIONS,
  VIM_EDIT_FORM,
  VIM_EDIT_INPUTS,
  VIM_HUD_MOUNT,
  VIM_SEND_TARGET,
} from './reasons';
import type { TrustMap } from './types';

/** ChatGPT locator keys classified by trust tier. */
export const CHATGPT_TRUST = {
  'actions.homeLink': {
    tier: 'A',
    why: 'Navigates to the app home; packaged origin/root route proves the href.',
  },
  'actions.newChat': {
    tier: 'A',
    why: 'Navigates to a new chat; native route/action policy proves the control.',
  },
  'actions.shareButton': {
    tier: 'A',
    why: 'Opens host sharing UI; native button/action evidence proves ownership.',
  },
  'actions.temporaryToggle': {
    tier: 'A',
    why: 'Changes temporary-chat state; native toggle identity/state must agree.',
  },
  'actions.thinking': {
    tier: 'A',
    why: 'Reads model state; native model/effort metadata must agree.',
  },
  alignmentCanvas: { tier: 'B' },
  alignmentComposer: { tier: 'B' },
  assistantHeading: {
    tier: 'A',
    why: 'Native role heading identifies exported reply content; arbitrary headings cannot prove that role.',
  },
  assistantMarkdown: {
    tier: 'A',
    why: 'Reply source fallback uses fixed native grammar; arbitrary markup cannot prove a second source.',
  },
  assistantTurn: { tier: 'A' },
  assistantUnit: { tier: 'A', why: 'Native role/ID grammar binds exported data to its reply.' },
  attachmentArea: {
    tier: 'A',
    why: 'Handoff inventories files; native attachment membership must stay independent.',
  },
  attachmentBusy: {
    tier: 'S6',
    why: 'Native upload-busy evidence cannot be removed by remote data.',
  },
  attachmentCards: {
    tier: 'A',
    why: 'Handoff inventories files; a filename/remove button cannot prove attachment membership.',
  },
  attachmentControl: {
    tier: 'S6',
    why: 'Native attachment control protocol owns removal and cancellation.',
  },
  attachmentMarkerAttributes: {
    tier: 'S6',
    why: 'Source attribute names are fixed attachment identity protocol.',
  },
  attachmentMarkers: {
    tier: 'S6',
    why: 'Native attachment markers independently prove pending uploads.',
  },
  attachmentNotice: {
    tier: 'S6',
    why: 'Native upload-notice evidence cannot be removed by remote data.',
  },
  attachmentPreview: {
    tier: 'S6',
    why: 'Native upload-preview evidence prevents premature send/handoff.',
  },
  attachmentProgress: {
    tier: 'S6',
    why: 'Native progress evidence prevents premature send/handoff.',
  },
  attachmentRemovalPreview: {
    tier: 'S6',
    why: 'Native removal-preview state cannot be redefined by a repair.',
  },
  'bridge.replyContent': {
    tier: 'A',
    why: 'Supplies bridge reply data; complete text must belong to the proved reply.',
  },
  broadControls: { tier: 'B' },
  canvasContent: { tier: 'B' },
  canvasOwner: { tier: 'B' },
  codeBlock: { tier: 'A' },
  composer: { tier: 'A' },
  composerCandidates: {
    tier: 'A',
    why: 'Compatibility editor fallback; another editor cannot be proved without native ownership.',
  },
  composerEditable: {
    tier: 'S6',
    why: 'Native editable types define write and cancellation behavior.',
  },
  composerLabelAttributes: {
    tier: 'A',
    why: 'Handoff label precedence is fixed source grammar; another attribute cannot prove its meaning.',
  },
  composerNativeEditable: {
    tier: 'S6',
    why: 'Independent native editable witness cannot be supplied by a remote repair.',
  },
  composerNativeRoot: {
    tier: 'S6',
    why: 'Independent native ownership witness cannot be supplied by a remote repair.',
  },
  composerPlaceholder: {
    tier: 'A',
    why: 'Handoff source text uses native placeholder evidence; another string cannot certify the editor.',
  },
  composerRoot: { tier: 'A' },
  composerRootFallback: {
    tier: 'S6',
    why: 'Native form fallback supplies independent write/send association.',
  },
  controls: { tier: 'B' },
  'export.activeConversation': {
    tier: 'A',
    why: 'Current-route identity binds export; a remote value cannot define active-chat identity.',
  },
  'export.assistantContent': { tier: 'A' },
  'export.attachmentAction': {
    tier: 'A',
    why: 'Exported attachment action metadata uses fixed source grammar; another label proves no provenance.',
  },
  'export.codeLanguage': {
    tier: 'A',
    why: 'Supplies exported code language; language-* metadata must corroborate the label.',
  },
  'export.copyExcluded': {
    tier: 'A',
    why: 'Fixed native serialization exclusions prevent toolbar text entering exported content.',
  },
  'export.desktopTurns': {
    tier: 'A',
    why: 'Native turn-ID grammar defines crawl admission; another wrapper proves no turn ID.',
  },
  'export.generatedImagePreview': {
    tier: 'A',
    why: 'The native test id for generated images identifies generated provenance; an image alone also matches uploads and avatars.',
  },
  'export.historyPending': {
    tier: 'A',
    why: 'Decides export readiness; aria-busy/status must identify pending history.',
  },
  'export.imageGeneration': {
    tier: 'A',
    why: 'Only the native imagegen class identifies generated provenance; language-* describes code, and URLs/role also match uploads.',
  },
  'export.legacyAssistant': {
    tier: 'A',
    why: 'Legacy assistant-role grammar defines export identity; arbitrary text proves no role.',
  },
  'export.legacyContainer': {
    tier: 'A',
    why: 'Legacy role/ID container grammar defines crawl admission; a wrapper alone proves no role.',
  },
  'export.legacyFrame': {
    tier: 'A',
    why: 'Legacy role frame defines crawl admission; a renamed frame alone proves no role.',
  },
  'export.legacyUser': {
    tier: 'A',
    why: 'Legacy user-role grammar defines export identity; arbitrary text proves no role.',
  },
  'export.loggedOutAssistant': {
    tier: 'A',
    why: 'Supplies exported logged-out replies; complete native roles must agree.',
  },
  'export.loggedOutMessages': {
    tier: 'A',
    why: 'Native logged-out role grammar defines export admission; arbitrary markup proves no role.',
  },
  'export.loggedOutStreaming': {
    tier: 'A',
    why: 'Decides logged-out export readiness; native reply state must agree.',
  },
  'export.loggedOutThread': {
    tier: 'A',
    why: 'Scopes exported turns; must contain the complete native conversation.',
  },
  'export.mermaidPreview': {
    tier: 'A',
    why: 'Fixed preview-source exclusion prevents a rendered image replacing exported diagram source.',
  },
  'export.responseBody': {
    tier: 'A',
    why: 'Native message-id body binds an image-only reply to its turn; a gallery wrapper alone proves no message.',
  },
  'export.roots': {
    tier: 'A',
    why: 'Native main landmark scopes export; no independent identity admits another outer shell.',
  },
  'export.streaming': {
    tier: 'A',
    why: 'Decides export readiness for the current reply; native streaming state must agree.',
  },
  'export.threadList': {
    tier: 'A',
    why: 'Scopes history export; must contain every native conversation-turn-ID node.',
  },
  'export.turnItem': {
    tier: 'A',
    why: 'Native stable-ID grammar binds exported turns; no independent replacement ID source exists.',
  },
  'export.uploadCandidates': {
    tier: 'A',
    why: 'Exported uploads need native provenance; arbitrary images cannot prove uploaded origin.',
  },
  'export.userAttachments': {
    tier: 'A',
    why: 'Exported attachment inventory needs native provenance; an arbitrary image proves no attachment.',
  },
  'export.userBubble': {
    tier: 'A',
    why: 'Legacy prompt source uses native role grammar; remote userTurn is the separately proved repair.',
  },
  'export.userUnit': {
    tier: 'A',
    why: 'Native role grammar binds exported prompts; arbitrary nodes cannot prove user identity.',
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
  fallbackRoot: { tier: 'B' },
  fileInput: { tier: 'S6', why: 'FileList transfer uses native input[type=file] write semantics.' },
  fullscreenCanvas: { tier: 'B' },
  genericComposer: {
    tier: 'A',
    why: 'Last editor fallback; another generic editable cannot prove main-composer identity.',
  },
  'guide.overlays': { tier: 'S6', why: GUIDE_OVERLAY_FLOOR },
  handoffObservedAttributes: {
    tier: 'S6',
    why: 'Observed attribute names are an event protocol, not locators.',
  },
  headerActions: { tier: 'B' },
  inactiveCanvas: { tier: 'B' },
  'input.candidates': { tier: 'A' },
  'input.clearance': { tier: 'B' },
  'input.fab': { tier: 'B' },
  'input.handoff': { tier: 'A' },
  'input.nativeOwner': { tier: 'S6', why: COMPOSER_WITNESS },
  interactive: { tier: 'B' },
  interruptedAnywhere: { tier: 'S6', why: INTERRUPTED_REPLY_FLOOR },
  interruptedCopy: { tier: 'S6', why: INTERRUPTED_REPLY_FLOOR },
  modeButton: {
    tier: 'S6',
    why: 'Native mode-button action grammar cannot be redefined by its target.',
  },
  modeHomeStateAttribute: {
    tier: 'S6',
    why: 'Native mode-state attribute is an interaction protocol.',
  },
  'modelPicker.effort': {
    tier: 'A',
    why: 'Changes model effort; native menu/control metadata proves the action.',
  },
  'modelPicker.trigger': {
    tier: 'A',
    why: 'Opens the native model menu; native trigger metadata proves the action.',
  },
  overlaySidebar: { tier: 'B' },
  pickerLabelledTrigger: {
    tier: 'S6',
    why: 'ARIA-labelled native trigger is independent menu association evidence.',
  },
  replyActions: {
    tier: 'S6',
    why: 'Native reply-action evidence independently proves completion.',
  },
  replyAlert: { tier: 'S6', why: 'ARIA alert evidence independently rejects failed replies.' },
  replyMessage: {
    tier: 'A',
    why: 'Native message-ID grammar bounds one reply, so a timeline marker stands for exactly that reply.',
  },
  replyNotice: { tier: 'S6', why: 'Native notice evidence rejects incomplete or failed replies.' },
  scrollContainer: { tier: 'A' },
  sendButton: { tier: 'A' },
  sendControls: {
    tier: 'S6',
    why: 'Native send-control fallback supplies independent action evidence.',
  },
  sidebar: { tier: 'B' },
  sourceBusy: { tier: 'S6', why: 'Native busy-state attribute is independent upload protocol.' },
  sourceUploadedAt: {
    tier: 'A',
    why: 'Exported upload time uses a fixed source attribute; another attribute cannot prove its meaning.',
  },
  submit: { tier: 'S6', why: 'HTML submit/form association is the independent send protocol.' },
  temporaryOffLabels: {
    tier: 'S6',
    why: 'Native temporary-chat state vocabulary cannot be supplied remotely.',
  },
  'timeline.userText': { tier: 'A' },
  turnItem: {
    tier: 'A',
    why: 'Native turn-ID grammar binds stored/exported data to its original turn.',
  },
  turns: { tier: 'B' },
  turnStateAttribute: {
    tier: 'S6',
    why: 'Native reply-readiness attribute is an independent state protocol.',
  },
  turnStateComplete: {
    tier: 'S6',
    why: 'Native completion vocabulary is an independent state protocol.',
  },
  userTurn: { tier: 'A' },
  userUnit: { tier: 'A', why: 'Native role/ID grammar binds saved or exported data to its turn.' },
  'vim.candidates': { tier: 'A' },
  'vim.crossSiteEdit': { tier: 'S6', why: VIM_CROSS_SITE_EDIT },
  'vim.editable': { tier: 'S6', why: VIM_EDITABLE },
  'vim.editActions': { tier: 'S6', why: VIM_EDIT_ACTIONS },
  'vim.editForm': { tier: 'S6', why: VIM_EDIT_FORM },
  'vim.editInputs': { tier: 'S6', why: VIM_EDIT_INPUTS },
  'vim.host': { tier: 'B' },
  'vim.hud': { tier: 'B', why: VIM_HUD_MOUNT },
  'vim.inputFallback': { tier: 'B' },
  'vim.mountChatInput': { tier: 'B' },
  'vim.mountChatRoot': { tier: 'B' },
  'vim.mountInput': { tier: 'B' },
  'vim.mountRoot': { tier: 'B' },
  'vim.sendTarget': { tier: 'S6', why: VIM_SEND_TARGET },
} satisfies TrustMap;
