/**
 * Google Flow (`flow.google.com`) Local Bridge site config & handler registry.
 */
import {
  createNativeBridgeActivator,
  type SiteBridgeConfig,
  type SiteHandlersFor,
} from '../shared/runtime';
import { runFlowComposerAttach } from './ops/composerAttach';
import { runFlowComposerSend } from './ops/composerSend';
import { runFlowConversationReady } from './ops/conversationReady';
import { runFlowFilesDownload } from './ops/filesDownload';
import { runFlowModelInspect, runFlowModelSelect } from './ops/modelSelect';
import { runFlowProjectCreate, runFlowProjectList, runFlowProjectOpen } from './ops/projectOps';
import { runFlowToolsSelect } from './ops/toolsSelect';
import { runFlowTurnsRead } from './ops/turnsRead';
import { runFlowTurnsWaitReply } from './ops/turnsWaitReply';
import { isFlowComposerElement, readFlowProjectId } from './pageReaders';

export const flowOpHandlers: SiteHandlersFor<'flow'> = {
  'conversation.ready': runFlowConversationReady,
  'model.inspect': runFlowModelInspect,
  'model.select': runFlowModelSelect,
  'tools.select': runFlowToolsSelect,
  'composer.attach': runFlowComposerAttach,
  'composer.send': runFlowComposerSend,
  'turns.waitReply': runFlowTurnsWaitReply,
  'turns.read': runFlowTurnsRead,
  'files.download': runFlowFilesDownload,
  'project.list': runFlowProjectList,
  'project.create': runFlowProjectCreate,
  'project.open': runFlowProjectOpen,
};

export const FLOW_BRIDGE_CONFIG: SiteBridgeConfig = {
  siteLabel: 'Google Flow',
  handlers: flowOpHandlers,
  isComposerInput: (target) => isFlowComposerElement(target),
  sameRoute: (allowedRoutes, pathname) => {
    if ([...allowedRoutes].some((r) => r === '/project/' && pathname.startsWith('/project/'))) {
      return true;
    }
    const currentId = readFlowProjectId(pathname);
    if (!currentId) return false;
    return [...allowedRoutes].some((route) => readFlowProjectId(route) === currentId);
  },
};

export const activateFlowLocalBridge = createNativeBridgeActivator(
  'flow-local-bridge',
  FLOW_BRIDGE_CONFIG,
);
