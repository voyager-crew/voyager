import { isRecord } from '@/core/utils/record';

export type MarkerLevel = 1 | 2 | 3;

export interface TimelineHierarchyConversationData {
  conversationUrl: string;
  levels: Record<string, MarkerLevel>;
  collapsed: string[];
  updatedAt: number;
}

export interface TimelineHierarchyData {
  conversations: Record<string, TimelineHierarchyConversationData>;
}

export const EMPTY_TIMELINE_HIERARCHY_DATA: TimelineHierarchyData = {
  conversations: {},
};

export function getLegacyTimelineLevelsStorageKey(conversationId: string): string {
  return `geminiTimelineLevels:${conversationId}`;
}

export function getLegacyTimelineCollapsedStorageKey(conversationId: string): string {
  return `geminiTimelineCollapsed:${conversationId}`;
}

function isMarkerLevelValue(value: unknown): value is MarkerLevel {
  return value === 1 || value === 2 || value === 3;
}

function normalizeLevels(value: unknown): Record<string, MarkerLevel> {
  if (typeof value !== 'object' || value === null) return {};

  const levels: Record<string, MarkerLevel> = {};
  for (const [turnId, level] of Object.entries(value)) {
    if (isMarkerLevelValue(level)) {
      levels[turnId] = level;
    }
  }
  return levels;
}

function normalizeCollapsed(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => String(item)).filter(Boolean)));
}

export function normalizeTimelineHierarchyConversationData(
  value: unknown,
): TimelineHierarchyConversationData | null {
  if (!isRecord(value)) return null;

  const levels = normalizeLevels(value.levels);
  const collapsed = normalizeCollapsed(value.collapsed);
  const updatedAt =
    typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) && value.updatedAt >= 0
      ? value.updatedAt
      : 0;

  if (Object.keys(levels).length === 0 && collapsed.length === 0) {
    return null;
  }

  return {
    conversationUrl: typeof value.conversationUrl === 'string' ? value.conversationUrl : '',
    levels,
    collapsed,
    updatedAt,
  };
}

export function normalizeTimelineHierarchyData(value: unknown): TimelineHierarchyData {
  if (!isRecord(value) || typeof value.conversations !== 'object' || value.conversations === null) {
    return EMPTY_TIMELINE_HIERARCHY_DATA;
  }

  const conversations: Record<string, TimelineHierarchyConversationData> = {};
  for (const [conversationId, conversationData] of Object.entries(value.conversations)) {
    const normalized = normalizeTimelineHierarchyConversationData(conversationData);
    if (normalized) {
      conversations[conversationId] = normalized;
    }
  }

  return { conversations };
}

export function isTimelineHierarchyData(value: unknown): value is TimelineHierarchyData {
  const normalized = normalizeTimelineHierarchyData(value);
  if (!isRecord(value) || typeof value.conversations !== 'object' || value.conversations === null)
    return false;

  return Object.keys(normalized.conversations).length === Object.keys(value.conversations).length;
}
