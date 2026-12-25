import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { detectAccountContextFromDocument } from '@/core/services/AccountIsolationService';
import { createToaster } from '@/core/ui/toast/toaster';
import { onCachedLanguageChange } from '@/utils/i18n';

import { isSafeRegexSource, MAX_REGEX_INPUT_LENGTH } from '../../sites/safeRegex';
import type { Primitive } from '../types';
import { contract } from './contract';
import css from './outline.css?inline';
import {
  displayed,
  type OutlineEntry,
  parseAnswerOutline,
  type VisibilityCache,
  visible,
} from './parse';
import { createOutlineView, outlineText } from './view';

interface Params {
  content?: string;
  actions?: string;
  versionAttribute?: string;
  newChatPath?: string;
  position?: string;
}

const OUTLINE = '.gv-answer-outline';
const POSITIONS = ['above', 'below'];
const TARGET = 'data-gv-answer-outline-target';
const ACTIVATION = 'answer-outline';
// Where account controls keep the signed-in email (AccountIsolationService).
const ACCOUNT = '[data-email], [aria-label*="@"]';

/** A plugin-supplied path pattern, or null when it is invalid or could backtrack badly. */
function pathPattern(source: string): RegExp | null {
  if (!isSafeRegexSource(source)) return null;
  try {
    return new RegExp(`^(?:${source})$`, 'u');
  } catch {
    return null;
  }
}

