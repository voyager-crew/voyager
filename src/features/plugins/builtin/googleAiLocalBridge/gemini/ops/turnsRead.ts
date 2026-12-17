/**
 * `turns.read` (passive) for Gemini Web (`gemini.google.com`):
 * extracts clean Markdown via `DOMContentExtractor` + `buildGeminiAdapter`,
 * reads `model-thoughts` into `TurnsReadResult.thoughts`, handles open Deep
 * Research / Canvas panels, and discovers downloadable media/button candidates.
 */
import { generatedImageOwner } from '@/core/gemini/content/generatedImageOwner';
import {
  hasGeminiReplyActivity,
  readGeminiAssistantText,
  readGeminiThoughts,
} from '@/core/gemini/content/message';
import { createGeminiConversationReader } from '@/core/gemini/conversationReader';
import { isDeepResearchReportOpen } from '@/core/gemini/deepResearch/reportSurface';
import { getGeminiSelectorView } from '@/core/gemini/selectors';
import { messageText } from '@/core/utils/messageContent';
import {
  type FileCandidate,
  MAX_FILE_CANDIDATES,
  MAX_THOUGHTS_LENGTH,
  type TurnsReadParams,
  type TurnsReadResult,
} from '@/features/bridge/protocol';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { geminiAdapter } from '@/features/plugins/sites/adapters/gemini';
import { buildGeminiAdapter } from '@/pages/content/export/adapter/platform/gemini';

import { isRendered, normalizeForCompare, queryAll, sha256Hex } from '../../shared/domUtils';
import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import {
  GEMINI_TEMP_CONVERSATION_ID,
  findGeminiAssistant,
  findDeepResearchPanel,
  geminiConversationMatches,
  hasGeminiStopControl,
  queryGeminiMediaImages,
  readGeminiConversationId,
} from '../pageReaders';

const TURN_HYDRATE_TIMEOUT_MS = 8_000;
const MEDIA_HYDRATE_TIMEOUT_MS = 15_000;
const MEDIA_READY_PLACEHOLDER = /your video is ready|视频已准备就绪|\b0:00\s*\/\s*0:00\b/i;
const THOUGHTS_HEADER_NOISE =
  /^(?:显示思路|隐藏思路|show thinking|hide thinking|thinking process)\s*[:：]?\s*/i;
const DOWNLOAD_BTN_SELECTOR =
  'button[aria-label*="下载"], button[aria-label*="Download" i], a[download]';

function extractThoughts(hosts: readonly HTMLElement[]): string | undefined {
  if (hosts.length === 0) return undefined;
  const chunks: string[] = [];
  for (const body of hosts) {
    const raw = messageText(body, 'button')
      .replace(/\s+\n/g, '\n')
      .trim()
      .replace(THOUGHTS_HEADER_NOISE, '')
      .trim();
    if (raw) chunks.push(raw);
  }
  const joined = chunks.join('\n\n').slice(0, MAX_THOUGHTS_LENGTH).trim();
  return joined || undefined;
}

