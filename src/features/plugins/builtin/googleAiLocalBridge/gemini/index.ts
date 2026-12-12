/**
 * Gemini Web (`gemini.google.com`) Local Bridge site config & handler registry.
 */
import {
  createNativeBridgeActivator,
  type SiteBridgeConfig,
  type SiteHandlersFor,
} from '../shared/runtime';
import { runGeminiComposerAttach } from './ops/composerAttach';
import { runGeminiComposerSend } from './ops/composerSend';
import { runGeminiConversationReady } from './ops/conversationReady';
import { runGeminiFilesDownload } from './ops/filesDownload';
import { runGeminiModelInspect, runGeminiModelSelect } from './ops/modelSelect';
import { runGeminiProjectList, runGeminiProjectOpen } from './ops/projectOps';
import { runGeminiToolsSelect } from './ops/toolsSelect';
import { runGeminiTurnsRead } from './ops/turnsRead';
import { runGeminiTurnsWaitReply } from './ops/turnsWaitReply';
import { isGeminiComposerElement, readGeminiConversationId } from './pageReaders';

export const geminiOpHandlers: SiteHandlersFor<'gemini'> = {
  'conversation.ready': runGeminiConversationReady,
  'model.inspect': runGeminiModelInspect,
  'model.select': runGeminiModelSelect,
  'tools.select': runGeminiToolsSelect,
  'composer.attach': runGeminiComposerAttach,
  'composer.send': runGeminiComposerSend,
  'turns.waitReply': runGeminiTurnsWaitReply,
  'turns.read': runGeminiTurnsRead,
  'files.download': runGeminiFilesDownload,
  'project.list': runGeminiProjectList,
  'project.open': runGeminiProjectOpen,
};

export const GEMINI_BRIDGE_CONFIG: SiteBridgeConfig = {
  siteLabel: 'Gemini',
  handlers: geminiOpHandlers,
  isComposerInput: (target) => isGeminiComposerElement(target),
  sameRoute: (allowedRoutes, pathname) => {
    const currentId = readGeminiConversationId(pathname);
    if (!currentId) return false;
    return [...allowedRoutes].some((route) => readGeminiConversationId(route) === currentId);
  },
};

export const activateGeminiLocalBridge = createNativeBridgeActivator(
  'gemini-local-bridge',
  GEMINI_BRIDGE_CONFIG,
);
