import { globSync } from 'node:fs';
import { sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import { relatedSources, testsReadingPublicScripts, vitestArguments } from './test-changed.mjs';

describe('test:changed', () => {
  it('selects the tests that read a changed public script from disk', () => {
    expect(testsReadingPublicScripts([`public/${'usage'}-observer.js`])).toContain(
      'src/pages/content/usageStatus/__tests__/usageObserver.test.ts',
    );
  });

  it('selects nothing for changes outside public scripts', () => {
    expect(testsReadingPublicScripts(['src/core/utils/version.ts', 'public/x.css'])).toEqual([]);
  });

  it('replaces a changed stylesheet with the modules that read it', () => {
    const related = relatedSources(['src/features/timeline/timeline.css']);

    // Names the file in a helper call, reads it through a script, or lists the whole tree.
    expect(related).toContain('src/features/timeline/__tests__/TimelineView.test.ts');
    expect(related).toContain('scripts/lib/contentStyle.ts');
    expect(related).toContain('src/tests/safariRegexSupport.test.ts');
    expect(related).not.toContain('src/features/plugins/catalog/sites/bundledPlugins.ts');
    // Vitest would answer the stylesheet itself with the whole suite.
    expect(related).not.toContain('src/features/timeline/timeline.css');
  });

  it('follows a plugin stylesheet through the glob that loads it', () => {
    const [stylesheet] = globSync('src/features/plugins/catalog/sites/*/plugins/*/*.css');
    expect(relatedSources([stylesheet.replaceAll(sep, '/')])).toContain(
      'src/features/plugins/catalog/sites/bundledPlugins.ts',
    );
  });

  it('replaces a changed locale file with the modules that load translations', () => {
    const related = relatedSources(['src/locales/fr/messages.json']);
    expect(related).toContain('src/utils/translations.ts');
    expect(related).toContain('src/pages/background/allTranslations.ts');
    expect(related).not.toContain('src/locales/fr/messages.json');
  });

  it('hands every other change to Vitest as it is', () => {
    const changed = ['src/core/utils/version.ts', 'vitest.config.ts', 'README.md'];
    expect(relatedSources(changed)).toEqual(changed);
  });

  it('runs everything when the file list would not fit a Windows command line', () => {
    expect(vitestArguments(['a.ts'])).toEqual(['related', '--run', 'a.ts']);
    expect(vitestArguments(Array(1_000).fill('src/core/utils/a-long-file-name.ts'))).toEqual([
      'run',
    ]);
  });
});
