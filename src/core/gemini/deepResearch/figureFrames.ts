/**
 * Reading Deep Research figures that Gemini draws in its sandbox
 * (`*.scf.usercontent.goog`), where the report page cannot read them itself.
 *
 * Once the user grants the sandbox (an optional host permission the first such
 * export asks for), every sandbox frame runs the figure responder
 * (`pages/content/deepResearch/figureFrameResponder.ts`), a registered content
 * script. It hands the report page each figure it sees Gemini deliver to the
 * sandbox, and keeps those there (`DELIVERED_FIGURES_KEY`). At export the page asks the background
 * (`PREPARE_FIGURE_FRAMES_MESSAGE`) to run it again where the sandbox rewrote its
 * page, then posts `FIGURE_HTML_REQUEST` to each figure's frame it holds no
 * delivered HTML for; the responder there answers `FIGURE_HTML_RESPONSE`.
 */

/** Asks for the sandbox, then runs the responder again in the report tab's frames; answers `{ ok }`. */
export const PREPARE_FIGURE_FRAMES_MESSAGE = 'gv.deepResearch.prepareFigureFrames';
/** The sandbox Gemini draws figures in: an optional host permission, asked for at the first export that needs it. */
export const FIGURE_FRAME_ORIGINS = ['https://*.scf.usercontent.goog/*'];
/** The sandbox's domain: only the figure responder runs there; a grant never makes it a custom website. */
export const FIGURE_FRAME_DOMAIN = 'scf.usercontent.goog';
export const FIGURE_HTML_REQUEST = 'gv-figure-html-request';
export const FIGURE_HTML_RESPONSE = 'gv-figure-html-response';
/**
 * Where the responder in the report page's top frame keeps each sandbox frame's
 * delivered figure: a `WeakMap<Window, string>` on Voyager's content-script
 * `window`, from document_start.
 */
export const DELIVERED_FIGURES_KEY = '__gvDeliveredFigures';
