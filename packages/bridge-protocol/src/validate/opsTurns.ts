/**
 * Validators for `turns.*`, `files.download`, and `catalog.refresh` op params
 * and results, spread into `PARAM_READERS` / `RESULT_READERS` in `validate/ops.ts`.
 */
import {
  CATALOG_HOST_PATTERN,
  MAX_FILE_CANDIDATES,
  MAX_THOUGHTS_LENGTH,
  WAIT_REPLY_MAX_TIMEOUT_MS,
  type ApprovalChoice,
  type CatalogRefreshStatus,
  type FileCandidate,
  type FilesDownloadResult,
  type OpParamsMap,
  type OpResultMap,
  type TurnsWaitReplyResult,
} from '../ops';
import {
  at,
  fail,
  ID_PATTERN,
  nullableInt,
  optionalBoolean,
  optionalInt,
  optionalString,
  readObject,
  requireArray,
  requireBoolean,
  requireInt,
  requireLiteral,
  requireRecord,
  requireString,
  SHA256_PATTERN,
  type Issue,
  type Reader,
} from '../read';

export type TurnsOpName =
  | 'turns.waitReply'
  | 'turns.approve'
  | 'turns.read'
  | 'files.download'
  | 'catalog.refresh';

const APPROVAL_CHOICES: readonly ApprovalChoice[] = ['always', 'once'];
const TURN_KEY = { maxLength: 256 } as const;
const LABEL = { maxLength: 200, allowEmpty: true } as const;
const FILE_NAME = { pattern: /^[^/\\\0]+$/, maxLength: 255 } as const;
const CATALOG_HOST = { pattern: CATALOG_HOST_PATTERN, maxLength: 253 } as const;
const CATALOG_STATUSES: readonly CatalogRefreshStatus[] = [
  'updated',
  'unchanged',
  'missing',
  'failed',
  'disabled',
];

function readConversationId(rec: Record<string, unknown>, path: string, issues: Issue[]): string {
  return requireString(rec, 'conversationId', path, issues, { pattern: ID_PATTERN });
}

const readFileCandidate: Reader<FileCandidate> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  const href = optionalString(rec, 'href', path, issues, { maxLength: 4096 });
  return {
    kind: requireLiteral(rec, 'kind', path, issues, [
      'sandbox',
      'estuary',
      'button',
      'media',
    ] as const),
    label: requireString(rec, 'label', path, issues, { maxLength: 1_000, allowEmpty: true }),
    ...(href === undefined ? {} : { href }),
    controlRef: requireString(rec, 'controlRef', path, issues, { maxLength: 256 }),
  };
};