function discoverFileCandidates(turn: HTMLElement, panel: HTMLElement | null): FileCandidate[] {
  const seenRefs = new Set<string>();
  const seenHrefs = new Set<string>();
  const candidates: FileCandidate[] = [];
  const roots = panel ? [turn, panel] : [turn];

  let imgIdx = 0;
  let avIdx = 0;
  let btnIdx = 0;

  for (const root of roots) {
    for (const img of queryGeminiMediaImages(root)) {
      const fullSize =
        img
          .closest('[data-full-size-image-uri]')
          ?.getAttribute('data-full-size-image-uri')
          ?.trim() || '';
      const href = fullSize || img.getAttribute('src')?.trim() || '';
      if (!href || seenHrefs.has(href)) continue;
      seenHrefs.add(href);
      const controlRef = `media:img:${imgIdx++}`;
      seenRefs.add(controlRef);
      candidates.push({
        kind: 'media',
        label:
          normalizeForCompare(img.getAttribute('alt') ?? '').slice(0, 200) ||
          `Generated image ${imgIdx}`,
        href,
        controlRef,
      });
    }

    for (const media of queryAll<HTMLMediaElement>(root, 'audio, video')) {
      if (!isRendered(media)) continue;
      const src =
        media.getAttribute('src')?.trim() ||
        media.querySelector('source')?.getAttribute('src')?.trim() ||
        '';
      if (!src || seenHrefs.has(src)) continue;
      seenHrefs.add(src);
      const controlRef = `media:av:${avIdx++}`;
      seenRefs.add(controlRef);
      candidates.push({
        kind: 'media',
        label:
          normalizeForCompare(media.getAttribute('aria-label') ?? '') ||
          `${media.tagName.toLowerCase()} ${avIdx}`,
        href: src,
        controlRef,
      });
    }

    for (const el of queryAll<HTMLElement>(root, DOWNLOAD_BTN_SELECTOR)) {
      if (!isRendered(el)) continue;
      const href = el instanceof HTMLAnchorElement ? el.getAttribute('href')?.trim() : undefined;
      if (href && seenHrefs.has(href)) continue;
      const imgInCard = (generatedImageOwner(el) ?? el.closest('single-image'))?.querySelector(
        'img',
      );
      if (imgInCard && !href) continue;
      const controlRef = `btn:${btnIdx++}`;
      if (seenRefs.has(controlRef)) continue;
      seenRefs.add(controlRef);
      const label =
        normalizeForCompare(
          [el.getAttribute('aria-label'), el.getAttribute('download'), el.textContent]
            .filter(Boolean)
            .join(' '),
        ) || `Download ${btnIdx}`;
      candidates.push({
        kind: 'button',
        label,
        ...(href ? { href } : {}),
        controlRef,
      });
    }
  }

  return candidates.slice(0, MAX_FILE_CANDIDATES);
}

function findActiveSidePanel(): HTMLElement | null {
  if (isDeepResearchReportOpen()) {
    const dr = findDeepResearchPanel();
    if (dr) return dr;
  }
  const view = getGeminiSelectorView();
  const canvasSelector = [
    ...view.profiles['exportLayout.canvasOwner'],
    ...view.profiles['exportLayout.canvasContent'],
  ].join(', ');
  for (const el of queryAll<HTMLElement>(document, canvasSelector)) {
    if (isRendered(el)) return el;
  }
  return findDeepResearchPanel();
}

/**
 * Live Chrome: a finished reply can keep `aria-busy="true"` on its markdown panel after the
 * stop button is gone and its own action bar is shown. Only that marker is overridden;
 * spinners, thinking markers and a stop button still mean the reply is being written.
 */
function isFinishedWithLingeringBusy(turn: HTMLElement): boolean {
  if (hasGeminiStopControl()) return false;
  const { profiles } = getGeminiSelectorView();
  const codeBlock = [...profiles['code.host'], 'pre'].join(', ');
  const ownBar = queryAll<HTMLElement>(turn, profiles['responseActions.bars'].join(', ')).some(
    (bar) => isRendered(bar) && !bar.closest(codeBlock),
  );
  if (!ownBar) return false;
  const lingeringBusy = (el: HTMLElement) =>
    el.getAttribute('aria-busy') === 'true' && el.classList.contains('markdown-main-panel');
  return !hasGeminiReplyActivity(turn, undefined, lingeringBusy);
}

