/**
 * NotebookLM (`notebook.google.com` / `notebooklm.google.com`) Local Bridge
 * site config & handler registry.
 */
import {
  createNativeBridgeActivator,
  type SiteBridgeConfig,
  type SiteHandlersFor,
} from '../shared/runtime';
import {
  runNotebookLmComposerAttach,
  runNotebookLmProjectUpload,
} from './ops/composerAttachAndUpload';
import { runNotebookLmComposerSend } from './ops/composerSend';
import { runNotebookLmConversationReady } from './ops/conversationReady';
import { runNotebookLmFilesDownload } from './ops/filesDownload';
import {
  runNotebookLmProjectCreate,
  runNotebookLmProjectList,
  runNotebookLmProjectOpen,
} from './ops/projectOps';
import { runNotebookLmToolsSelect } from './ops/toolsSelect';
import { runNotebookLmTurnsRead } from './ops/turnsRead';
import { runNotebookLmTurnsWaitReply } from './ops/turnsWaitReply';
import { isNotebookLmComposerElement, readNotebookLmId } from './pageReaders';

export const notebookLmOpHandlers: SiteHandlersFor<'notebooklm'> = {
  'conversation.ready': runNotebookLmConversationReady,
  'tools.select': runNotebookLmToolsSelect,
  'composer.attach': runNotebookLmComposerAttach,
  'composer.send': runNotebookLmComposerSend,
  'turns.waitReply': runNotebookLmTurnsWaitReply,
  'turns.read': runNotebookLmTurnsRead,
  'files.download': runNotebookLmFilesDownload,
  'project.list': runNotebookLmProjectList,
  'project.create': runNotebookLmProjectCreate,
  'project.open': runNotebookLmProjectOpen,
  'project.upload': runNotebookLmProjectUpload,
};

export const NOTEBOOKLM_BRIDGE_CONFIG: SiteBridgeConfig = {
  siteLabel: 'NotebookLM',
  handlers: notebookLmOpHandlers,
  isComposerInput: (target) => isNotebookLmComposerElement(target),
  sameRoute: (allowedRoutes, pathname) => {
    if ([...allowedRoutes].some((r) => r === '/notebook/' && pathname.startsWith('/notebook/'))) {
      return true;
    }
    const currentId = readNotebookLmId(pathname);
    if (!currentId) return false;
    return [...allowedRoutes].some((route) => readNotebookLmId(route) === currentId);
  },
};

export const activateNotebookLmLocalBridge = createNativeBridgeActivator(
  'notebooklm-local-bridge',
  NOTEBOOKLM_BRIDGE_CONFIG,
);