const readSavedConversation: Reader<NonNullable<TurnsWaitReplyResult['conversation']>> = (
  raw,
  path,
  issues,
) => {
  const rec = readObject(raw, path, issues);
  return {
    conversationId: readConversationId(rec, path, issues),
    url: requireString(rec, 'url', path, issues, { pattern: /^https:\/\//, maxLength: 4096 }),
  };
};

const readDownloaded: Reader<FilesDownloadResult> = (raw, path, issues) => {
  const rec = readObject(raw, path, issues);
  const file = {
    name: requireString(rec, 'name', path, issues, FILE_NAME),
    size: requireInt(rec, 'size', path, issues),
    sha256: requireString(rec, 'sha256', path, issues, { pattern: SHA256_PATTERN }),
    mime: requireString(rec, 'mime', path, issues, { maxLength: 255 }),
  };
  if ((rec.blobId === undefined) === (rec.path === undefined)) {
    fail(issues, path, 'must have exactly one of blobId or path');
    return { ...file, blobId: '' };
  }
  return rec.blobId !== undefined
    ? { ...file, blobId: requireString(rec, 'blobId', path, issues, { pattern: ID_PATTERN }) }
    : { ...file, path: requireString(rec, 'path', path, issues, { maxLength: 4096 }) };
};

export const TURNS_PARAM_READERS: {
  readonly [K in TurnsOpName]: Reader<OpParamsMap[K]>;
} = {
  'turns.waitReply': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const timeoutMs = optionalInt(rec, 'timeoutMs', path, issues, {
      min: 1,
      max: WAIT_REPLY_MAX_TIMEOUT_MS,
    });
    const stallMs = optionalInt(rec, 'stallMs', path, issues, {
      min: 1,
      max: WAIT_REPLY_MAX_TIMEOUT_MS,
    });
    const stableMs = optionalInt(rec, 'stableMs', path, issues, { max: 60_000 });
    const stopOnApproval = optionalBoolean(rec, 'stopOnApproval', path, issues);
    const autoConfirmResearch = optionalBoolean(rec, 'autoConfirmResearch', path, issues);
    return {
      conversationId: readConversationId(rec, path, issues),
      afterUserTurnKey: requireString(rec, 'afterUserTurnKey', path, issues, TURN_KEY),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
      ...(stallMs === undefined ? {} : { stallMs }),
      ...(stableMs === undefined ? {} : { stableMs }),
      ...(stopOnApproval === undefined ? {} : { stopOnApproval }),
      ...(autoConfirmResearch === undefined ? {} : { autoConfirmResearch }),
    };
  },
  'turns.approve': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return {
      conversationId: readConversationId(rec, path, issues),
      afterUserTurnKey: requireString(rec, 'afterUserTurnKey', path, issues, TURN_KEY),
      choice: requireLiteral(rec, 'choice', path, issues, APPROVAL_CHOICES),
    };
  },
  'turns.read': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const conversationId = readConversationId(rec, path, issues);
    if (rec.latest !== undefined) {
      if (rec.latest !== true) fail(issues, at(path, 'latest'), 'must be true');
      if (rec.assistantTurnKey !== undefined) {
        fail(issues, path, 'give either assistantTurnKey or latest, not both');
      }
      return { conversationId, latest: true };
    }
    return {
      conversationId,
      assistantTurnKey: requireString(rec, 'assistantTurnKey', path, issues, TURN_KEY),
    };
  },
  'files.download': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return {
      conversationId: readConversationId(rec, path, issues),
      assistantTurnKey: requireString(rec, 'assistantTurnKey', path, issues, TURN_KEY),
      candidate: readFileCandidate(rec.candidate, at(path, 'candidate'), issues),
    };
  },
  'catalog.refresh': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const host = optionalString(rec, 'host', path, issues, CATALOG_HOST);
    return host === undefined ? {} : { host };
  },
};

export const TURNS_RESULT_READERS: {
  readonly [K in TurnsOpName]: Reader<OpResultMap[K]>;
} = {
  'turns.waitReply': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const conversation =
      rec.conversation === undefined
        ? undefined
        : readSavedConversation(rec.conversation, at(path, 'conversation'), issues);
    return {
      assistantTurnKey: requireString(rec, 'assistantTurnKey', path, issues, TURN_KEY),
      status: requireLiteral(rec, 'status', path, issues, ['complete'] as const),
      elapsedMs: requireInt(rec, 'elapsedMs', path, issues),
      evidence: requireRecord(rec, 'evidence', path, issues),
      ...(conversation === undefined ? {} : { conversation }),
    };
  },
  'turns.approve': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    return {
      clicked: requireBoolean(rec, 'clicked', path, issues),
      app: requireString(rec, 'app', path, issues, LABEL),
      evidence: requireRecord(rec, 'evidence', path, issues),
    };
  },
  'turns.read': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const messageId = optionalString(rec, 'messageId', path, issues, { maxLength: 256 });
    const thoughts = optionalString(rec, 'thoughts', path, issues, {
      allowEmpty: true,
      maxLength: MAX_THOUGHTS_LENGTH,
    });
    return {
      markdown: requireString(rec, 'markdown', path, issues, { allowEmpty: true }),
      ...(thoughts === undefined ? {} : { thoughts }),
      turnKey: requireString(rec, 'turnKey', path, issues, TURN_KEY),
      ...(messageId === undefined ? {} : { messageId }),
      textSha256: requireString(rec, 'textSha256', path, issues, { pattern: SHA256_PATTERN }),
      files: requireArray(rec, 'files', path, issues, readFileCandidate, {
        max: MAX_FILE_CANDIDATES,
      }),
    };
  },
  'files.download': readDownloaded,
  'catalog.refresh': (raw, path, issues) => {
    const rec = readObject(raw, path, issues);
    const checkedAt = optionalInt(rec, 'checkedAt', path, issues);
    const reason = optionalString(rec, 'reason', path, issues, { maxLength: 1_000 });
    return {
      host: requireString(rec, 'host', path, issues, CATALOG_HOST),
      status: requireLiteral(rec, 'status', path, issues, CATALOG_STATUSES),
      revision: nullableInt(rec, 'revision', path, issues),
      ...(checkedAt === undefined ? {} : { checkedAt }),
      ...(reason === undefined ? {} : { reason }),
      extensionVersion: requireString(rec, 'extensionVersion', path, issues, { maxLength: 64 }),
    };
  },
};
