/**
 * Validators for op params (server → extension; the page acts on them) and op
 * results (extension → server; the CLI writes files from them). Ids that end
 * up in URLs (`conversationId`, blob ids) are restricted to URL-safe tokens.
 */
import {
  BRIDGE_SITES,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  MAX_TOOLS_SELECT,
  type BlobRef,
  type ChatMode,
  type ConversationReadyResult,
  type ModelSelectOptions,
  type ModelSelection,
  type ModelTarget,
  type OpName,
  type OpParamsMap,
  type OpResultMap,
  type SwitchableMode,
  type WaitReplyProgress,
} from '../ops';
import { NOTEBOOK_ID_PATTERN, PROJECT_ID_PATTERN } from '../projectOps';
import {
  at,
  fail,
  ID_PATTERN,
  nullableInt,
  nullableString,
  optionalArray,
  optionalBoolean,
  optionalInt,
  optionalLiteral,
  optionalString,
  readObject,
  requireArray,
  requireBoolean,
  requireInt,
  requireLiteral,
  requireRecord,
  requireString,
  SHA256_PATTERN,
  stringItem,
  validateWith,
  type Issue,
  type Reader,
  type Validation,
} from '../read';
import { TURNS_PARAM_READERS, TURNS_RESULT_READERS } from './opsTurns';
import { PROJECT_PARAM_READERS, PROJECT_RESULT_READERS } from './projectOps';

const CHAT_MODES: readonly ChatMode[] = ['chat', 'work', 'task', 'unknown'];
const SWITCHABLE_MODES: readonly SwitchableMode[] = ['chat', 'work', 'task'];
const TOOL_NAME = { maxLength: 128 } as const;
const HTTPS_URL = { pattern: /^https:\/\//, maxLength: 4096 } as const;
const TURN_KEY = { maxLength: 256 } as const;
const LABEL = { maxLength: 200, allowEmpty: true } as const;
const FILE_NAME = { pattern: /^[^/\\\0]+$/, maxLength: 255 } as const;

function readConversationId(rec: Record<string, unknown>, path: string, issues: Issue[]): string {
  return requireString(rec, 'conversationId', path, issues, { pattern: ID_PATTERN });
}

const readBlobRef: Reader<BlobRef> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  return {
    blobId: requireString(rec, 'blobId', path, issues, { pattern: ID_PATTERN }),
    name: requireString(rec, 'name', path, issues, FILE_NAME),
    size: requireInt(rec, 'size', path, issues, { min: 1, max: MAX_ATTACHMENT_BYTES }),
    sha256: requireString(rec, 'sha256', path, issues, { pattern: SHA256_PATTERN }),
    mime: requireString(rec, 'mime', path, issues, { maxLength: 255 }),
  };
};

const readModelTarget: Reader<ModelTarget> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  if (rec.preset !== undefined) {
    if (rec.model !== undefined || rec.mode !== undefined) {
      fail(issues, path, 'give either preset or mode and model, not both');
    }
    return { preset: requireString(rec, 'preset', path, issues, { maxLength: 64 }) };
  }
  const mode = requireLiteral(rec, 'mode', path, issues, ['chat', 'task'] as const);
  const model = requireString(rec, 'model', path, issues, { maxLength: 200 });
  const thinking = optionalString(rec, 'thinking', path, issues, { maxLength: 64 });
  if (rec.effort !== undefined && rec.effortIndex !== undefined) {
    fail(issues, path, 'give either effort or effortIndex, not both');
  }
  if (rec.effortIndex !== undefined) {
    return {
      mode,
      model,
      effortIndex: requireInt(rec, 'effortIndex', path, issues, { max: 64 }),
      ...(thinking === undefined ? {} : { thinking }),
    };
  }
  const effort = optionalString(rec, 'effort', path, issues, { maxLength: 64 });
  return {
    mode,
    model,
    ...(effort === undefined ? {} : { effort }),
    ...(thinking === undefined ? {} : { thinking }),
  };
};