export async function runGeminiTurnsRead(
  { ctx, adapter }: SiteOpContext,
  params: TurnsReadParams,
): Promise<TurnsReadResult> {
  if (!geminiConversationMatches(params.conversationId)) {
    ctx.fail('unverified', 'The tab shows another conversation.', {
      expected: params.conversationId,
      actual: readGeminiConversationId(),
    });
  }

  const reader = createGeminiConversationReader();
  const findRequestedTurn = () => {
    const snapshot = reader.read();
    const turn = findGeminiAssistant(
      snapshot.messages,
      'latest' in params ? null : params.assistantTurnKey,
    );
    return turn && { ...turn, generating: snapshot.generating };
  };

  let matched = findRequestedTurn();
  if (
    !matched &&
    (readGeminiConversationId() !== null || params.conversationId === GEMINI_TEMP_CONVERSATION_ID)
  ) {
    matched = await ctx.waitFor(() => findRequestedTurn(), {
      timeoutMs: budgetRemaining(ctx, TURN_HYDRATE_TIMEOUT_MS),
    });
  }
  if (!matched) {
    return ctx.fail(
      'selector-missing',
      'latest' in params
        ? 'The Gemini conversation shows no assistant turns.'
        : 'The requested Gemini reply is not on the page.',
    );
  }
  const { element: turn, turnKey } = matched;

  if (matched.generating && !isFinishedWithLingeringBusy(turn)) {
    ctx.fail('unverified', 'The Gemini reply is still being written.', {
      reason: 'still-generating',
      turnKey,
    });
  }

  const extractor = createContentExtractor(buildGeminiAdapter(adapter ?? geminiAdapter));
  const primary = extractor.extractAssistantContent(turn);
  let markdown = primary.text.trim() || readGeminiAssistantText(turn);

  const panel = findActiveSidePanel();
  if (panel) {
    const panelExtracted = extractor.extractAssistantContent(panel).text.trim();
    const panelText = panelExtracted || panel.textContent?.trim() || '';
    if (panelText && !markdown.includes(panelText)) {
      markdown = markdown ? `${markdown}\n\n${panelText}` : panelText;
    }
  }

  const thoughts = extractThoughts(readGeminiThoughts(turn));
  let files = discoverFileCandidates(turn, panel);
  const generatedImageContainers = [
    ...getGeminiSelectorView().profiles['generatedImage.container'],
    'single-image',
  ].join(', ');
  const hasGeneratedImageContainer = () =>
    queryAll<HTMLElement>(turn, generatedImageContainers).some(isRendered);
  // A generated image's Download button can render before the image itself, so
  // a found file does not end the wait while any image container is still empty.
  const hasPendingImage = () =>
    queryAll<HTMLElement>(turn, generatedImageContainers).some(
      (container) =>
        isRendered(container) &&
        !queryAll<HTMLImageElement>(container, 'img').some((img) =>
          Boolean(img.getAttribute('src')?.trim()),
        ),
    );
  const needsMediaHydration =
    (files.length === 0 &&
      ((!markdown && !thoughts) ||
        MEDIA_READY_PLACEHOLDER.test(markdown) ||
        hasGeneratedImageContainer() ||
        queryAll<HTMLMediaElement>(turn, 'audio, video').some(
          (m) =>
            isRendered(m) &&
            !m.getAttribute('src')?.trim() &&
            !m.querySelector('source')?.getAttribute('src')?.trim(),
        ))) ||
    hasPendingImage();
  if (needsMediaHydration) {
    const hydrated = await ctx.waitFor(
      () => {
        const nextFiles = discoverFileCandidates(turn, findActiveSidePanel());
        if (nextFiles.length > 0 && !hasPendingImage()) return { files: nextFiles, markdown: '' };
        // Keep waiting when a generated-image container is present so overlay labels
        // like "修改"/"Edit" do not short-circuit before the <img> src hydrates.
        if (!markdown && !hasGeneratedImageContainer()) {
          const nextMd = extractor.extractAssistantContent(turn).text.trim();
          if (nextMd) return { files: nextFiles, markdown: nextMd };
        }
        return null;
      },
      {
        timeoutMs: budgetRemaining(ctx, MEDIA_HYDRATE_TIMEOUT_MS),
        minGapMs: 500,
        recheckMs: 500,
      },
    );
    if (hydrated) {
      files = hydrated.files;
      if (!markdown || hydrated.files.length > 0) {
        markdown =
          hydrated.markdown || extractor.extractAssistantContent(turn).text.trim() || markdown;
      }
    } else {
      // Out of time: report what the reply shows now, including any image that came late.
      files = discoverFileCandidates(turn, findActiveSidePanel());
    }
  }

  if (!markdown && !thoughts && files.length === 0) {
    ctx.fail('unverified', 'The Gemini reply rendered with no extractable content.', {
      reason: 'empty-reply',
      turnKey,
    });
  }

  return {
    markdown,
    ...(thoughts ? { thoughts } : {}),
    turnKey,
    textSha256: await sha256Hex(markdown),
    files,
  };
}
