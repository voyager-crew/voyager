import content from '@/features/plugins/catalog/sites/gemini/selector-data/content-packaged.json';
import research from '@/features/plugins/catalog/sites/gemini/selector-data/deep-research-packaged.json';
import fork from '@/features/plugins/catalog/sites/gemini/selector-data/fork-packaged.json';

/** Content protocols and controls without independent repair evidence never travel remotely. */
export const GEMINI_PACKAGED_CONTENT = content;
export const GEMINI_PACKAGED_FORK = fork;
export const GEMINI_THOUGHTS = content['export.thoughts'] + ', [data-test-id*="thought"]';
export const GEMINI_NON_ANSWER_PANELS = [GEMINI_THOUGHTS, research['deepResearch.panel']].join(
  ', ',
);