const readModelSelection: Reader<ModelSelection> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  return {
    modelId: nullableString(rec, 'modelId', path, issues, { maxLength: 200 }),
    modelLabel: requireString(rec, 'modelLabel', path, issues, LABEL),
    effortIndex: nullableInt(rec, 'effortIndex', path, issues, { max: 64 }),
    effortMax: nullableInt(rec, 'effortMax', path, issues, { max: 64 }),
  };
};

const readSwitchedMode: Reader<NonNullable<ConversationReadyResult['switchedMode']>> = (
  raw,
  path,
  issues,
) => {
  const rec = readObject(raw, path, issues);
  const from = requireLiteral(rec, 'from', path, issues, SWITCHABLE_MODES);
  const to = requireLiteral(rec, 'to', path, issues, SWITCHABLE_MODES);
  if (from === to) fail(issues, path, 'from and to must differ');
  return { from, to };
};

const readReady: Reader<ConversationReadyResult> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  const mode = requireLiteral(rec, 'mode', path, issues, CHAT_MODES);
  const switchedMode =
    rec.switchedMode === undefined
      ? undefined
      : readSwitchedMode(rec.switchedMode, at(path, 'switchedMode'), issues);
  if (switchedMode && switchedMode.to !== mode) {
    fail(issues, at(path, 'switchedMode'), 'to must be the reported mode');
  }
  return {
    url: requireString(rec, 'url', path, issues, HTTPS_URL),
    conversationId: nullableString(rec, 'conversationId', path, issues, { pattern: ID_PATTERN }),
    loggedIn: requireBoolean(rec, 'loggedIn', path, issues),
    mode,
    evidence: requireRecord(rec, 'evidence', path, issues),
    ...(switchedMode === undefined ? {} : { switchedMode }),
  };
};

function readModelSelectOptions(raw: unknown, path: string, issues: Issue[]): ModelSelectOptions {
  const rec = readObject(raw, path, issues);
  const mediaMode = optionalLiteral(rec, 'mediaMode', path, issues, [
    'image',
    'video',
    'audio',
  ] as const);
  const videoType = optionalLiteral(rec, 'videoType', path, issues, [
    'frames',
    'ingredients',
  ] as const);
  const aspectRatio = optionalString(rec, 'aspectRatio', path, issues, { maxLength: 16 });
  const duration = optionalString(rec, 'duration', path, issues, { maxLength: 16 });
  const count = optionalInt(rec, 'count', path, issues, { min: 1, max: 8 });
  const agentMode = optionalBoolean(rec, 'agentMode', path, issues);
  return {
    ...(mediaMode === undefined ? {} : { mediaMode }),
    ...(videoType === undefined ? {} : { videoType }),
    ...(aspectRatio === undefined ? {} : { aspectRatio }),
    ...(duration === undefined ? {} : { duration }),
    ...(count === undefined ? {} : { count }),
    ...(agentMode === undefined ? {} : { agentMode }),
  };
}

function readOptionalProjectOrNotebookId(
  rec: Record<string, unknown>,
  path: string,
  issues: Issue[],
): string | undefined {
  const projectId = optionalString(rec, 'projectId', path, issues, { maxLength: 128 });
  if (
    projectId !== undefined &&
    projectId !== '' &&
    !PROJECT_ID_PATTERN.test(projectId) &&
    !NOTEBOOK_ID_PATTERN.test(projectId)
  ) {
    fail(issues, at(path, 'projectId'), 'must be a valid projectId or notebookId');
  }
  return projectId;
}

