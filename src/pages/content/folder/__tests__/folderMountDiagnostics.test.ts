import { afterEach, describe, expect, it } from 'vitest';

import {
  collectSiteCheckDiagnostics,
  resetSiteCheckDiagnosticsForTest,
} from '@/core/services/siteCheckDiagnostics';

import { startFolderMountDiagnostics } from '../folderMountDiagnostics';
import { mountReactGeminiSidebar } from './reactSidebarFixture';

afterEach(() => {
  document.body.innerHTML = '';
  resetSiteCheckDiagnosticsForTest();
});

describe('gemini-folders diagnostics (#1113)', () => {
  it('reports counts, sources and shapes without ids, text or links', () => {
    const { ids } = mountReactGeminiSidebar({ rows: 4 });
    startFolderMountDiagnostics({ status: () => 'inline-derived', floatingChosen: () => false });
    const [section] = collectSiteCheckDiagnostics();
    expect(section.name).toBe('gemini-folders');
    const rows = Object.fromEntries(section.rows.map((row) => [row.key, row.value]));
    expect(rows['mount status']).toBe('inline-derived');
    expect(rows['derived verdict']).toBe('mountable');
    expect(rows['rows total']).toBe('4');
    expect(rows['rows visible']).toBe('4');
    expect(rows['row id sources']).toBe('data-conversation-id ×4');
    expect(rows['data-conversation-id shapes']).toBe('other(len 18: lower+digit+_) ×4');
    expect(rows['href id shapes']).toBe('hex16 ×4');
    expect(rows['headings above list']).toBe('1');
    const dump = JSON.stringify(section);
    for (const id of ids) {
      expect(dump).not.toContain(id);
      expect(dump).not.toContain(id.replace(/^0+/, ''));
    }
    expect(dump).not.toMatch(/Secret|New chat|Chats|\/app/);
    expect(section.structure?.some((line) => line.includes('bard-sidenav'))).toBe(true);
    expect(section.structure?.some((line) => line.includes('[data-conversation-id]'))).toBe(true);
    expect(dump).not.toMatch(/x78zum5|xjp7ctv/);
  });

  it('says why the folders float', () => {
    mountReactGeminiSidebar({ rows: 1 });
    startFolderMountDiagnostics({ status: () => 'floating', floatingChosen: () => false });
    const [section] = collectSiteCheckDiagnostics();
    const rows = Object.fromEntries(section.rows.map((row) => [row.key, row.value]));
    expect(rows['not inline because']).toBe('single-row');
  });
});
