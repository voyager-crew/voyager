import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { PLATFORM_LOGOS } from '@/core/icons/platformLogos';

import { NOTE_LOCALES, NOTE_SECTION_HEADERS, compareVersions, noteBody } from '../noteSections';
import { SHORTCUT_MARKER } from '../shortcutMarks';
import { CHOICE_MARKER, SWITCH_MARKER } from '../switchTargets';

/**
 * Every language of a note says the same thing: the same sections, the same
 * entries in each, and in each entry the same markers and screenshots as `en`.
 * A translation that drops an entry, a `:switch:` or an image is caught here
 * instead of by the reader of that language. Notes before 2.1.1 used other
 * headers and are left as shipped.
 */
const notesDir = resolve(__dirname, '../notes');
const FIRST_CHECKED = '2.1.1';

const MARKERS = [
  new RegExp(`:(?:${Object.keys(PLATFORM_LOGOS).join('|')}):`, 'g'),
  SHORTCUT_MARKER,
  SWITCH_MARKER,
  CHOICE_MARKER,
].map((marker) => new RegExp(marker.source, 'g'));
const IMAGE = /!\[[^\]]*\]\(([^)\s]+)\)/g;

interface Section {
  header: number;
  /** One fingerprint per entry: its markers, then its image file names. */
  entries: string[];
}

function fingerprint(entry: string): string {
  const prose = entry.replace(/`[^`\n]*`/g, '');
  const markers = MARKERS.flatMap((marker) => [...prose.matchAll(marker)].map((m) => m[0]));
  const images = [...prose.matchAll(IMAGE)].map((m) => m[1].split('/').pop());
  return `markers [${markers.sort().join(' ')}] images [${images.join(' ')}]`;
}

function shape(version: string, locale: (typeof NOTE_LOCALES)[number]): Section[] {
  const headers: readonly string[] = NOTE_SECTION_HEADERS[locale];
  const body = noteBody(readFileSync(resolve(notesDir, version, `${locale}.md`), 'utf8'));
  const sections: Section[] = [];
  let entry: string[] | null = null;
  const closeEntry = () => {
    if (entry) sections.at(-1)!.entries.push(fingerprint(entry.join('\n')));
    entry = null;
  };
  for (const line of body.split('\n')) {
    const heading = line.match(/^#{1,6} (.+)$/);
    if (heading) {
      closeEntry();
      const header = headers.indexOf(heading[1].trim());
      // An unknown header fails the comparison with its name in the message.
      sections.push({ header: header === -1 ? Number.NaN : header, entries: [] });
      if (header === -1) sections.at(-1)!.entries.push(`unknown header "${heading[1]}"`);
    } else if (line.startsWith('- ') && sections.length) {
      closeEntry();
      entry = [line];
    } else if (entry) {
      entry.push(line);
    }
  }
  closeEntry();
  return sections;
}

const checked = readdirSync(notesDir, { withFileTypes: true })
  .filter((dirent) => dirent.isDirectory() && /^\d+\.\d+\.\d+$/.test(dirent.name))
  .map((dirent) => dirent.name)
  .filter((version) => compareVersions(version, FIRST_CHECKED) >= 0)
  .sort(compareVersions);

describe('release note languages', () => {
  it('checks at least the notes since 2.1.1', () => {
    expect(checked).toContain(FIRST_CHECKED);
  });

  it.each(checked)('%s: every language matches en', (version) => {
    const en = shape(version, 'en');
    expect(en.length).toBeGreaterThan(0);
    for (const locale of NOTE_LOCALES) {
      expect({ locale, sections: shape(version, locale) }).toEqual({ locale, sections: en });
    }
  });
});