const PARAM_READERS: { readonly [K in OpName]: Reader<OpParamsMap[K]> } = {
  ...PROJECT_PARAM_READERS,
  ...TURNS_PARAM_READERS,
  'conversation.open': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const site = optionalLiteral(rec, 'site', path, issues, BRIDGE_SITES);
    const gemId = optionalString(rec, 'gemId', path, issues, { pattern: ID_PATTERN });
    const projectId = readOptionalProjectOrNotebookId(rec, path, issues);
    if (rec.new !== undefined) {
      if (rec.new !== true) fail(issues, at(path, 'new'), 'must be true');
      if (rec.conversationId !== undefined) {
        fail(issues, path, 'give either new or conversationId, not both');
      }
      const tempChat = optionalBoolean(rec, 'tempChat', path, issues);
      const notebookId = optionalString(rec, 'notebookId', path, issues, { pattern: ID_PATTERN });
      return {
        ...(site === undefined ? {} : { site }),
        new: true,
        ...(tempChat === undefined ? {} : { tempChat }),
        ...(gemId === undefined ? {} : { gemId }),
        ...(notebookId === undefined ? {} : { notebookId }),
        ...(projectId === undefined ? {} : { projectId }),
      };
    }
    return {
      ...(site === undefined ? {} : { site }),
      conversationId: readConversationId(rec, path, issues),
      ...(gemId === undefined ? {} : { gemId }),
      ...(projectId === undefined ? {} : { projectId }),
    };
  },
  'conversation.close': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return { tabId: requireInt(rec, 'tabId', path, issues) };
  },
  'conversation.ready': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const ensureMode = optionalLiteral(rec, 'ensureMode', path, issues, SWITCHABLE_MODES);
    const restore = optionalBoolean(rec, 'restore', path, issues);
    const tempChat = optionalBoolean(rec, 'tempChat', path, issues);
    const withMode = {
      ...(ensureMode === undefined ? {} : { ensureMode }),
      ...(restore === undefined ? {} : { restore }),
      ...(tempChat === undefined ? {} : { tempChat }),
    };
    if (rec.expect === undefined) return withMode;
    const expectPath = at(path, 'expect');
    const expect = readObject(rec.expect, expectPath, issues);
    const conversationId = optionalString(expect, 'conversationId', expectPath, issues, {
      pattern: ID_PATTERN,
    });
    return { expect: conversationId === undefined ? {} : { conversationId }, ...withMode };
  },
  'model.inspect': (raw, path, issues) => {
    readObject(raw, path, issues);
    return {};
  },
  'model.select': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const target = readModelTarget(rec.target, at(path, 'target'), issues);
    const capturePrevious = optionalBoolean(rec, 'capturePrevious', path, issues);
    const options =
      rec.options === undefined
        ? undefined
        : readModelSelectOptions(rec.options, at(path, 'options'), issues);
    return {
      target,
      ...(capturePrevious === undefined ? {} : { capturePrevious }),
      ...(options === undefined ? {} : { options }),
    };
  },
  'tools.select': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const tools = requireArray(rec, 'tools', path, issues, stringItem(TOOL_NAME), {
      max: MAX_TOOLS_SELECT,
    });
    const exclusive = optionalBoolean(rec, 'exclusive', path, issues);
    return exclusive === undefined ? { tools } : { tools, exclusive };
  },
  'composer.attach': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const blobs = requireArray(rec, 'blobs', path, issues, readBlobRef, {
      min: 1,
      max: MAX_ATTACHMENTS,
    });
    const method = optionalLiteral(rec, 'method', path, issues, [
      'auto',
      'paste',
      'input',
    ] as const);
    return method === undefined ? { blobs } : { blobs, method };
  },
  'composer.send': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const text = requireString(rec, 'text', path, issues);
    const expectAttachments = optionalArray(
      rec,
      'expectAttachments',
      path,
      issues,
      stringItem(FILE_NAME),
      { max: MAX_ATTACHMENTS },
    );
    const withAttachments =
      expectAttachments === undefined ? { text } : { text, expectAttachments };
    if (rec.expect === undefined) return withAttachments;
    const expectPath = at(path, 'expect');
    const expect = readObject(rec.expect, expectPath, issues);
    return {
      ...withAttachments,
      expect: { conversationId: readConversationId(expect, expectPath, issues) },
    };
  },
};

