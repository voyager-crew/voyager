import React from 'react';

import { FlaskConical } from 'lucide-react';

/** The "experiment" glyph shown beside settings that are still experimental. */
export function ExperimentalBadge({ title }: { title: string }) {
  return (
    <span
      className="inline-flex cursor-help items-center opacity-55 transition-opacity hover:opacity-100"
      title={title}
    >
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}
