/**
 * `project.list`, `project.create`, and `project.open` for Google Flow (`flow.google.com`).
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
import { cleanTextWithoutIcons, setFieldValue } from '../../shared/siteHelpers';
import {
  findFlowChangelogDialog,
  findFlowComposerField,
  findFlowNewProjectButton,
  findFlowProjectsTab,
  isFlowProjectUuid,
  readFlowProjectId,
} from '../pageReaders';
import { dismissFlowChangelogIfPresent } from './conversationReady';

const PROJECT_LINK_SELECTOR = 'flow-projects-grid a[href^="/project/"], a[href*="/project/"]';
const GENERIC_PROJECT_LABEL_RE = /^(?:打开项目|open\s*project)$/i;
const PROJECT_LIST_TIMEOUT_MS = 6_000;
const OPEN_TIMEOUT_MS = 15_000;
const PROJECTS_TAB_TIMEOUT_MS = 8_000;

/**
 * Switches the redesigned home to its "Projects" tab, where the project grid and
 * "New project" live. A no-op on the old projects page, which shows them directly.
 */
function showFlowProjectsTab(ctx: SiteOpContext['ctx']): boolean {
  const tab = findFlowProjectsTab();
  if (!tab || tab.getAttribute('aria-selected') === 'true') return false;
  ctx.click(tab);
  return true;
}

function extractUuid(href: string | null): string | null {
  if (!href) return null;
  const match = /\/project\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    href,
  );
  return match && NOTEBOOK_ID_PATTERN.test(match[1]) ? match[1] : null;
}

function cleanElementTextExcludingButtons(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  for (const btn of clone.querySelectorAll('button, [role="button"]')) {
    btn.remove();
  }
  return cleanTextWithoutIcons(clone);
}

function readFlowProjectLinks(): { projectId: string; name: string; link: HTMLAnchorElement }[] {
  const byId = new Map<string, { projectId: string; name: string; link: HTMLAnchorElement }>();
  for (const anchor of queryAll<HTMLAnchorElement>(document, PROJECT_LINK_SELECTOR)) {
    const projectId = extractUuid(anchor.getAttribute('href'));
    if (!projectId || byId.has(projectId)) continue;
    const anchorText = cleanTextWithoutIcons(anchor);
    const ariaOrTitle = [anchor.getAttribute('aria-label'), anchor.getAttribute('title')]
      .map((v) => normalizeForCompare(v ?? ''))
      .find((v) => v && !GENERIC_PROJECT_LABEL_RE.test(v));
    const direct =
      (anchorText && !GENERIC_PROJECT_LABEL_RE.test(anchorText) ? anchorText : '') ||
      ariaOrTitle ||
      '';
    const parent = anchor.parentElement;
    const fromParent =
      !direct && parent && parent.querySelectorAll('a[href*="/project/"]').length === 1
        ? cleanElementTextExcludingButtons(parent)
        : '';
    byId.set(projectId, {
      projectId,
      name: direct || fromParent || `Flow Project ${projectId.slice(0, 8)}`,
      link: anchor,
    });
  }
  return [...byId.values()];
}

function readProjectHeading(): string {
  const heading = document.querySelector('h1, [data-test-id="project-title"], .project-title');
  return normalizeForCompare(heading?.textContent ?? '');
}

export async function runFlowProjectList({ ctx }: SiteOpContext): Promise<ProjectListResult> {
  let entries = readFlowProjectLinks();
  if (entries.length === 0) {
    const hydrated = await ctx.waitFor(
      () => {
        const found = readFlowProjectLinks();
        if (found.length > 0) return found;
        showFlowProjectsTab(ctx);
        return null;
      },
      { timeoutMs: budgetRemaining(ctx, PROJECT_LIST_TIMEOUT_MS) },
    );
    if (hydrated) entries = hydrated;
  }
  const projects: ProjectSummary[] = entries.map(({ projectId, name }) => ({
    projectId,
    name,
  }));
  return {
    projects,
    evidence: { count: projects.length, route: location.pathname },
  };
}