const RESULT_READERS: { readonly [K in OpName]: Reader<OpResultMap[K]> } = {
  ...PROJECT_RESULT_READERS,
  ...TURNS_RESULT_READERS,
  'conversation.open': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const documentId = optionalString(rec, 'documentId', path, issues, { pattern: ID_PATTERN });
    return {
      tabId: requireInt(rec, 'tabId', path, issues),
      url: requireString(rec, 'url', path, issues, HTTPS_URL),
      ...(documentId === undefined ? {} : { documentId }),
      docNonce: requireString(rec, 'docNonce', path, issues, { pattern: ID_PATTERN }),
      ready: readReady(rec.ready, at(path, 'ready'), issues),
    };
  },
  'conversation.close': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const restoredMode = optionalBoolean(rec, 'restoredMode', path, issues);
    return {
      closed: requireBoolean(rec, 'closed', path, issues),
      ...(restoredMode === undefined ? {} : { restoredMode }),
    };
  },
  'conversation.ready': readReady,
  'model.inspect': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return {
      triggerText: requireString(rec, 'triggerText', path, issues, LABEL),
      triggerEffortAttr: nullableString(rec, 'triggerEffortAttr', path, issues, LABEL),
      triggerExpanded: requireBoolean(rec, 'triggerExpanded', path, issues),
      mode: requireLiteral(rec, 'mode', path, issues, CHAT_MODES),
    };
  },
  'model.select': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const previous =
      rec.previous === undefined
        ? undefined
        : readModelSelection(rec.previous, at(path, 'previous'), issues);
    return {
      changed: requireBoolean(rec, 'changed', path, issues),
      ...(previous === undefined ? {} : { previous }),
      observed: readModelSelection(rec.observed, at(path, 'observed'), issues),
      evidence: requireRecord(rec, 'evidence', path, issues),
    };
  },
  'tools.select': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const item = stringItem(TOOL_NAME);
    return {
      requested: requireArray(rec, 'requested', path, issues, item, { max: MAX_TOOLS_SELECT }),
      active: requireArray(rec, 'active', path, issues, item, { max: 64 }),
      available: requireArray(rec, 'available', path, issues, item, { max: 64 }),
      changed: requireBoolean(rec, 'changed', path, issues),
      evidence: requireRecord(rec, 'evidence', path, issues),
    };
  },
  'composer.attach': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const attached = requireArray(
      rec,
      'attached',
      path,
      issues,
      (item, itemPath, list) => {
        const entry = readObject(item, itemPath, list);
        return {
          name: requireString(entry, 'name', itemPath, list, FILE_NAME),
          method: requireLiteral(entry, 'method', itemPath, list, ['paste', 'input'] as const),
        };
      },
      { max: MAX_ATTACHMENTS },
    );
    return { attached, evidence: requireRecord(rec, 'evidence', path, issues) };
  },
  'composer.send': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return {
      conversationId: readConversationId(rec, path, issues),
      url: requireString(rec, 'url', path, issues, HTTPS_URL),
      userTurnKey: requireString(rec, 'userTurnKey', path, issues, TURN_KEY),
    };
  },
};

/** Reader for `op`'s params, for embedding in a larger message (a task, a call). */
export function opParamsReader<K extends OpName>(op: K): Reader<OpParamsMap[K]> {
  const read = PARAM_READERS[op];
  // Open and project ops validate site themselves, since it also controls their ID grammar.
  if (op === 'conversation.open' || op.startsWith('project.')) return read;
  return (raw, path, issues) => {
    const params = read(raw, path, issues);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return params;
    const rec = raw as Record<string, unknown>;
    if (op === 'conversation.close' || op === 'catalog.refresh') {
      // Their explicit tab/host identifiers determine the target, not an independent site.
      if (rec.site !== undefined)
        fail(issues, at(path, 'site'), 'site is not supported for this op');
      return params;
    }
    const site = optionalLiteral(rec, 'site', path, issues, BRIDGE_SITES);
    return site === undefined ? params : { ...params, site };
  };
}

export function validateOpParams<K extends OpName>(
  op: K,
  raw: unknown,
): Validation<OpParamsMap[K]> {
  return validateWith(opParamsReader(op), raw);
}

export function validateOpResult<K extends OpName>(
  op: K,
  raw: unknown,
): Validation<OpResultMap[K]> {
  return validateWith(RESULT_READERS[op], raw);
}

export function validateWaitReplyProgress(raw: unknown): Validation<WaitReplyProgress> {
  return validateWith((value, path, issues) => {
    const rec = readObject(value, path, issues);
    return {
      phase: requireLiteral(rec, 'phase', path, issues, [
        'thinking',
        'streaming',
        'finalizing',
      ] as const),
      textLength: requireInt(rec, 'textLength', path, issues),
      elapsedMs: requireInt(rec, 'elapsedMs', path, issues),
    };
  }, raw);
}
