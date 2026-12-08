/** Background media relay hosts. Keep these narrower than the extension's general Google API access. */
export const GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS = [
  'https://*.scf.usercontent.goog/*',
  'https://*.googlevideo.com/*',
  'https://*.gvt1.com/*',
] as const;

export const GOOGLE_BRIDGE_MEDIA_ORIGINS = [
  'https://storage.googleapis.com/*',
  'https://*.googleusercontent.com/*',
  'https://*.usercontent.google.com/*',
  'https://flow-content.google/*',
  'https://lh3.google.com/*',
  'https://*.ggpht.com/*',
  ...GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS,
] as const;
