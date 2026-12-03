import type { MermaidPalette } from '@/core/utils/mermaidPaletteValues';

import type { MermaidTheme } from './protocol';

type PeleVariables = Readonly<Record<`--pele-${string}`, string>>;

/** Pele's chart colors, `--pele-series-1` to `--pele-series-8`. */
function series(colors: readonly string[]): PeleVariables {
  return Object.fromEntries(colors.map((color, index) => [`--pele-series-${index + 1}`, color]));
}

/**
 * Pele colors every diagram through `--pele-*` variables. Setting them on the
 * root `<svg>` keeps the colors with the markup, so the page copy, the light
 * export copy and its PNG/PDF rasterization need no outside stylesheet.
 *
 * Nodes are `surface` with a `border`, clusters mix `surface-alt` into `bg`,
 * edges are `line`, and labels are `fg` (`fg-on-light` / `fg-on-dark` on a
 * colored fill). `bg` also masks edge labels, so it matches the panel behind.
 */
export const PELE_PALETTES = {
  // Gemini's blues: light node containers with Google-blue borders.
  gemini: {
    light: {
      '--pele-bg': '#ffffff',
      '--pele-fg': '#1f1f1f',
      '--pele-fg-on-light': '#1f1f1f',
      '--pele-fg-on-dark': '#ffffff',
      '--pele-muted': '#5e5e5e',
      '--pele-line': '#444746',
      '--pele-surface': '#e8f0fe',
      '--pele-surface-alt': '#d3e3fd',
      '--pele-border': '#4285f4',
      '--pele-accent': '#1a73e8',
      '--pele-critical': '#d93025',
      '--pele-error': '#d93025',
      ...series([
        '#4285f4',
        '#ea4335',
        '#fbbc04',
        '#34a853',
        '#a142f4',
        '#24c1e0',
        '#f538a0',
        '#fa7b17',
      ]),
    },
    dark: {
      '--pele-bg': '#1e1f20',
      '--pele-fg': '#e3e3e3',
      '--pele-fg-on-light': '#1f1f1f',
      '--pele-fg-on-dark': '#ffffff',
      '--pele-muted': '#a8abad',
      '--pele-line': '#a8c7fa',
      '--pele-surface': '#1f3760',
      '--pele-surface-alt': '#28354a',
      '--pele-border': '#8ab4f8',
      '--pele-accent': '#8ab4f8',
      '--pele-critical': '#f28b82',
      '--pele-error': '#f28b82',
      ...series([
        '#8ab4f8',
        '#f28b82',
        '#fdd663',
        '#81c995',
        '#c58af9',
        '#78d9ec',
        '#ff8bcb',
        '#fcad70',
      ]),
    },
  },
  // Mermaid's default and dark themes.
  classic: {
    light: {
      '--pele-bg': '#ffffff',
      '--pele-fg': '#333333',
      '--pele-fg-on-light': '#333333',
      '--pele-fg-on-dark': '#ffffff',
      '--pele-muted': '#666666',
      '--pele-line': '#333333',
      '--pele-surface': '#ececff',
      '--pele-surface-alt': '#ffffde',
      '--pele-border': '#9370db',
      '--pele-accent': '#534fbc',
      '--pele-critical': '#e04848',
      '--pele-error': '#e04848',
      ...series([
        '#9370db',
        '#e0a030',
        '#5aa469',
        '#e04848',
        '#4a9fc4',
        '#c9b020',
        '#c062b8',
        '#8c6d55',
      ]),
    },
    dark: {
      '--pele-bg': '#1f2020',
      '--pele-fg': '#cccccc',
      '--pele-fg-on-light': '#1f2020',
      '--pele-fg-on-dark': '#ffffff',
      '--pele-muted': '#a0a0a0',
      '--pele-line': '#d3d3d3',
      '--pele-surface': '#2a2c2d',
      '--pele-surface-alt': '#474949',
      '--pele-border': '#81b1db',
      '--pele-accent': '#bf9cf0',
      '--pele-critical': '#f07878',
      '--pele-error': '#f07878',
      ...series([
        '#81b1db',
        '#e8b04c',
        '#7cc68d',
        '#f07878',
        '#b49cf0',
        '#e3d26a',
        '#e08ad6',
        '#b8957a',
      ]),
    },
  },
  // Grey surfaces; charts keep Pele's own series colors.
  neutral: {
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
      '--pele-error': '#e45756',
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
      '--pele-error': '#f28b82',
    },
  },
} as const satisfies Record<MermaidPalette, Record<MermaidTheme, PeleVariables>>;

/** Returns sanitized SVG markup with `palette`'s `theme` colors pinned on its root element. */
export function applyPeleTheme(
  sanitizedSvg: string,
  palette: MermaidPalette,
  theme: MermaidTheme,
): string {
  const template = document.createElement('template');
  template.innerHTML = sanitizedSvg;
  const svg = template.content.querySelector('svg');
  if (!svg) return sanitizedSvg;
  const variables: PeleVariables = PELE_PALETTES[palette][theme];
  for (const [name, value] of Object.entries(variables)) {
    svg.style.setProperty(name, value);
  }
  return template.innerHTML;
}
