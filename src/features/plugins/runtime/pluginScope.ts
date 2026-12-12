/** Plugin effects use the same lifetime and cleanup ordering as state-machine effects. */
export { EffectScope as PluginScope } from '@/core/runtime/effectScope';
export type { ChromeEventLike, Dispose } from '@/core/runtime/effectScope';
