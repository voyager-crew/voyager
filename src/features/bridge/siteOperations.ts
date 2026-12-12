import { OP_NAMES, type BridgeSite, type OpName, type ValidatedBridgeTask } from './protocol';

const LIFECYCLE = ['conversation.open', 'conversation.close'] as const;
const REFRESH = 'catalog.refresh';
const BACKGROUND = [...LIFECYCLE, REFRESH] as const satisfies readonly OpName[];
export type PageHandledOp = Exclude<OpName, (typeof BACKGROUND)[number]>;
const TRANSCRIPT = [
  'composer.attach',
  'composer.send',
  'turns.waitReply',
  'turns.read',
  'files.download',
] as const;
const GENERATION = [
  'conversation.ready',
  'model.inspect',
  'model.select',
  'tools.select',
  ...TRANSCRIPT,
] as const;
const PROJECTS = ['project.list', 'project.create', 'project.open'] as const;

/** What ships in this extension. Policy may narrow this set. No page modules run in the worker. */
export const PAGE_OPERATIONS = {
  chatgpt: [
    'conversation.ready',
    'model.select',
    ...TRANSCRIPT,
    'turns.approve',
    ...PROJECTS,
    'project.files',
    'project.upload',
    'project.remove',
  ],
  gemini: [...GENERATION, 'project.list', 'project.open'],
  flow: [...GENERATION, ...PROJECTS],
  flowmusic: GENERATION,
  notebooklm: ['conversation.ready', 'tools.select', ...TRANSCRIPT, ...PROJECTS, 'project.upload'],
  aistudio: GENERATION,
} as const satisfies Record<BridgeSite, readonly PageHandledOp[]>;

export type SitePageOp<S extends BridgeSite> = (typeof PAGE_OPERATIONS)[S][number];

export function isSitePageTask<S extends BridgeSite>(
  site: S,
  task: ValidatedBridgeTask,
): task is Extract<ValidatedBridgeTask, { op: SitePageOp<S> }> {
  const ops: readonly OpName[] = PAGE_OPERATIONS[site];
  return ops.includes(task.op);
}

export function isPageTask(
  task: ValidatedBridgeTask,
): task is Extract<ValidatedBridgeTask, { op: PageHandledOp }> {
  return !BACKGROUND.some((name) => name === task.op);
}

export function implementedOps(site: BridgeSite): readonly OpName[] {
  return [...LIFECYCLE, ...PAGE_OPERATIONS[site], REFRESH];
}

// Preserve the CLI's historical poll order, with refresh after project operations.
const registered = new Set<OpName>([...BACKGROUND, ...Object.values(PAGE_OPERATIONS).flat()]);
export const SUPPORTED_BRIDGE_OPS: ReadonlySet<OpName> = new Set<OpName>([
  ...OP_NAMES.filter((op) => op !== REFRESH && registered.has(op)),
  REFRESH,
]);

export function siteSupportsOp(site: BridgeSite, op: OpName): boolean {
  const page: readonly OpName[] = PAGE_OPERATIONS[site];
  return BACKGROUND.some((name) => name === op) || page.includes(op);
}
