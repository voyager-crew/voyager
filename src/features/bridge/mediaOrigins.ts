/**
 * Background media relay hosts the Google AI bridges may need for generated
 * video and audio. They are optional host permissions, asked for only when
 * the person clicks "Allow video and audio downloads" on the Local Bridge
 * card, so an update never asks every user for new access and turning a
 * bridge on never depends on them.
 */
export const GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS = [
  'https://*.scf.usercontent.goog/*',
  'https://*.googlevideo.com/*',
  'https://*.gvt1.com/*',
  'https://*.usercontent.google.com/*',
  'https://flow-content.google/*',
] as const;

/** Every host the relay may fetch from; the first ones are required hosts Voyager already holds. */
export const GOOGLE_BRIDGE_MEDIA_ORIGINS = [
  'https://storage.googleapis.com/*',
  'https://*.googleusercontent.com/*',
  'https://lh3.google.com/*',
  'https://*.ggpht.com/*',
  ...GOOGLE_BRIDGE_OPTIONAL_MEDIA_ORIGINS,
] as const;
