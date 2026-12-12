/**
 * Shared by each site's `*Lifecycle.test.ts`: turn the folders off while their
 * start-up waits on every storage read in turn, and check what that leaves.
 */
import { expect } from 'vitest';

import type { FolderData } from '@/core/types/folder';
import type { PluginSettings } from '@/features/plugins/types';
import { settle } from '@/tests/memoryStorage';

import { type Page, nextPass } from './folderPage';

type Area = { get: (keys?: unknown) => Promise<Record<string, unknown>> };

export const filedIds = (data: FolderData): string[] =>
  Object.values(data.folderContents).flatMap((bucket) =>
    bucket.map((entry) => entry.conversationId),
  );

/**
 * Counts every storage read from now on; with `hold`, the read numbered
 * `hold` waits until `release()`.
 */
function watchReads(page: Page, hold: number) {
  let reads = 0;
  const held = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  for (const area of [page.memory.api.local, page.memory.api.sync] as unknown as Area[]) {
    const get = area.get.bind(area);
    area.get = async (keys) => {
      reads += 1;
      if (reads === hold) {
        reached.resolve();
        await held.promise;
      }
      return get(keys);
    };
  }
  return { reads: () => reads, atHold: reached.promise, release: held.resolve };
}

export async function expectNothingLeftAtEveryRead(site: {
  open: (settings: PluginSettings) => Promise<Page>;
  section: string;
  data: FolderData;
  expectGone: () => void | Promise<void>;
}): Promise<void> {
  const settings = { hideFiledChats: true };
  // Pass zero measures a complete startup. Each following pass interrupts a different read.
  let reads = 0;
  for (let hold = 0; hold <= reads; hold++) {
    const page = await site.open(settings);
    try {
      await nextPass();
      const watch = watchReads(page, hold);
      try {
        await page.setPlugin(true, settings);
        if (hold === 0) {
          await nextPass();
          expect(document.querySelector(site.section)).not.toBeNull();
          reads = watch.reads();
          expect(reads).toBeGreaterThan(0);
          continue;
        }
        await Promise.race([watch.atHold, nextPass()]);
        expect(watch.reads(), `read ${hold} was never reached`).toBeGreaterThanOrEqual(hold);
        await page.setPlugin(false, settings);
        await settle(5);
      } finally {
        watch.release();
      }
      await nextPass();
      // The filed row's title may already have been updated.
      expect(page.stored().folders, `read ${hold}`).toMatchObject(site.data.folders);
      expect(filedIds(page.stored()), `read ${hold}`).toEqual(filedIds(site.data));
      await site.expectGone();
    } finally {
      await page.close();
    }
  }
}
