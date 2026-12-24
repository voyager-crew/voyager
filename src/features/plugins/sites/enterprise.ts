export const ENTERPRISE_SITE = 'gemini-enterprise';
export const ENTERPRISE_HOST = 'vertexaisearch.cloud.google.com';

// One release switch covers both the packaged catalog and cached host updates.
export const enterpriseEnabled = import.meta.env?.VITE_GEMINI_ENTERPRISE !== 'off';

export function includeSite(siteDir: string): boolean {
  return enterpriseEnabled || siteDir !== ENTERPRISE_SITE;
}
