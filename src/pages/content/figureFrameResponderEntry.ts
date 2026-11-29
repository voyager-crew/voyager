/**
 * Deep Research figure responder — a content script at document_start in every
 * frame of Gemini's figure sandbox (`*.scf.usercontent.goog`) and of Gemini,
 * including the `blob:` and `about:` documents they make
 * (`match_origin_as_fallback` in the manifest). It does nothing in the top frame
 * or outside those documents.
 *
 * Document_start, so its listener is in place before Gemini hands the sandbox
 * its figure. The emitted file must run on its own rather than wait on a
 * dynamic import: the `selfContainedContentScripts` build plugin keeps it one
 * inline classic script, so this entry and the responder import nothing else,
 * and nothing else imports the responder. The background reruns this file at
 * export (`deepResearchFigureFrames.ts`).
 */
import { installFigureFrameResponder } from './deepResearch/figureFrameResponder';

installFigureFrameResponder();