export async function runFlowProjectCreate(
  { ctx }: SiteOpContext,
  params: ProjectCreateParams,
): Promise<ProjectCreateResult> {
  await dismissFlowChangelogIfPresent(ctx);
  // The home's tabs can render after its composer, so keep looking for either.
  let sawProjectsTab = false;
  const newBtn = await ctx.waitFor(
    () => {
      const btn = findFlowNewProjectButton();
      if (btn) return btn;
      if (findFlowProjectsTab()) sawProjectsTab = true;
      showFlowProjectsTab(ctx);
      return null;
    },
    { timeoutMs: budgetRemaining(ctx, PROJECTS_TAB_TIMEOUT_MS) },
  );
  if (!newBtn) {
    return ctx.fail('selector-missing', 'Google Flow "New project" button was not found.', {
      route: location.pathname,
      sawProjectsTab,
    });
  }

  ctx.allowRoute('/project/');
  ctx.click(newBtn);

  // A new project can open under a "What's new" dialog that hides the composer.
  const inProject = () => {
    const id = readFlowProjectId();
    if (id) ctx.allowRoute(location.pathname);
    return id && isFlowProjectUuid(id) ? id : null;
  };
  const arrived = await ctx.waitFor(
    () => (inProject() && (findFlowComposerField() || findFlowChangelogDialog()) ? true : null),
    { timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS) },
  );
  if (arrived) await dismissFlowChangelogIfPresent(ctx);
  const projectId = await ctx.waitFor(() => (findFlowComposerField() ? inProject() : null), {
    timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
  });
  if (!projectId) {
    return ctx.fail('unverified', 'Google Flow did not create a new project workspace.', {
      route: location.pathname,
    });
  }

  const titleInput = queryAll<HTMLInputElement>(
    document,
    'input[aria-label*="project" i], input[aria-label*="项目"], input.project-title',
  ).find(isRendered);
  let finalName = params.name;
  if (titleInput && params.name) {
    setFieldValue(ctx, titleInput, params.name);
  } else {
    finalName = readProjectHeading() || params.name || `Flow ${projectId.slice(0, 8)}`;
  }

  return {
    projectId,
    name: finalName,
    url: location.href,
    evidence: { route: location.pathname, renamed: Boolean(titleInput) },
  };
}

export async function runFlowProjectOpen(
  { ctx }: SiteOpContext,
  params: ProjectOpenParams,
): Promise<ProjectOpenResult> {
  const { projectId, view } = params;
  if (!isFlowProjectUuid(projectId)) {
    ctx.fail('bad-request', 'Google Flow projects require a valid UUID.', { projectId });
  }

  const targetPath = `/project/${projectId}`;
  let via: 'already' | 'link' | 'history' = 'already';

  if (readFlowProjectId() !== projectId) {
    const listed = readFlowProjectLinks().find((e) => e.projectId === projectId);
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
    const arrived = await ctx.waitFor(() => (readFlowProjectId() === projectId ? true : null), {
      timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
    });
    if (!arrived) {
      ctx.fail('unverified', 'The tab did not navigate to the Google Flow project.', {
        via,
        route: location.pathname,
      });
    }
    ctx.allowRoute(location.pathname);
  }

  const ready = await ctx.waitFor(() => (findFlowComposerField() ? true : null), {
    timeoutMs: budgetRemaining(ctx, OPEN_TIMEOUT_MS),
  });
  if (!ready) {
    ctx.fail('selector-missing', 'The Google Flow workspace composer did not appear.', {
      projectId,
      via,
    });
  }

  const listedName = readFlowProjectLinks().find((e) => e.projectId === projectId)?.name ?? null;
  const name = readProjectHeading() || listedName;

  return {
    projectId,
    url: location.href,
    view,
    name,
    evidence: { via, route: location.pathname },
  };
}
