/**
 * `project.list` & `project.open` for Gemini Web Notebooks (`/notebook/<uuid>`).
 * Reads `project-sidenav-list a[href*="/notebook/"]` (and `/notebooks/view`
 * links), and opens a notebook in-app waiting for `project-chat-window` / `.ql-editor`.
 */
import { createGeminiConversationReader } from '@/core/gemini/conversationReader';
import {
  NOTEBOOK_ID_PATTERN,
  type ProjectListResult,
  type ProjectOpenParams,
  type ProjectOpenResult,
  type ProjectSummary,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  findGeminiComposerField,
  findGeminiSidebarOpenToggle,
  isButtonClickable,
} from '../pageReaders';

const NOTEBOOK_LINK_SELECTOR = 'project-sidenav-list a[href*="/notebook/"], a[href*="/notebook/"]';
const NOTEBOOK_EXPAND_SELECTOR =
  'button[aria-label*="展开/收起“笔记本”"][aria-expanded="false"], button[aria-label*="Notebooks" i][aria-expanded="false"]';
const NOTEBOOK_EXPAND_ANY_SELECTOR =
  'button[aria-label*="展开/收起“笔记本”"], button[aria-label*="Notebooks" i]';
const NOTEBOOK_EXPAND_FALLBACK_AFTER_MS = 2_000;
const PROJECT_LIST_TIMEOUT_MS = 10_000;
const OPEN_TIMEOUT_MS = 15_000;

function extractNotebookId(href: string | null): string | null {
  if (!href) return null;
  const match = /\/notebook\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    href,
  );
  return match && NOTEBOOK_ID_PATTERN.test(match[1]) ? match[1] : null;
}

function readNotebookLinks(): { projectId: string; name: string; link: HTMLAnchorElement }[] {
  const byId = new Map<string, { projectId: string; name: string; link: HTMLAnchorElement }>();
  const sidebar = createGeminiConversationReader().sidebar() ?? document;
  for (const anchor of queryAll<HTMLAnchorElement>(sidebar, NOTEBOOK_LINK_SELECTOR)) {
    const projectId = extractNotebookId(anchor.getAttribute('href'));
    if (!projectId || byId.has(projectId)) continue;
    const rawName = normalizeForCompare(
      anchor.textContent || anchor.getAttribute('aria-label') || anchor.getAttribute('title') || '',
    );
    const name = rawName || `Notebook ${projectId.slice(0, 8)}`;
    byId.set(projectId, { projectId, name, link: anchor });
  }
  return [...byId.values()];
}

function currentNotebookId(): string | null {
  return extractNotebookId(location.pathname);
}

function isNotebookWindowReady(): boolean {
  const chatWindow = document.querySelector('project-chat-window');
  if (chatWindow && isRendered(chatWindow)) return true;
  return findGeminiComposerField() !== null;
}

export async function runGeminiProjectList({ ctx }: SiteOpContext): Promise<ProjectListResult> {
  let entries = readNotebookLinks();
  if (entries.length === 0) {
    const startedAt = ctx.now();
    let sidebarClicked = false;
    let sectionClicked = false;
    const hydrated = await ctx.waitFor(
      () => {
        const found = readNotebookLinks();
        if (found.length > 0) return found;
        if (!sidebarClicked) {
          const toggle = findGeminiSidebarOpenToggle();
          if (toggle && isButtonClickable(toggle)) {
            sidebarClicked = true;
            ctx.click(toggle);
          }
        }
        if (!sectionClicked) {
          const expandBtn =
            queryAll<HTMLButtonElement>(document, NOTEBOOK_EXPAND_SELECTOR).find(
              isButtonClickable,
            ) ??
            (ctx.now() - startedAt >= NOTEBOOK_EXPAND_FALLBACK_AFTER_MS
              ? queryAll<HTMLButtonElement>(document, NOTEBOOK_EXPAND_ANY_SELECTOR).find(
                  (btn) => btn.getAttribute('aria-expanded') !== 'true' && isButtonClickable(btn),
                )
              : undefined);
          if (expandBtn) {
            sectionClicked = true;
            ctx.click(expandBtn);
          }
        }
        return null;
      },
      { timeoutMs: budgetRemaining(ctx, PROJECT_LIST_TIMEOUT_MS), recheckMs: 500 },
    );
    if (hydrated) entries = hydrated;
  }
  const projects: ProjectSummary[] = entries.map(({ projectId, name }) => ({ projectId, name }));
  return {
    projects,
    evidence: {
      count: projects.length,
      route: location.pathname,
    },
  };
}

export async function runGeminiProjectOpen(
  { ctx }: SiteOpContext,
  params: ProjectOpenParams,
): Promise<ProjectOpenResult> {
  const { projectId, view } = params;
  if (!NOTEBOOK_ID_PATTERN.test(projectId)) {
    ctx.fail('bad-request', 'Gemini projects require a valid notebook UUID.', { projectId });
  }

  const targetPath = `/notebook/${projectId}`;
  let via: 'already' | 'link' | 'history' = 'already';

  if (currentNotebookId() !== projectId) {
    const listed = readNotebookLinks().find((entry) => entry.projectId === projectId);
    if (listed && isRendered(listed.link)) {
      const linkPath = listed.link.getAttribute('href')?.split(/[?#]/)[0] || targetPath;
      ctx.allowRoute(linkPath);
      ctx.click(listed.link);
      via = 'link';
    } else {
      ctx.allowRoute(targetPath);
      ctx.guard();
      history.pushState(history.state, '', targetPath);
      ctx.dispatch(window, new PopStateEvent('popstate', { state: history.state }));
      via = 'history';
    }
    const arrived = await ctx.waitFor(() => (currentNotebookId() === projectId ? true : null), {
      timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
    });
    if (!arrived) {
      ctx.fail('unverified', 'The tab did not navigate to the Gemini notebook.', {
        via,
        route: location.pathname,
      });
    }
    ctx.allowRoute(location.pathname);
  }

  const ready = await ctx.waitFor(() => (isNotebookWindowReady() ? true : null), {
    timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
  });
  if (!ready) {
    ctx.fail('selector-missing', 'The Gemini notebook chat window did not appear.', {
      projectId,
      via,
    });
  }

  const heading = document.querySelector(
    'project-chat-window h1, project-chat-window [data-test-id="notebook-title"], .notebook-title',
  );
  const listedName = readNotebookLinks().find((e) => e.projectId === projectId)?.name ?? null;
  const titleText = normalizeForCompare(heading?.textContent ?? '');
  const name = titleText || listedName;

  return {
    projectId,
    url: location.href,
    view,
    name,
    evidence: { via, route: location.pathname },
  };
}
