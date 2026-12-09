import { describe, expect, it } from 'vitest';

import {
  BRIDGE_SITES,
  isBridgeSite,
  isOpName,
  MAX_THOUGHTS_LENGTH,
  MAX_TOOLS_SELECT,
  NOTEBOOK_ID_PATTERN,
  OP_VERSIONS,
  supportsOpVersion,
  validateMessage,
  validateOpParams,
  validateOpResult,
  type BridgeSite,
  type StatusResponse,
} from '../src';

const SHA = '0'.repeat(64);
const CHATGPT_PROJECT_ID = 'g-p-0123456789abcdef0123456789abcdef';
const GEMINI_NOTEBOOK_ID = '01234567-89ab-cdef-0123-456789abcdef';

describe('multi-site protocol extensions', () => {
  describe('BridgeSite', () => {
    it('exports BRIDGE_SITES and isBridgeSite guard', () => {
      expect(BRIDGE_SITES).toEqual([
        'chatgpt',
        'gemini',
        'flow',
        'flowmusic',
        'notebooklm',
        'aistudio',
      ]);
      for (const site of BRIDGE_SITES) {
        expect(isBridgeSite(site)).toBe(true);
      }
      for (const bad of ['claude', 'ChatGPT', '', null, undefined, 1]) {
        expect(isBridgeSite(bad)).toBe(false);
      }
      const site: BridgeSite = 'flowmusic';
      expect(site).toBe('flowmusic');
    });
  });

  describe('tools.select op', () => {
    it('is registered in OP_NAMES and OP_VERSIONS at version 1', () => {
      expect(isOpName('tools.select')).toBe(true);
      expect(OP_VERSIONS['tools.select']).toBe(1);
      expect(supportsOpVersion('tools.select', 1)).toBe(true);
    });

    it('validates tools.select params and strips unknown fields', () => {
      expect(validateOpParams('tools.select', { tools: [] })).toEqual({
        ok: true,
        value: { tools: [] },
      });
      expect(
        validateOpParams('tools.select', {
          tools: ['deep-research', 'canvas'],
          exclusive: true,
          extra: 'ignored',
        }),
      ).toEqual({
        ok: true,
        value: { tools: ['deep-research', 'canvas'], exclusive: true },
      });
      expect(
        validateOpParams('tools.select', {
          tools: Array.from({ length: MAX_TOOLS_SELECT }, (_, i) => `tool-${i}`),
        }).ok,
      ).toBe(true);

      for (const bad of [
        {},
        { tools: 'canvas' },
        { tools: [''] },
        { tools: ['x'.repeat(129)] },
        { tools: Array.from({ length: MAX_TOOLS_SELECT + 1 }, (_, i) => `tool-${i}`) },
        { tools: ['canvas'], exclusive: 'yes' },
      ]) {
        expect(validateOpParams('tools.select', bad).ok).toBe(false);
      }
    });

    it('validates tools.select results', () => {
      expect(
        validateOpResult('tools.select', {
          requested: ['canvas'],
          active: ['canvas'],
          available: ['canvas', 'deep-research'],
          changed: true,
          evidence: { clicked: true },
        }),
      ).toEqual({
        ok: true,
        value: {
          requested: ['canvas'],
          active: ['canvas'],
          available: ['canvas', 'deep-research'],
          changed: true,
          evidence: { clicked: true },
        },
      });

      for (const bad of [
        { requested: ['canvas'], active: [], available: [], changed: true },
        { requested: ['canvas'], active: [], available: [], changed: 'yes', evidence: {} },
        {
          requested: Array.from({ length: MAX_TOOLS_SELECT + 1 }, (_, i) => `t-${i}`),
          active: [],
          available: [],
          changed: false,
          evidence: {},
        },
        { requested: [''], active: [], available: [], changed: false, evidence: {} },
      ]) {
        expect(validateOpResult('tools.select', bad).ok).toBe(false);
      }
    });
  });

  describe('conversation.open and conversation.ready extensions', () => {
    it('accepts site, tempChat, gemId, notebookId, and projectId on conversation.open', () => {
      expect(
        validateOpParams('conversation.open', {
          site: 'gemini',
          new: true,
          tempChat: true,
          gemId: 'gem_01',
          notebookId: GEMINI_NOTEBOOK_ID,
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'gemini',
          new: true,
          tempChat: true,
          gemId: 'gem_01',
          notebookId: GEMINI_NOTEBOOK_ID,
        },
      });

      expect(
        validateOpParams('conversation.open', {
          site: 'flow',
          new: true,
          projectId: GEMINI_NOTEBOOK_ID,
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'flow',
          new: true,
          projectId: GEMINI_NOTEBOOK_ID,
        },
      });

      expect(
        validateOpParams('conversation.open', {
          site: 'notebooklm',
          conversationId: 'conv-123',
          projectId: GEMINI_NOTEBOOK_ID,
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'notebooklm',
          conversationId: 'conv-123',
          projectId: GEMINI_NOTEBOOK_ID,
        },
      });

      expect(
        validateOpParams('conversation.open', {
          site: 'gemini',
          conversationId: 'conv-123',
          gemId: 'gem_01',
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'gemini',
          conversationId: 'conv-123',
          gemId: 'gem_01',
        },
      });
    });

    it('rejects invalid conversation.open combinations and unsafe ids', () => {
      for (const bad of [
        { site: 'gemini', new: true, conversationId: 'conv-123' },
        { site: 'claude', new: true },
        { new: true, tempChat: 'true' },
        { new: true, gemId: '../escape' },
        { new: true, gemId: '' },
        { new: true, notebookId: 'a/b' },
        { site: 'flow', new: true, projectId: 'not-a-uuid' },
        { site: 'notebooklm', conversationId: 'conv-123', projectId: '../escape' },
        { conversationId: 'conv-123', gemId: 'x'.repeat(129) },
      ]) {
        expect(validateOpParams('conversation.open', bad).ok).toBe(false);
      }
    });

    it('supports task mode and tempChat in conversation.ready and model.inspect', () => {
      expect(
        validateOpParams('conversation.ready', {
          ensureMode: 'task',
          tempChat: true,
        }),
      ).toEqual({
        ok: true,
        value: { ensureMode: 'task', tempChat: true },
      });
      expect(validateOpParams('conversation.ready', { tempChat: 'no' }).ok).toBe(false);

      expect(
        validateOpResult('conversation.ready', {
          url: 'https://gemini.google.com/app',
          conversationId: null,
          loggedIn: true,
          mode: 'task',
          switchedMode: { from: 'chat', to: 'task' },
          evidence: {},
        }).ok,
      ).toBe(true);

      expect(
        validateOpResult('model.inspect', {
          triggerText: 'Pro',
          triggerEffortAttr: null,
          triggerExpanded: false,
          mode: 'task',
        }).ok,
      ).toBe(true);
    });
  });

  describe('model.select, turns.waitReply, turns.read, and files.download extensions', () => {
    it('supports task mode and thinking on ModelTarget', () => {
      expect(
        validateOpParams('model.select', {
          target: { mode: 'task', model: 'gemini-3-pro', thinking: 'high' },
        }),
      ).toEqual({
        ok: true,
        value: { target: { mode: 'task', model: 'gemini-3-pro', thinking: 'high' } },
      });
      expect(
        validateOpParams('model.select', {
          target: { mode: 'chat', model: 'gemini-3-pro', effortIndex: 1, thinking: 'low' },
        }),
      ).toEqual({
        ok: true,
        value: {
          target: { mode: 'chat', model: 'gemini-3-pro', effortIndex: 1, thinking: 'low' },
        },
      });

      expect(
        validateOpParams('model.select', {
          target: { mode: 'task', model: 'gemini-3-pro', thinking: '' },
        }).ok,
      ).toBe(false);
      expect(
        validateOpParams('model.select', {
          target: { mode: 'task', model: 'gemini-3-pro', thinking: 'x'.repeat(65) },
        }).ok,
      ).toBe(false);
    });

    it('validates generation and media options on ModelSelectParams', () => {
      expect(
        validateOpParams('model.select', {
          target: { mode: 'chat', model: 'veo-3.1-lite' },
          options: {
            mediaMode: 'video',
            videoType: 'frames',
            aspectRatio: '16:9',
            duration: '8s',
            count: 2,
            agentMode: true,
          },
        }),
      ).toEqual({
        ok: true,
        value: {
          target: { mode: 'chat', model: 'veo-3.1-lite' },
          options: {
            mediaMode: 'video',
            videoType: 'frames',
            aspectRatio: '16:9',
            duration: '8s',
            count: 2,
            agentMode: true,
          },
        },
      });

      const base = { target: { mode: 'chat', model: 'nano-banana-2.1' } };
      for (const options of [
        'bad',
        { mediaMode: '3d' },
        { videoType: 'clips' },
        { aspectRatio: '' },
        { aspectRatio: 'x'.repeat(17) },
        { duration: 'x'.repeat(17) },
        { count: 0 },
        { count: 9 },
        { count: 1.5 },
        { agentMode: 'yes' },
      ]) {
        expect(validateOpParams('model.select', { ...base, options }).ok).toBe(false);
      }
    });

    it('supports autoConfirmResearch on turns.waitReply', () => {
      expect(
        validateOpParams('turns.waitReply', {
          conversationId: 'c1',
          afterUserTurnKey: 'u1',
          autoConfirmResearch: true,
        }),
      ).toEqual({
        ok: true,
        value: {
          conversationId: 'c1',
          afterUserTurnKey: 'u1',
          autoConfirmResearch: true,
        },
      });
      expect(
        validateOpParams('turns.waitReply', {
          conversationId: 'c1',
          afterUserTurnKey: 'u1',
          autoConfirmResearch: 1,
        }).ok,
      ).toBe(false);
    });

    it('supports media file candidate kind and thoughts on turns.read', () => {
      const candidate = {
        kind: 'media' as const,
        label: 'diagram.png',
        href: 'https://lh3.googleusercontent.com/example',
        controlRef: 'media-0',
      };
      expect(
        validateOpResult('turns.read', {
          markdown: 'Here is the diagram.',
          thoughts: 'Planning the layout...',
          turnKey: 'a1',
          textSha256: SHA,
          files: [candidate],
        }),
      ).toEqual({
        ok: true,
        value: {
          markdown: 'Here is the diagram.',
          thoughts: 'Planning the layout...',
          turnKey: 'a1',
          textSha256: SHA,
          files: [candidate],
        },
      });

      expect(
        validateOpParams('files.download', {
          conversationId: 'c1',
          assistantTurnKey: 'a1',
          candidate,
        }).ok,
      ).toBe(true);

      expect(
        validateOpResult('turns.read', {
          markdown: 'ok',
          thoughts: 'x'.repeat(MAX_THOUGHTS_LENGTH + 1),
          turnKey: 'a1',
          textSha256: SHA,
          files: [],
        }).ok,
      ).toBe(false);
      expect(
        validateOpResult('turns.read', {
          markdown: 'ok',
          thoughts: 42,
          turnKey: 'a1',
          textSha256: SHA,
          files: [],
        }).ok,
      ).toBe(false);
    });
  });

  describe('project.* multi-site extensions', () => {
    it('exports NOTEBOOK_ID_PATTERN and accepts site on project.list and project.open', () => {
      expect(NOTEBOOK_ID_PATTERN.test(GEMINI_NOTEBOOK_ID)).toBe(true);
      expect(validateOpParams('project.list', { site: 'gemini' })).toEqual({
        ok: true,
        value: { site: 'gemini' },
      });
      expect(validateOpParams('project.list', { site: 'claude' }).ok).toBe(false);

      expect(
        validateOpParams('project.open', {
          site: 'gemini',
          projectId: GEMINI_NOTEBOOK_ID,
          view: 'chat',
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'gemini',
          projectId: GEMINI_NOTEBOOK_ID,
          view: 'chat',
        },
      });
      expect(
        validateOpParams('project.open', {
          site: 'flow',
          projectId: GEMINI_NOTEBOOK_ID,
          view: 'chat',
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'flow',
          projectId: GEMINI_NOTEBOOK_ID,
          view: 'chat',
        },
      });

      expect(
        validateOpParams('project.create', {
          site: 'notebooklm',
          name: 'Research Notebook',
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'notebooklm',
          name: 'Research Notebook',
        },
      });
      expect(validateOpParams('project.create', { site: 'claude', name: 'Bad' }).ok).toBe(false);

      const blob = {
        blobId: 'b-1',
        name: 'paper.pdf',
        size: 1024,
        sha256: SHA,
        mime: 'application/pdf',
      };
      expect(
        validateOpParams('project.upload', {
          site: 'notebooklm',
          projectId: GEMINI_NOTEBOOK_ID,
          blob,
        }),
      ).toEqual({
        ok: true,
        value: {
          site: 'notebooklm',
          projectId: GEMINI_NOTEBOOK_ID,
          blob,
        },
      });
      expect(
        validateOpParams('project.upload', {
          site: 'flow',
          projectId: GEMINI_NOTEBOOK_ID,
          blob,
        }).ok,
      ).toBe(true);
      expect(
        validateOpParams('project.upload', {
          projectId: GEMINI_NOTEBOOK_ID,
          blob,
        }).ok,
      ).toBe(false);
      expect(
        validateOpParams('project.upload', {
          site: 'chatgpt',
          projectId: GEMINI_NOTEBOOK_ID,
          blob,
        }).ok,
      ).toBe(false);
    });

    it('rejects Gemini/Flow/NotebookLM UUIDs for ChatGPT project ops and invalid sites', () => {
      for (const bad of [
        { projectId: GEMINI_NOTEBOOK_ID, view: 'chat' },
        { site: 'chatgpt', projectId: GEMINI_NOTEBOOK_ID, view: 'chat' },
        { site: 'gemini', projectId: 'not-a-uuid', view: 'chat' },
        { site: 'flow', projectId: 'not-a-uuid', view: 'chat' },
        { site: 'notebooklm', projectId: 'not-a-uuid', view: 'sources' },
        { site: 'claude', projectId: GEMINI_NOTEBOOK_ID, view: 'chat' },
      ]) {
        expect(validateOpParams('project.open', bad).ok).toBe(false);
      }

      expect(validateOpParams('project.files', { projectId: GEMINI_NOTEBOOK_ID }).ok).toBe(false);
      expect(
        validateOpParams('project.remove', { projectId: GEMINI_NOTEBOOK_ID, name: 'a.txt' }).ok,
      ).toBe(false);
    });

    it('accepts UUIDs in project.list, project.create, project.open, and project.upload results', () => {
      expect(
        validateOpResult('project.list', {
          projects: [
            { projectId: CHATGPT_PROJECT_ID, name: 'ChatGPT Project' },
            { projectId: GEMINI_NOTEBOOK_ID, name: 'Gemini Notebook' },
          ],
          evidence: {},
        }).ok,
      ).toBe(true);

      expect(
        validateOpResult('project.create', {
          projectId: GEMINI_NOTEBOOK_ID,
          name: 'Flow Project',
          url: `https://flow.google.com/project/${GEMINI_NOTEBOOK_ID}`,
          evidence: {},
        }).ok,
      ).toBe(true);

      expect(
        validateOpResult('project.open', {
          projectId: GEMINI_NOTEBOOK_ID,
          url: `https://gemini.google.com/notebook/${GEMINI_NOTEBOOK_ID}`,
          view: 'chat',
          name: 'Gemini Notebook',
          evidence: {},
        }).ok,
      ).toBe(true);

      expect(
        validateOpResult('project.upload', {
          projectId: GEMINI_NOTEBOOK_ID,
          uploaded: { name: 'paper.pdf', uploadedAt: null },
          files: [{ name: 'paper.pdf', uploadedAt: null }],
          evidence: {},
        }).ok,
      ).toBe(true);
    });
  });

  describe('PollRequest and StatusResponse sites', () => {
    it('validates PollRequest.sites and skips unknown future sites or ops', () => {
      const checked = validateMessage('pollRequest', {
        capabilities: { ops: [{ name: 'conversation.ready', v: 1 }] },
        inflight: [],
        policy: { revision: 1, state: 'allowed' },
        sites: {
          chatgpt: {
            enabled: true,
            policy: { revision: 1, state: 'allowed' },
            ops: [{ name: 'conversation.ready', v: 1 }],
          },
          gemini: {
            enabled: true,
            policy: { revision: 2, state: 'allowed' },
            ops: [
              { name: 'tools.select', v: 1 },
              { name: 'future.gemini.op', v: 1 },
            ],
          },
          flow: {
            enabled: true,
            policy: { revision: 1, state: 'allowed' },
            ops: [{ name: 'composer.send', v: 1 }],
          },
          flowmusic: {
            enabled: true,
            policy: { revision: 1, state: 'allowed' },
            ops: [{ name: 'files.download', v: 1 }],
          },
          notebooklm: {
            enabled: true,
            policy: { revision: 1, state: 'allowed' },
            ops: [{ name: 'project.upload', v: 1 }],
          },
          futureSite: {
            enabled: true,
            policy: { revision: 1, state: 'allowed' },
            ops: [],
          },
        },
      });
      expect(checked).toEqual({
        ok: true,
        value: {
          capabilities: { ops: [{ name: 'conversation.ready', v: 1 }] },
          inflight: [],
          policy: { revision: 1, state: 'allowed' },
          sites: {
            chatgpt: {
              enabled: true,
              policy: { revision: 1, state: 'allowed' },
              ops: [{ name: 'conversation.ready', v: 1 }],
            },
            gemini: {
              enabled: true,
              policy: { revision: 2, state: 'allowed' },
              ops: [{ name: 'tools.select', v: 1 }],
            },
            flow: {
              enabled: true,
              policy: { revision: 1, state: 'allowed' },
              ops: [{ name: 'composer.send', v: 1 }],
            },
            flowmusic: {
              enabled: true,
              policy: { revision: 1, state: 'allowed' },
              ops: [{ name: 'files.download', v: 1 }],
            },
            notebooklm: {
              enabled: true,
              policy: { revision: 1, state: 'allowed' },
              ops: [{ name: 'project.upload', v: 1 }],
            },
          },
        },
      });
    });

    it('rejects malformed PollRequest.sites entries', () => {
      const base = {
        capabilities: { ops: [] },
        inflight: [],
        policy: { revision: 1, state: 'allowed' },
      };
      for (const sites of [
        [],
        { gemini: 'bad' },
        { gemini: { enabled: 'yes', policy: { revision: 1, state: 'allowed' }, ops: [] } },
        { chatgpt: { enabled: true, policy: { revision: 1, state: 'bogus' }, ops: [] } },
        { gemini: { enabled: true, policy: { revision: 1, state: 'allowed' }, ops: 'none' } },
      ]) {
        expect(validateMessage('pollRequest', { ...base, sites }).ok).toBe(false);
      }

      const status: StatusResponse = {
        extension: {
          paired: true,
          lastPollAt: 1,
          version: '2.3.9',
          browser: 'chrome',
          policy: { revision: 1, state: 'allowed' },
          sites: {
            gemini: {
              enabled: true,
              policy: { revision: 1, state: 'allowed' },
              ops: [{ name: 'tools.select', v: 1 }],
            },
          },
        },
        serverVersion: '0.5.0',
      };
      expect(status.extension.sites?.gemini?.enabled).toBe(true);
    });
  });
});
