import actionPackaged from '@/features/plugins/catalog/sites/chatgpt/selector-data/actions-packaged.json';
import actionProfiles from '@/features/plugins/catalog/sites/chatgpt/selector-data/actions.json';
import packaged from '@/features/plugins/catalog/sites/chatgpt/selector-data/export-packaged.json';
import remote from '@/features/plugins/catalog/sites/chatgpt/selector-data/export-surfaces.json';
import site from '@/features/plugins/catalog/sites/chatgpt/site.json';
export { site as chatgptSite };

/** Identity and content protocols cannot be repaired independently of their native evidence. */
export const chatgptExportData = {
  ...packaged,
  'export.streaming': remote['export.streaming'],
  'export.loggedOutStreaming': remote['export.loggedOutStreaming'].join(','),
  'export.loggedOutThread': remote['export.loggedOutThread'].join(','),
  'export.loggedOutAssistant': remote['export.loggedOutAssistant'].join(','),
  'export.threadList': remote['export.threadList'].join(','),
  'export.historyPending': remote['export.historyPending'].join(','),
  'export.codeLanguage': remote['export.codeLanguage'].join(','),
};
// The adapter userTurn also names legacy frames; current-thread reads must keep their inner bubble.
export const CHATGPT_USER_BUBBLE = packaged['export.userBubble'];
export const CHATGPT_ASSISTANT_TURN = site.selectors.assistantTurn;

/** Baseline values; repaired action reads go through actions.ts. */
export const chatgptPageData = {
  ...actionPackaged,
  homeLink: actionProfiles['actions.homeLink'].join(','),
  thinking: actionProfiles['actions.thinking'].join(','),
  temporaryToggle: actionProfiles['actions.temporaryToggle'],
  newChat: actionProfiles['actions.newChat'].join(','),
  shareButton: actionProfiles['actions.shareButton'].join(','),
};
