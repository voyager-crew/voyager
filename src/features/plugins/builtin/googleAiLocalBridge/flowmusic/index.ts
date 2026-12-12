/**
 * Flow Music (`www.flowmusic.app`) Local Bridge site config & handler registry.
 */
import {
  createNativeBridgeActivator,
  type SiteBridgeConfig,
  type SiteHandlersFor,
} from '../shared/runtime';
import { runFlowMusicComposerAttach } from './ops/composerAttach';
import { runFlowMusicComposerSend } from './ops/composerSend';
import { runFlowMusicConversationReady } from './ops/conversationReady';
import { runFlowMusicFilesDownload } from './ops/filesDownload';
import {
  runFlowMusicModelInspect,
  runFlowMusicModelSelect,
  runFlowMusicToolsSelect,
} from './ops/modelAndTools';
import { runFlowMusicTurnsRead } from './ops/turnsRead';
import { runFlowMusicTurnsWaitReply } from './ops/turnsWaitReply';
import { isFlowMusicComposerElement, readFlowMusicConversationId } from './pageReaders';

export const flowMusicOpHandlers: SiteHandlersFor<'flowmusic'> = {
  'conversation.ready': runFlowMusicConversationReady,
  'model.inspect': runFlowMusicModelInspect,
  'model.select': runFlowMusicModelSelect,
  'tools.select': runFlowMusicToolsSelect,
  'composer.attach': runFlowMusicComposerAttach,
  'composer.send': runFlowMusicComposerSend,
  'turns.waitReply': runFlowMusicTurnsWaitReply,
  'turns.read': runFlowMusicTurnsRead,
  'files.download': runFlowMusicFilesDownload,
};

export const FLOWMUSIC_BRIDGE_CONFIG: SiteBridgeConfig = {
  siteLabel: 'Flow Music',
  handlers: flowMusicOpHandlers,
  isComposerInput: (target) => isFlowMusicComposerElement(target),
  sameRoute: (allowedRoutes, pathname) => {
    if (
      (allowedRoutes.has('/') || allowedRoutes.has('/session')) &&
      (pathname === '/session' || pathname.startsWith('/session/'))
    ) {
      return true;
    }
    const current = readFlowMusicConversationId(pathname);
    return [...allowedRoutes].some((route) => readFlowMusicConversationId(route) === current);
  },
};

export const activateFlowMusicLocalBridge = createNativeBridgeActivator(
  'flowmusic-local-bridge',
  FLOWMUSIC_BRIDGE_CONFIG,
);
