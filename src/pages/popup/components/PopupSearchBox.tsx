import React, { useRef } from 'react';

import { Search, X } from 'lucide-react';

import type { TranslationKey } from '@/utils/translations';

import { Input } from '../../../components/ui/input';

export interface PopupSearchBoxProps {
  query: string;
  onChange: (query: string) => void;
  dir?: 'rtl';
  t: (key: TranslationKey) => string;
}

export function PopupSearchBox({ query, onChange, dir, t }: PopupSearchBoxProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="relative" dir={dir}>
      <Search
        className="text-muted-foreground pointer-events-none absolute start-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2"
        aria-hidden="true"
      />
      <Input
        ref={inputRef}
        type="search"
        size="lg"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('popupSettingsSearchExamples')}
        aria-label={t('popupSettingsSearchPlaceholder')}
        className={`bg-card h-10 w-full ps-10 [&::-webkit-search-cancel-button]:hidden ${query ? 'pe-10' : 'pe-3'}`}
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute end-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
          aria-label={t('popupSettingsSearchClear')}
          title={t('popupSettingsSearchClear')}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
