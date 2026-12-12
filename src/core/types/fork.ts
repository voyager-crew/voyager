import { isRecord } from '@/core/utils/record';

export interface ForkNode {
  /** The user turn where the fork happened */
  turnId: string;
  /** Conversation ID (computed hash) */
  conversationId: string;
  /** Full URL of this conversation */
  conversationUrl: string;
  /** Title of this conversation */
  conversationTitle?: string;
  /** Shared ID linking all forks from the same point */
  forkGroupId: string;
  /** 0-based index within the fork group */
  forkIndex: number;
  /** Timestamp when the fork was created */
  createdAt: number;
}

export interface ForkNodesData {
  /** conversationId -> array of fork nodes in that conversation */
  nodes: Record<string, ForkNode[]>;
  /** forkGroupId -> array of "conversationId:turnId" keys */
  groups: Record<string, string[]>;
}

export type ForkMessageRequest =
  | { type: 'gv.fork.add'; payload: ForkNode }
  | { type: 'gv.fork.remove'; payload: Pick<ForkNode, 'conversationId' | 'turnId' | 'forkGroupId'> }
  | { type: 'gv.fork.getAll'; payload?: undefined }
  | { type: 'gv.fork.mergeCloud'; payload?: unknown }
  | { type: 'gv.fork.getForConversation'; payload: Pick<ForkNode, 'conversationId'> }
  | { type: 'gv.fork.getGroup'; payload: Pick<ForkNode, 'forkGroupId'> };

export function isForkNodesContainer(value: unknown): value is {
  nodes: Record<string, unknown>;
  groups: Record<string, unknown>;
} {
  return isRecord(value) && isRecord(value.nodes) && isRecord(value.groups);
}

export function isForkNode(node: unknown): node is ForkNode {
  return (
    isRecord(node) &&
    (node.conversationTitle === undefined || typeof node.conversationTitle === 'string') &&
    typeof node.turnId === 'string' &&
    typeof node.conversationId === 'string' &&
    typeof node.conversationUrl === 'string' &&
    typeof node.forkGroupId === 'string' &&
    typeof node.forkIndex === 'number' &&
    typeof node.createdAt === 'number'
  );
}

export function isForkNodeList(value: unknown): value is ForkNode[] {
  return Array.isArray(value) && value.every(isForkNode);
}

export function isForkNodesData(value: unknown): value is ForkNodesData {
  return (
    isForkNodesContainer(value) &&
    Object.values(value.nodes).every(isForkNodeList) &&
    Object.values(value.groups).every(
      (group) => Array.isArray(group) && group.every((entry) => typeof entry === 'string'),
    )
  );
}

export function isForkMessageRequest(value: unknown): value is ForkMessageRequest {
  if (!isRecord(value)) return false;
  const payload = value.payload;
  switch (value.type) {
    case 'gv.fork.add':
      return isForkNode(payload);
    case 'gv.fork.remove':
      return (
        isRecord(payload) &&
        typeof payload.conversationId === 'string' &&
        typeof payload.turnId === 'string' &&
        typeof payload.forkGroupId === 'string'
      );
    case 'gv.fork.getAll':
      return payload === undefined;
    case 'gv.fork.mergeCloud':
      return true;
    case 'gv.fork.getForConversation':
      return isRecord(payload) && typeof payload.conversationId === 'string';
    case 'gv.fork.getGroup':
      return isRecord(payload) && typeof payload.forkGroupId === 'string';
    default:
      return false;
  }
}