export const answerOutlinePrimitive: Primitive<Params> = {
  contract,
  validateParams(raw) {
    if (raw === undefined) return { success: true, data: {} };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      return {
        success: false,
        error: [{ path: 'params', message: 'must be an object' }],
      };
    const data: Params = {};
    for (const [key, value] of Object.entries(raw)) {
      const attribute = key === 'versionAttribute';
      if (
        !Object.hasOwn(contract.params, key) ||
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 1000 ||
        (attribute && !/^[a-z][\w-]*$/i.test(value)) ||
        (key === 'newChatPath' && !pathPattern(value)) ||
        (key === 'position' && !POSITIONS.includes(value))
      )
        return {
          success: false,
          error: [
            {
              path: 'params.' + key,
              message: attribute
                ? 'expected an attribute name'
                : key === 'newChatPath'
                  ? 'expected a path pattern'
                  : key === 'position'
                    ? `expected one of ${POSITIONS.join(', ')}`
                    : 'expected a selector',
            },
          ],
        };
      data[key as keyof Params] = value;
    }
    return { success: true, data };
  },
  activate(scope, params, { doc, adapter, setTargetCounter }) {
    const win = doc.defaultView;
    if (!win || !adapter?.selectors.assistantTurn || !doc.body) return;
    const turn = adapter.selectors.assistantTurn;
    const versionAttribute = params.versionAttribute;
    const content = params.content ?? '';
    if (!content) return;
    const actions = params.actions;
    const above = params.position === 'above';
    const excluded = [adapter.selectors.codeBlock, adapter.selectors.thinkingBlock, actions]
      .filter(Boolean)
      .join(',');
    const selectors = [content, actions, turn, excluded];
    for (const selector of selectors) {
      if (!selector) continue;
      try {
        doc.querySelector(selector);
      } catch {
        return;
      }
    }

    scope.effect(() => {
      const toaster = createToaster();
      const style = doc.createElement('style');
      style.textContent = css;
      doc.head.append(style);
      const views = new Map<HTMLElement, ReturnType<typeof createOutlineView>>();
      const dirty = new Set<HTMLElement>();
      // Bodies under a page wrapper whose attributes changed: reparsed only if
      // that changed whether they are visible.
      const recheck = new Set<HTMLElement>();
      const lastVisible = new WeakMap<HTMLElement, boolean>();
      // The scope epoch a body was first seen in; a body from an earlier
      // account or conversation never renders in a later one.
      const origins = new WeakMap<HTMLElement, number>();
      let updateTimer: number | undefined;
      let markTimer: number | undefined;
      let marked: HTMLElement | undefined;

      interface PageScope {
        readonly path: string;
        readonly search: string;
        readonly email: string | null;
        readonly user: string | null;
      }
      function identity(): PageScope {
        const { pathname, search, href } = win!.location;
        const { email, routeUserId } = detectAccountContextFromDocument(href, doc);
        return { path: pathname.replace(/\/+$/, ''), search, email, user: routeUserId ?? null };
      }
      // A new chat gains its id: from a new-chat root the plugin names
      // (Gemini: `/app`, `/gem/<g>`) to that root plus one segment.
      const newChat = params.newChatPath ? pathPattern(params.newChatPath) : null;
      function gainsId(before: PageScope, after: PageScope): boolean {
        if (before.path.length > MAX_REGEX_INPUT_LENGTH || !newChat?.test(before.path))
          return false;
        const rest = after.path.slice(before.path.length);
        return after.path.startsWith(before.path) && /^\/[^/]+$/.test(rest);
      }
      // Same scope only when the account certainly matches and the chat is the
      // same or a new chat just gained its id. The first email to appear is the
      // account control hydrating; any later change, or doubt, is a switch.
      function sameScope(before: PageScope, after: PageScope): boolean {
        return (
          before.user === after.user &&
          (!before.email || !after.email || before.email === after.email) &&
          ((before.path === after.path && before.search === after.search) || gainsId(before, after))
        );
      }
      let page = identity();
      let epoch = 0;
      let pageHref = win.location.href;
      // Set when an account control outside the answers changed.
      let chromeChanged = false;

      // Gemini's content selector matches both `message-content` and the
      // `.markdown` panel inside it; the outermost match owns the outline.
      function root(element: Element): HTMLElement | null {
        let body = element.closest<HTMLElement>(content);
        for (
          let outer = body?.parentElement?.closest<HTMLElement>(content);
          outer;
          outer = outer.parentElement?.closest<HTMLElement>(content)
        )
          body = outer;
        return body;
      }

      function clearMark() {
        win!.clearTimeout(markTimer);
        marked?.removeAttribute(TARGET);
        marked = undefined;
      }

      // Refreshes driven only by answer edits (streaming) skip the account
      // scan; page chrome changes, clicks and route changes re-check it.
      function resetScope(force = true) {
        const href = win!.location.href;
        if (!force && href === pageHref && !chromeChanged) return;
        chromeChanged = false;
        pageHref = href;
        const current = identity();
        const same = sameScope(page, current);
        page = same && !current.email ? { ...current, email: page.email } : current;
        if (same) return;
        epoch += 1;
        clearMark();
        toaster.clear();
        for (const view of views.values()) view.root.remove();
        views.clear();
      }

      function mountPoint(body: HTMLElement, seen?: VisibilityCache): Element | null {
        const owner = body.closest(turn);
        if (
          !owner ||
          body.parentElement?.closest(content) ||
          (origins.has(body) && origins.get(body) !== epoch) ||
          !visible(body, seen) ||
          (adapter?.selectors.userTurn && body.closest(adapter.selectors.userTurn)) ||
          (adapter?.selectors.thinkingBlock && body.closest(adapter.selectors.thinkingBlock))
        )
          return null;
        if (!actions) return body;
        for (
          let container: Element | null = owner;
          container;
          container = container.parentElement?.closest(turn) ?? null
        ) {
          const bodies = [...container.querySelectorAll(content)].filter(
            (candidate) => !candidate.parentElement?.closest(content) && visible(candidate, seen),
          );
          if (bodies.length !== 1 || bodies[0] !== body) return null;
          // A hidden draft's action bar neither blocks nor hosts the outline.
          const bar = [...container.querySelectorAll(actions)].find(
            (candidate) =>
              !candidate.closest('[hidden], [inert], [aria-hidden="true"]') &&
              displayed(candidate, seen),
          );
          if (!bar) continue;
          if (
            body.contains(bar) ||
            !(body.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)
          )
            return null;
          return bar;
        }
        return null;
      }

      function jump(body: HTMLElement, entry: OutlineEntry) {
        const pending = observer.takeRecords();
        collect(pending);
        resetScope();
        if (
          // A streaming answer stays dirty; its entry is still valid while the
          // target is in place (regeneration already dropped the view above).
          scope.signal.aborted ||
          !body.matches(content) ||
          !views.has(body) ||
          !mountPoint(body) ||
          // Re-read the answer: an in-place rewrite within the refresh delay
          // must not jump to text the entry no longer names.
          !parseAnswerOutline(body, excluded).some(
            ({ target, title }) => target === entry.target && title === entry.title,
          )
        ) {
          toaster.show({
            message: outlineText('answerOutlineUnavailable'),
            durationMs: 3600,
            channel: ACTIVATION,
          });
          return;
        }
        const target = entry.target;
        const reduced = win!.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({
          block: 'start',
          inline: 'nearest',
          behavior: reduced ? 'instant' : 'smooth',
        });
        clearMark();
        marked = target;
        target.setAttribute(TARGET, '');
        markTimer = win!.setTimeout(clearMark, 1600);
      }

      function discard(body: HTMLElement) {
        if (marked && body.contains(marked)) clearMark();
        views.get(body)?.root.remove();
        views.delete(body);
      }

      function refresh() {
        updateTimer = undefined;
        resetScope(false);
        const seen: VisibilityCache = new Map();
        if (marked && !visible(marked, seen)) clearMark();
        for (const body of recheck)
          if (body.isConnected && visible(body, seen) !== (lastVisible.get(body) ?? false))
            dirty.add(body);
        recheck.clear();
        // Release a shared action bar before mounting a newly visible sibling,
        // regardless of the order in which the host changed their visibility.
        for (const body of views.keys()) {
          if (
            !body.isConnected ||
            !body.matches(content) ||
            (dirty.has(body) && !visible(body, seen))
          )
            discard(body);
        }
        for (const body of dirty) {
          lastVisible.set(body, visible(body, seen));
          // Record the owner before the reply becomes eligible to render.
          if (body.isConnected && body.matches(content) && body.closest(turn) && !origins.has(body))
            origins.set(body, epoch);
          const point = body.matches(content) && mountPoint(body, seen);
          const entries = point ? parseAnswerOutline(body, excluded, seen) : [];
          let view = views.get(body);
          if (!point || entries.length < 2) {
            discard(body);
            continue;
          }
          const anchor = above ? body : point;
          if (!view) {
            if (actions && anchor.parentElement?.querySelector(':scope > ' + OUTLINE)) continue;
            const nextView = createOutlineView(doc, (entry) => {
              if (views.get(body) === nextView) jump(body, entry);
            });
            view = nextView;
            views.set(body, view);
          }
          view.update(entries);
          if (above || actions) {
            if (view.root.nextElementSibling !== anchor) anchor.before(view.root);
          } else if (anchor.nextElementSibling !== view.root) anchor.after(view.root);
        }
        dirty.clear();
      }

      function enqueue(element: Element) {
        const top = root(element);
        if (top) dirty.add(top);
        element.querySelectorAll<HTMLElement>(content).forEach((body) => {
          if (!body.parentElement?.closest(content)) dirty.add(body);
        });
      }

      function touchesAccount(record: MutationRecord): boolean {
        if (record.type === 'attributes') return record.attributeName === 'data-email';
        return [...record.addedNodes, ...record.removedNodes].some(
          (node) =>
            node instanceof Element && (node.matches(ACCOUNT) || !!node.querySelector(ACCOUNT)),
        );
      }

      function collect(records: readonly MutationRecord[]) {
        const wrappers = new Set<Element>();
        for (const record of records) {
          const element =
            record.target instanceof Element ? record.target : record.target.parentElement;
          if (!element || element.closest(OUTLINE)) continue;
          const changed = [...record.addedNodes, ...record.removedNodes];
          if (
            changed.length &&
            changed.every((node) => node instanceof Element && node.matches(OUTLINE))
          )
            continue;
          if (!element.closest(turn) && touchesAccount(record)) chromeChanged = true;
          const body = root(element);
          // A regenerated answer may reuse both the body and its heading nodes.
          if (versionAttribute && record.attributeName === versionAttribute) {
            if (views.has(element as HTMLElement)) discard(element as HTMLElement);
            if (body) discard(body);
            else element.querySelectorAll<HTMLElement>(content).forEach(discard);
          }
          if (body) dirty.add(body);
          else if (record.type === 'attributes') {
            // A change elsewhere in a turn (its action bar appearing) refreshes
            // the turn. Above turns, data attributes a selector names refresh
            // the subtree; other wrapper changes (page chrome, a revealed draft
            // container) only recheck visibility.
            const owner = element.closest(turn);
            if (owner) enqueue(owner);
            else if (
              record.attributeName === versionAttribute ||
              observed.includes(record.attributeName ?? '')
            )
              enqueue(element);
            else if (element !== doc.body && element !== doc.documentElement) wrappers.add(element);
          } else {
            const owner = element.closest(turn);
            if (owner) enqueue(owner);
            record.addedNodes.forEach((node) => {
              if (node instanceof Element && !node.matches(OUTLINE)) enqueue(node);
            });
            record.removedNodes.forEach((node) => {
              if (!(node instanceof Element) || node.matches(OUTLINE)) return;
              for (const body of views.keys()) {
                if (!node.contains(body)) continue;
                discard(body);
                if (body.isConnected) dirty.add(body);
              }
            });
          }
        }
        // A wrapper of one turn (a draft container) may have revealed or hidden
        // it; `main` and scroll containers holding many turns are page chrome.
        for (const wrapper of wrappers) {
          const turns = wrapper.querySelectorAll(turn);
          if (turns.length !== 1) continue;
          turns[0].querySelectorAll<HTMLElement>(content).forEach((candidate) => {
            if (!candidate.parentElement?.closest(content)) recheck.add(candidate);
          });
        }
        // Removed bodies are discarded above; a pass needs a dirty body or an
        // account control change.
        if ((dirty.size || recheck.size || chromeChanged) && updateTimer === undefined)
          updateTimer = win!.setTimeout(refresh, 80);
      }

      // A host can finish streaming by changing only a data attribute.
      const observed = Array.from(
        selectors.join(',').matchAll(/\[(data-[\w-]+)/g),
        (match) => match[1],
      );
      const observer = new MutationObserver(collect);
      observer.observe(doc.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          'hidden',
          'aria-hidden',
          'inert',
          'style',
          'class',
          'data-email',
          ...(versionAttribute ? [versionAttribute] : []),
          ...observed,
        ],
      });
      const stopRoute = watchRouteChanges(() => {
        resetScope();
        enqueue(doc.body);
        win.clearTimeout(updateTimer);
        refresh();
      });
      const stopLanguage = onCachedLanguageChange(() => {
        for (const view of views.values()) view.relabel();
      });
      setTargetCounter(
        () =>
          [...doc.querySelectorAll<HTMLElement>(content)].filter((body) => mountPoint(body)).length,
      );
      enqueue(doc.body);
      refresh();
      return () => {
        observer.disconnect();
        stopRoute();
        stopLanguage();
        win.clearTimeout(updateTimer);
        clearMark();
        toaster.destroy();
        style.remove();
        for (const view of views.values()) view.root.remove();
        dirty.clear();
        views.clear();
      };
    }, ACTIVATION);
  },
};
