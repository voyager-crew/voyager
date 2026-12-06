import { StorageKeys } from '@/core/types/common';
import { applyRTLClass } from '@/core/utils/rtl';

import type { TimelineView } from './TimelineView';
import type { TimelineSettings, TimelineSettingField } from './timelineSettings';
import type { TimelinePositionData } from './types';

export function applyInitialTimelineView(
  view: TimelineView,
  settings: TimelineSettings,
  stored: Record<string, unknown>,
  key: (field: TimelineSettingField) => string,
): void {
  view.timelineStyle = settings.style;
  view.hideContainer = settings.hideContainer;
  view.placement.restoreWidth(stored[key('BarWidth')]);
  view.applyContainerVisibility();
  view.applyTimelineStyle();
  view.toggleDraggable(settings.draggable);
  view.previewPanel?.setPinned(settings.previewPinned);
  view.rtl = applyRTLClass(stored[StorageKeys.LANGUAGE] as string | null | undefined);
  view.placement.restorePosition(stored[key('Position')] as TimelinePositionData | undefined);
  view.updateRulerDirection();
  view.previewPanel?.reposition();
}
