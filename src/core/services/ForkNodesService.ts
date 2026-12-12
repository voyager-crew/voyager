import {
  type ForkMessageRequest,
  type ForkNode,
  type ForkNodesData,
  isForkNodeList,
  isForkNodesData,
} from '@/core/types/fork';
import { isRecord } from '@/core/utils/record';

function sendMessage(request: ForkMessageRequest): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(request, (response: unknown) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (isRecord(response) && response.ok === true) {
        resolve(response);
      } else {
        const error = isRecord(response) && response.error;
        reject(new Error(typeof error === 'string' && error ? error : 'Unknown error'));
      }
    });
  });
}

/** Shared by content features and the Drive restore service. */
export class ForkNodesService {
  static async addForkNode(node: ForkNode): Promise<boolean> {
    const { added } = await sendMessage({ type: 'gv.fork.add', payload: node });
    if (typeof added !== 'boolean') throw new Error('Invalid fork add response');
    return added;
  }

  static async removeForkNode(
    conversationId: string,
    turnId: string,
    forkGroupId: string,
  ): Promise<boolean> {
    const { removed } = await sendMessage({
      type: 'gv.fork.remove',
      payload: { conversationId, turnId, forkGroupId },
    });
    if (typeof removed !== 'boolean') throw new Error('Invalid fork remove response');
    return removed;
  }

  static async getAllForkNodes(): Promise<ForkNodesData> {
    const { data } = await sendMessage({ type: 'gv.fork.getAll', payload: undefined });
    if (!isForkNodesData(data)) throw new Error('Invalid fork nodes response');
    return data;
  }

  /** Merge a downloaded Drive fork envelope into local forks; absent when there is none. */
  static async mergeCloud(envelope: unknown): Promise<'absent' | 'merged'> {
    const { status } = await sendMessage({ type: 'gv.fork.mergeCloud', payload: envelope });
    if (status !== 'absent' && status !== 'merged') throw new Error('Invalid fork merge response');
    return status;
  }

  static async getForConversation(conversationId: string): Promise<ForkNode[]> {
    const { nodes } = await sendMessage({
      type: 'gv.fork.getForConversation',
      payload: { conversationId },
    });
    if (!isForkNodeList(nodes)) throw new Error('Invalid fork nodes response');
    return nodes;
  }

  static async getGroup(forkGroupId: string): Promise<ForkNode[]> {
    const { nodes } = await sendMessage({ type: 'gv.fork.getGroup', payload: { forkGroupId } });
    if (!isForkNodeList(nodes)) throw new Error('Invalid fork nodes response');
    return nodes;
  }
}
