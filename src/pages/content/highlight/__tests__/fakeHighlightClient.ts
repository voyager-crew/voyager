import type {
  HighlightAccountScope,
  HighlightCreateInput,
  HighlightRecordV1,
  HighlightUpdatePatch,
} from '@/core/types/highlight';
import { timelineAnnotations } from '@/features/timeline/timelineAnnotations';

import { HighlightClient } from '../client';
import { makeRecord } from './fixtures';

/** What highlight has handed the timeline to draw. */
export const published = () =>
  timelineAnnotations
    .snapshot()
    .filter(({ source }) => source === 'highlight')
    .map(({ annotation }) => annotation);

export class FakeHighlightClient extends HighlightClient {
  readonly listScopes: HighlightAccountScope[] = [];
  readonly createScopes: HighlightAccountScope[] = [];

  constructor(private listed: HighlightRecordV1[]) {
    super();
  }

  override async list(
    _scope: HighlightAccountScope,
    _conversationId: string,
  ): Promise<HighlightRecordV1[]> {
    this.listScopes.push(_scope);
    return this.listed;
  }

  override async create(
    _scope: HighlightAccountScope,
    input: HighlightCreateInput,
  ): Promise<HighlightRecordV1> {
    this.createScopes.push(_scope);
    const record = makeRecord(input.anchor, {
      conversationId: input.conversationId,
      conversationUrl: input.conversationUrl,
      conversationTitle: input.conversationTitle,
      turnId: input.turnId,
      role: input.role,
      color: input.color ?? 'yellow',
    });
    this.listed = [...this.listed, record];
    return record;
  }

  override async update(
    _scope: HighlightAccountScope,
    _conversationId: string,
    id: string,
    patch: HighlightUpdatePatch,
  ): Promise<HighlightRecordV1> {
    const current = this.listed.find((record) => record.id === id);
    if (!current) throw new Error('missing record');
    const updated = {
      ...current,
      ...patch,
      conversationTitle:
        patch.conversationTitle === null
          ? undefined
          : (patch.conversationTitle ?? current.conversationTitle),
      note: patch.note === null ? undefined : (patch.note ?? current.note),
    };
    this.listed = this.listed.map((record) => (record.id === id ? updated : record));
    return updated;
  }

  override async delete(
    _scope: HighlightAccountScope,
    _conversationId: string,
    id: string,
  ): Promise<void> {
    this.listed = this.listed.filter((record) => record.id !== id);
  }
}
