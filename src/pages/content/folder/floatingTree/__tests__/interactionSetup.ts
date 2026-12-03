/** The tree each interaction case mounts: shared data, every action a spy, through a consumer's own entry. */
import type { FolderData } from '../../types';
import { type ConsumerId, mountConsumer } from './treeConsumers';
import { treeDriver } from './treeDriver';
import { folder, sharedFixture, spyActions } from './treeFixtures';

export const rootOf = (consumer: ConsumerId) =>
  consumer === 'aistudio' ? '__uncategorized__' : '__root_conversations__';

/** Alpha (Shared, Solo) and Beta (Shared) at the root; Alpha › Inner; Shared also at the root. */
export function data(rootBucketId: string): FolderData {
  const shared = sharedFixture(rootBucketId);
  shared.folders.push(folder('i', 'Inner', { parentId: 'a', sortIndex: 0, createdAt: 3 }));
  shared.folderContents.i = [];
  return shared;
}

export function mount(consumer: ConsumerId, extra: Parameters<typeof mountConsumer>[2] = {}) {
  const actions = spyActions();
  const stored = data(rootOf(consumer));
  const tree = mountConsumer(consumer, structuredClone(stored), { ...actions, ...extra });
  return { tree, view: treeDriver(tree), actions, stored };
}
