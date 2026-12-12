import type { SendSite } from '@/features/plugins/sends/trackUserSends';
import type { TimelineHomingSection } from '@/features/plugins/sites/sections/timelineData';

import type { CatalogTimelineHistory } from './historyLoader';

export interface CatalogTimelineConfig {
  readonly siteId: string;
  readonly siteLabel: string;
  readonly turnSelector: string;
  readonly assistantTurnSelector?: string;
  readonly thinkingBlockSelector?: string;
  /** One assistant reply each; a reply after another reply with no prompt between gets a marker. */
  readonly replySelector?: string;
  readonly conversationIdPattern?: string;
  readonly conversationIdAttribute?: string;
  readonly accountIdAttributes?: readonly string[];
  readonly turnItemSelector?: string;
  readonly scrollContainerSelector?: string;
  readonly yieldWhenSelector?: string;
  readonly position: 'left' | 'right';
  readonly pluginId: string;
  readonly coachmarkId: string;
  /** The site's send inputs; without them the timeline shows no message times. */
  readonly sendSite?: SendSite | null;
  /** The site's full list of user turns; without it the rail lists the turns it has seen. */
  readonly history?: CatalogTimelineHistory | null;
  /** How navigation reaches an unmounted turn (site.json `timeline.homing`). */
  readonly homing?: TimelineHomingSection;
}

/** Keep the existing once-per-user guide identity across every catalog site. */
export const TIMELINE_STYLE_COACHMARK_ID = 'claude-timeline-compact-style-intro-v1';
