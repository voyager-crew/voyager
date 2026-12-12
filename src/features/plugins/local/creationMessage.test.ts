import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { TranslationKey } from '@/utils/translations';

import { EFFECTIVE_PLUGIN_ENGINE_VERSION } from '../verbs/contracts';
import { renderCreatePages } from './authoring/createPages';
import { inlinesCreatePage } from './authoring/inlineCreatePage';
import { WRITE_PLUGIN_SKILL_URL, createPageFile, createPageUrl } from './authoring/skillLink';
import { MAX_PLUGIN_REQUEST_CHARS, authoringSites } from './authoringSites';
import { isCreationChatText } from './creation/creationMarker';
import { buildCreationFixMessage } from './creation/fixMessage';
import { classifyReplyBlock } from './creation/replyBlock';
import { PLUGIN_CHECK_COMMAND, buildAgentHandoff, buildCreationMessage } from './creationMessage';

const LOCALES_DIR = join(process.cwd(), 'src/locales');
const locales = readdirSync(LOCALES_DIR).map((locale) => {
  const messages = JSON.parse(
    readFileSync(join(LOCALES_DIR, locale, 'messages.json'), 'utf8'),
  ) as Record<string, { message: string }>;
  const t = (key: TranslationKey) => messages[key]?.message ?? key;
  return [locale, t] as const;
});
const english = locales.find(([locale]) => locale === 'en')![1];
const sites = authoringSites();
const claude = sites.find((site) => site.id === 'claude')!;
const gemini = sites.find((site) => site.id === 'gemini')!;
const linkedSites = sites.filter((site) => !inlinesCreatePage(site.id));

// Text a template engine would treat as a placeholder or a replacement pattern.
const TRICKY_REQUEST = 'Show {engine} and $& in a badge on {site}';

// The create page writes name and description in the language the message names.
const UI_LANGUAGE: Readonly<Record<string, string>> = {
  en: 'English',
  zh: '简体中文',
  zh_TW: '繁體中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'français',
  es: 'español',
  pt: 'português',
  ru: 'русском',
  ar: 'بالعربية',
};

describe('creation message', () => {
  it.each(locales)(
    'keeps the link template and literal request for each site in %s',
    (locale, t) => {
      expect(UI_LANGUAGE[locale], `add ${locale} to UI_LANGUAGE`).toBeDefined();
      const template = t('createModeChatMessage');
      expect(template).toContain('json');
      expect(template.split('\n\n')[0]).toContain(UI_LANGUAGE[locale]);
      expect(template.endsWith('\n{request}')).toBe(true);
      for (const site of linkedSites) {
        const message = buildCreationMessage(`  ${TRICKY_REQUEST}\n`, site, t);
        const expected = template
          .replaceAll('{pageUrl}', createPageUrl(site.id))
          .replaceAll('{site}', site.label)
          .replaceAll('{engine}', EFFECTIVE_PLUGIN_ENGINE_VERSION)
          .replaceAll('{request}', () => TRICKY_REQUEST);
        expect(message, site.id).toBe(expected);
        const wrapper = message.slice(0, -TRICKY_REQUEST.length);
        expect(wrapper, site.id).toContain(createPageUrl(site.id));
        expect(wrapper, site.id).toContain(site.label);
        expect(wrapper, site.id).toContain(EFFECTIVE_PLUGIN_ENGINE_VERSION);
        expect(wrapper, site.id).not.toMatch(/\{\w+\}/);
        expect(wrapper.length, site.id).toBeLessThan(500);
      }
    },
  );

  it('keeps no more of the request than the composer field accepts', () => {
    const request = 'x'.repeat(MAX_PLUGIN_REQUEST_CHARS + 50);
    const message = buildCreationMessage(request, claude, english);
    expect(message).toContain('x'.repeat(MAX_PLUGIN_REQUEST_CHARS));
    expect(message).not.toContain('x'.repeat(MAX_PLUGIN_REQUEST_CHARS + 1));
  });
});

