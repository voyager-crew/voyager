/**
 * AI Studio (`aistudio.google.com`) Local Bridge site config & handler registry.
 */
import type { SiteBridgeConfig, SiteOpHandlers } from '../shared/runtime';
import { runAiStudioComposerAttach } from './ops/composerAttach';
import { runAiStudioComposerSend } from './ops/composerSend';
import { runAiStudioConversationReady } from './ops/conversationReady';
import { runAiStudioFilesDownload } from './ops/filesDownload';
import { runAiStudioModelInspect, runAiStudioModelSelect } from './ops/modelSelect';
import { runAiStudioToolsSelect } from './ops/toolsSelect';
import { runAiStudioTurnsRead } from './ops/turnsRead';
import { runAiStudioTurnsWaitReply } from './ops/turnsWaitReply';
import { aiStudioSameRoute, isAiStudioComposerElement } from './pageReaders';

export const aiStudioOpHandlers: SiteOpHandlers = {
  'conversation.ready': runAiStudioConversationReady,
  'model.inspect': runAiStudioModelInspect,
  'model.select': runAiStudioModelSelect,
  'tools.select': runAiStudioToolsSelect,
  'composer.attach': runAiStudioComposerAttach,
  'composer.send': runAiStudioComposerSend,
  'turns.waitReply': runAiStudioTurnsWaitReply,
  'turns.read': runAiStudioTurnsRead,
  'files.download': runAiStudioFilesDownload,
};

export const AISTUDIO_BRIDGE_CONFIG: SiteBridgeConfig = {
  siteLabel: 'AI Studio',
  handlers: aiStudioOpHandlers,
  isComposerInput: (target) => isAiStudioComposerElement(target),
  sameRoute: aiStudioSameRoute,
};
