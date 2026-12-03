/**
 * Mermaid diagram palettes. A site's plugin names its own palette (the
 * `mermaid` primitive's `palette` param); the user's choice, stored in
 * `StorageKeys.MERMAID_PALETTE`, either follows it (`site`) or names one.
 */
export const MERMAID_PALETTES = ['gemini', 'classic', 'neutral'] as const;
export type MermaidPalette = (typeof MERMAID_PALETTES)[number];
export type MermaidPaletteChoice = 'site' | MermaidPalette;

/** The palette a site without its own draws in: the original grey one. */
export const DEFAULT_MERMAID_PALETTE: MermaidPalette = 'neutral';

export function isMermaidPalette(value: unknown): value is MermaidPalette {
  return MERMAID_PALETTES.some((palette) => palette === value);
}

/** Anything but a known palette, a missing key included, follows the site. */
export function resolveMermaidPaletteChoice(stored: unknown): MermaidPaletteChoice {
  return isMermaidPalette(stored) ? stored : 'site';
}

/** The palette a diagram draws in: the user's pick, else the site's, else the default. */
export function resolveMermaidPalette(choice: unknown, sitePalette: unknown): MermaidPalette {
  const picked = resolveMermaidPaletteChoice(choice);
  if (picked !== 'site') return picked;
  return isMermaidPalette(sitePalette) ? sitePalette : DEFAULT_MERMAID_PALETTE;
}