describe('creation message on a site whose AI cannot open links', () => {
  // The page as rendered now; `createPages.test.ts` checks the published copy matches it.
  const page = renderCreatePages(sites).get(createPageFile(gemini.id))!;
  const request = `${TRICKY_REQUEST} and {page} and {request}`;

  it('is Gemini, and only Gemini', () => {
    expect(sites.filter((site) => inlinesCreatePage(site.id)).map((site) => site.id)).toEqual([
      'gemini',
    ]);
  });

  it.each(locales)(
    'carries the published page, then the request verbatim and last, in %s',
    (locale, t) => {
      const message = buildCreationMessage(`  ${request}\n`, gemini, t);
      expect(message.endsWith(`\n${request}`)).toBe(true);
      const wrapper = message.slice(0, -request.length);
      expect(wrapper.split(page)).toHaveLength(2);
      const [intro, outro] = wrapper.split(page);
      expect(intro).toContain(EFFECTIVE_PLUGIN_ENGINE_VERSION);
      expect(intro).toContain('json');
      expect(intro).toContain(gemini.label);
      expect(intro.split('\n\n')[0]).toContain(UI_LANGUAGE[locale]);
      expect(intro).toContain(createPageUrl(gemini.id));
      expect(`${intro}${outro}`).not.toMatch(/\{\w+\}/);
      expect(outro.length).toBeLessThan(100);
      expect(isCreationChatText(message)).toBe(true);
    },
  );
});

describe('the page outline in a creation message', () => {
  const outline = 'Site: Gemini. Path: /app/*\n- userTurn: 2';

  it.each(locales)('comes first in %s, so the request stays last', (_locale, t) => {
    for (const site of sites) {
      const message = buildCreationMessage('Round my messages', site, t, outline);
      expect(message.startsWith(`${t('createModePageOutlineIntro')}\n\n${outline}\n\n`)).toBe(true);
      expect(message.endsWith('Round my messages')).toBe(true);
      expect(isCreationChatText(message)).toBe(true);
    }
  });
});

describe('text Voyager places in a composer', () => {
  // ChatGPT's composer turns ``` into a code box that swallows the rest of the message.
  it.each(locales)('holds no triple backtick in %s', (_locale, t) => {
    for (const site of sites) {
      expect(buildCreationMessage(TRICKY_REQUEST, site, t), site.id).not.toContain('```');
    }
    expect(t('createModeFixIntro')).not.toContain('```');
    expect(t('createModePageOutlineIntro')).not.toContain('```');
  });

  it.each(locales)('holds no triple backtick in the fix request in %s', (_locale, t) => {
    const invented = JSON.stringify({ name: 'Wide chat', target: 'gemini', css: '.a{}' });
    const verdict = classifyReplyBlock(invented, {});
    if (verdict.kind !== 'rejected') throw new Error('fixture must be refused');
    expect(buildCreationFixMessage(verdict.issues, t('createModeFixIntro'))).not.toContain('```');
  });
});

describe('agent handoff', () => {
  it.each(locales)(
    'names the site, skill, engine, check and files to hand back in %s',
    (_locale, t) => {
      const handoff = buildAgentHandoff(TRICKY_REQUEST, claude, t);
      expect(handoff.endsWith(`\n${TRICKY_REQUEST}`)).toBe(true);
      expect(handoff).toContain(claude.label);
      expect(handoff).toContain(WRITE_PLUGIN_SKILL_URL);
      expect(handoff).toContain(EFFECTIVE_PLUGIN_ENGINE_VERSION);
      expect(handoff).toContain(`\`${PLUGIN_CHECK_COMMAND}\``);
      expect(handoff).toContain('plugin.json');
      expect(handoff).toContain('style.css');
      expect(handoff).toContain(t('localPluginsImportFiles'));
    },
  );
});
