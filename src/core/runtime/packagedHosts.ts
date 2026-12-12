/** Static host membership, shared by account detection, storage and plugin admission.
 * This module is also used by the offline CLI. Keep it free of extension APIs and storage.
 */
export type PackagedSiteId = 'gemini' | 'aistudio';

export const SHARED_TIMELINE_MATCHES: readonly string[] = ['https://gemini.google.com/*'];

export interface PackagedHostPolicy {
  readonly siteId: PackagedSiteId;
  /** The site's name in author-facing messages. */
  readonly label: string;
  readonly matches: readonly string[];
  /** Lowercase hostnames covered by `matches`. */
  readonly hosts: readonly string[];
}

/** Keep in step with `manifest.json`'s first `content_scripts` entry and `host_permissions`. */
export const GEMINI_MATCHES: readonly string[] = [
  ...SHARED_TIMELINE_MATCHES,
  'https://business.gemini.google/*',
];

export const AISTUDIO_MATCHES: readonly string[] = [
  'https://aistudio.google.com/*',
  'https://aistudio.google.cn/*',
];

/** Consumer Gemini and AI Studio run the native feature initialization chain. */
export const NATIVE_START_POINT_MATCHES: readonly string[] = [
  ...SHARED_TIMELINE_MATCHES,
  ...AISTUDIO_MATCHES,
];

function hostsOf(matches: readonly string[]): readonly string[] {
  return matches.map((pattern) =>
    pattern
      .replace(/^https:\/\//, '')
      .replace(/\/.*$/, '')
      .toLowerCase(),
  );
}

export const PACKAGED_HOSTS = {
  gemini: hostsOf(GEMINI_MATCHES),
  aistudio: hostsOf(AISTUDIO_MATCHES),
} as const;

export const PACKAGED_HOST_POLICIES: readonly PackagedHostPolicy[] = [
  { siteId: 'gemini', label: 'Gemini', matches: GEMINI_MATCHES, hosts: PACKAGED_HOSTS.gemini },
  {
    siteId: 'aistudio',
    label: 'AI Studio',
    matches: AISTUDIO_MATCHES,
    hosts: PACKAGED_HOSTS.aistudio,
  },
];

/** Every statically injected match pattern, in packaged policy order. */
export const PACKAGED_MATCHES: readonly string[] = PACKAGED_HOST_POLICIES.flatMap(
  (policy) => policy.matches,
);

const POLICY_BY_HOST: ReadonlyMap<string, PackagedHostPolicy> = new Map(
  PACKAGED_HOST_POLICIES.flatMap((policy) => policy.hosts.map((host) => [host, policy] as const)),
);

const NATIVE_START_POINT_HOSTS: ReadonlySet<string> = new Set(hostsOf(NATIVE_START_POINT_MATCHES));

function normalizeHost(host: string): string {
  return host.trim().toLowerCase();
}

function policyForHost(host: string): PackagedHostPolicy | undefined {
  return POLICY_BY_HOST.get(normalizeHost(host));
}

export function packagedSiteForHost(host: string): PackagedSiteId | null {
  return policyForHost(host)?.siteId ?? null;
}

/** The packaged site `url` is on, judged by its actual hostname. */
export function packagedSiteForUrl(url: string): PackagedSiteId | null {
  try {
    return packagedSiteForHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

/** True for gemini.google.com, business.gemini.google, aistudio.google.com/.cn. */
export function isStaticallyInjectedHost(host: string): boolean {
  return policyForHost(host) !== undefined;
}

/** The packaged site whose native start points run on this host; Business is excluded. */
export function nativeStartPointSiteForHost(host: string): PackagedSiteId | null {
  const policy = policyForHost(host);
  return policy && NATIVE_START_POINT_HOSTS.has(normalizeHost(host)) ? policy.siteId : null;
}
