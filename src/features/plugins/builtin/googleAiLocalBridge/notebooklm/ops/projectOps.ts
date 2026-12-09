/**
 * `project.list`, `project.create`, and `project.open` for NotebookLM (`notebook.google.com`).
 */
import {
  NOTEBOOK_ID_PATTERN,
  type ProjectCreateParams,
  type ProjectCreateResult,
  type ProjectListResult,
  type ProjectOpenParams,
  type ProjectOpenResult,
  type ProjectSummary,
} from '@/features/bridge/protocol';

import { isRendered, normalizeForCompare, queryAll } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { cleanTextWithoutIcons } from '../../shared/siteHelpers';
import {
  findNewNotebookButton,
  findNotebookLmComposerField,
  isNotebookUuid,
  readNotebookLmId,
} from '../pageReaders';

const PROJECT_LIST_TIMEOUT_MS = 6_000;
const OPEN_TIMEOUT_MS = 15_000;

interface NotebookEntry {
  readonly projectId: string;
  readonly name: string;
  readonly trigger: HTMLElement;
}

function extractNotebookUuid(raw: string | null): string | null {
  if (!raw) return null;
  const match =
    /\/notebook\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(raw) ??
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(raw.trim());
  return match && NOTEBOOK_ID_PATTERN.test(match[1]) ? match[1] : null;
}

function extractCardTitle(el: HTMLElement): string {
  const titleEl = el.querySelector('.project-button-title, .notebook-title, h3, h4') ?? el;
  const clone = titleEl.cloneNode(true) as Element;
  for (const btn of clone.querySelectorAll('button, [role="button"]')) {
    btn.remove();
  }
  return (
    cleanTextWithoutIcons(clone) ||
    normalizeForCompare(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '')
  );
}

function readNotebookEntries(): NotebookEntry[] {
  const byId = new Map<string, NotebookEntry>();
  for (const el of queryAll<HTMLElement>(
    document,
    'project-grid project-button, a[href*="/notebook/"], project-button, [data-notebook-id]',
  )) {
    const anchor = el.matches('a') ? el : el.querySelector('a[href*="/notebook/"]');
    const id =
      extractNotebookUuid(el.getAttribute('data-notebook-id')) ??
      extractNotebookUuid(el.getAttribute('href')) ??
      extractNotebookUuid(anchor?.getAttribute('href') ?? null) ??
      extractNotebookUuid(el.id || null);
    if (!id || byId.has(id)) continue;
    const name = extractCardTitle(el) || `Notebook ${id.slice(0, 8)}`;
    byId.set(id, { projectId: id, name, trigger: (anchor as HTMLElement | null) ?? el });
  }
  return [...byId.values()];
}

export async function runNotebookLmProjectList({ ctx }: SiteOpContext): Promise<ProjectListResult> {
  let entries = readNotebookEntries();
  if (entries.length === 0) {
    const hydrated = await ctx.waitFor(
      () => {
        const found = readNotebookEntries();
        return found.length > 0 ? found : null;
      },
      { timeoutMs: budgetRemaining(ctx, PROJECT_LIST_TIMEOUT_MS) },
    );
    if (hydrated) entries = hydrated;
  }
  const projects: ProjectSummary[] = entries.map(({ projectId, name }) => ({ projectId, name }));
  return {
    projects,
    evidence: { count: projects.length, route: location.pathname },
  };
}

export async function runNotebookLmProjectCreate(
  { ctx }: SiteOpContext,
  params: ProjectCreateParams,
): Promise<ProjectCreateResult> {
  const newBtn = findNewNotebookButton();
  if (!newBtn) {
    return ctx.fail('selector-missing', 'NotebookLM "New notebook" button was not found.');
  }

  ctx.allowRoute('/notebook/');
  ctx.click(newBtn);

  const projectId = await ctx.waitFor(
    () => {
      const id = readNotebookLmId();
      if (id) ctx.allowRoute(location.pathname);
      return id && isNotebookUuid(id) && findNotebookLmComposerField() ? id : null;
    },
    { timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS) },
  );
  if (!projectId) {
    return ctx.fail('unverified', 'NotebookLM did not create a new notebook workspace.', {
      route: location.pathname,
    });
  }

  const titleInput = queryAll<HTMLInputElement>(
    document,
    'input.notebook-title, input[aria-label*="title" i], input[aria-label*="标题"]',
  ).find(isRendered);
  let finalName = params.name;
  if (titleInput && params.name) {
    ctx.guard();
    titleInput.value = params.name;
    ctx.dispatch(titleInput, new Event('input', { bubbles: true }));
    ctx.dispatch(titleInput, new Event('change', { bubbles: true }));
  } else {
    const heading = document.querySelector('h1, .notebook-title, [data-test-id="notebook-title"]');
    finalName =
      normalizeForCompare(heading?.textContent ?? '') ||
      params.name ||
      `Notebook ${projectId.slice(0, 8)}`;
  }

  return {
    projectId,
    name: finalName,
    url: location.href,
    evidence: { route: location.pathname, renamed: Boolean(titleInput) },
  };
}

export async function runNotebookLmProjectOpen(
  { ctx }: SiteOpContext,
  params: ProjectOpenParams,
): Promise<ProjectOpenResult> {
  const { projectId, view } = params;
  if (!isNotebookUuid(projectId)) {
    ctx.fail('bad-request', 'NotebookLM projects require a valid notebook UUID.', { projectId });
  }

  const targetPath = `/notebook/${projectId}`;
  let via: 'already' | 'link' | 'history' = 'already';

  if (readNotebookLmId() !== projectId) {
    const listed = readNotebookEntries().find((e) => e.projectId === projectId);
    if (listed && isRendered(listed.trigger)) {
      ctx.allowRoute(targetPath);
      ctx.click(listed.trigger);
      via = 'link';
    } else {
      ctx.allowRoute(targetPath);
      ctx.guard();
      history.pushState(history.state, '', targetPath);
      ctx.dispatch(window, new PopStateEvent('popstate', { state: history.state }));
      via = 'history';
    }
    const arrived = await ctx.waitFor(() => (readNotebookLmId() === projectId ? true : null), {
      timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
    });
    if (!arrived) {
      ctx.fail('unverified', 'The tab did not navigate to the NotebookLM notebook.', {
        via,
        route: location.pathname,
      });
    }
    ctx.allowRoute(location.pathname);
  }

  const ready = await ctx.waitFor(() => (findNotebookLmComposerField() ? true : null), {
    timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
  });
  if (!ready) {
    ctx.fail('selector-missing', 'The NotebookLM query box did not appear.', { projectId, via });
  }

  const heading = document.querySelector('h1, .notebook-title, [data-test-id="notebook-title"]');
  const listedName = readNotebookEntries().find((e) => e.projectId === projectId)?.name ?? null;
  const name = normalizeForCompare(heading?.textContent ?? '') || listedName;

  return {
    projectId,
    url: location.href,
    view,
    name,
    evidence: { via, route: location.pathname },
  };
}
