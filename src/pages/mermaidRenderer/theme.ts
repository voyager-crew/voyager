import type { MermaidTheme } from './protocol';

/**
 * Pele colors every diagram through `--pele-*` variables. Setting them on the
 * root `<svg>` keeps the colors with the markup, so the page copy, the light
 * export copy and its PNG/PDF rasterization need no outside stylesheet.
 */
const PELE_THEMES = {
  light: {
    '--pele-bg': '#ffffff',
    '--pele-fg': '#1f1f1f',
    '--pele-fg-on-light': '#1f1f1f',
    '--pele-fg-on-dark': '#ffffff',
    '--pele-muted': '#6e6e6e',
    '--pele-line': '#1f1f1f',
    '--pele-surface': '#f3f3f3',
    '--pele-surface-alt': '#e6e6e6',
    '--pele-border': '#8a8a8a',
    '--pele-accent': '#5b7bd5',
    '--pele-critical': '#e45756',
  },
  dark: {
    '--pele-bg': '#1e1f20',
    '--pele-fg': '#e3e3e3',
    '--pele-fg-on-light': '#1f1f1f',
    '--pele-fg-on-dark': '#ffffff',
    '--pele-muted': '#a8abad',
    '--pele-line': '#c4c7c5',
    '--pele-surface': '#2b2c2e',
    '--pele-surface-alt': '#242527',
    '--pele-border': '#8e918f',
    '--pele-accent': '#8ab4f8',
    '--pele-critical': '#f28b82',
  },
} as const satisfies Record<MermaidTheme, Record<`--pele-${string}`, string>>;

/** Returns sanitized SVG markup with `theme`'s palette pinned on its root element. */
export function applyPeleTheme(sanitizedSvg: string, theme: MermaidTheme): string {
  const template = document.createElement('template');
  template.innerHTML = sanitizedSvg;
  const svg = template.content.querySelector('svg');
  if (!svg) return sanitizedSvg;
  for (const [name, value] of Object.entries(PELE_THEMES[theme])) {
    svg.style.setProperty(name, value);
  }
  return template.innerHTML;
}
