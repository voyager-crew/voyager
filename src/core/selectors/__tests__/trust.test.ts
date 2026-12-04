import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { NATIVE_SITE_IDS } from '@/features/plugins/sites/registry';

import { getBundledSiteSelectorView } from '../bundle';
import { getSiteSelectorContract } from '../contracts';
import { BUNDLED_LOCATOR_SITES } from '../sites';
import { GEMINI_TRUST_PARTS, NO_ONLINE_LOCATORS, SITE_TRUST, type TrustMap } from '../trust';

// Widened views: a catalog directory name is any string until it is looked up.
const NATIVE_SITES: ReadonlySet<string> = NATIVE_SITE_IDS;
const TRUST_BY_SITE: Readonly<Record<string, TrustMap>> = SITE_TRUST;
const CATALOG_ROOT = join(process.cwd(), 'src/features/plugins/catalog/sites');
const TRUST_DIR = 'src/core/selectors/trust';
const TIER_GUIDE = 'the TrustTier doc in src/core/selectors/trust/types.ts';

type Delivery = 'online' | 'bundle copy' | 'legacy adapter' | 'packaged';
type LocatorValue = string | readonly string[];

const catalogSites = readdirSync(CATALOG_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(CATALOG_ROOT, entry.name, 'site.json')))
  .map((entry) => entry.name)
  .sort();

function readJsonObject(path: string): Record<string, unknown> {
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path} is not a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function locatorValue(value: unknown, where: string): LocatorValue {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value;
  throw new Error(`${where} is not a locator string or string list`);
}

/** Comma lists and one-item arrays spell the same ordered locator list. */
function normalize(value: LocatorValue): string {
  const list = typeof value === 'string' ? [value] : value;
  return JSON.stringify(list.flatMap((item) => item.split(',').map((part) => part.trim())));
}

interface SiteKeys {
  readonly contract: ReadonlySet<string>;
  readonly online: ReadonlyMap<string, LocatorValue>;
  readonly packaged: ReadonlyMap<string, LocatorValue>;
  readonly selectors: ReadonlyMap<string, LocatorValue>;
  readonly universe: ReadonlySet<string>;
}

function readSiteKeys(site: string): SiteKeys {
  const contract = new Set(getSiteSelectorContract(site)?.keys ?? []);
  const online = new Map<string, LocatorValue>();
  const packaged = new Map<string, LocatorValue>();
  const dataDir = join(CATALOG_ROOT, site, 'selector-data');
  for (const file of existsSync(dataDir) ? readdirSync(dataDir) : []) {
    const target = file.endsWith('-packaged.json') ? packaged : online;
    for (const [key, value] of Object.entries(readJsonObject(join(dataDir, file)))) {
      target.set(key, locatorValue(value, `${site}/selector-data/${file} ${key}`));
    }
  }
  const siteJson = readJsonObject(join(CATALOG_ROOT, site, 'site.json'));
  const rawSelectors = siteJson.selectors ?? {};
  if (typeof rawSelectors !== 'object' || rawSelectors === null) {
    throw new Error(`${site}/site.json selectors is not an object`);
  }
  const selectors = new Map(
    Object.entries(rawSelectors).map(([key, value]) => [
      key,
      locatorValue(value, `${site}/site.json selectors.${key}`),
    ]),
  );
  return {
    contract,
    online,
    packaged,
    selectors,
    universe: new Set([...contract, ...online.keys(), ...packaged.keys(), ...selectors.keys()]),
  };
}

function deliveryOf(
  site: string,
  key: string,
  keys: SiteKeys,
  onlineValues: Set<string>,
): Delivery {
  if (keys.contract.has(key)) return 'online';
  // Native sites read semantic keys from the packaged adapter, never the resolved one.
  if (keys.selectors.has(key)) {
    return NATIVE_SITES.has(site) ? 'packaged' : 'legacy adapter';
  }
  const copy = keys.online.has(key) ? undefined : keys.packaged.get(key);
  return copy !== undefined && onlineValues.has(normalize(copy)) ? 'bundle copy' : 'packaged';
}

function trustFile(site: string): string {
  return site === 'gemini' ? `${TRUST_DIR}/gemini1.ts or gemini2.ts` : `${TRUST_DIR}/${site}.ts`;
}

function trustFor(site: string): TrustMap | undefined {
  return Object.hasOwn(TRUST_BY_SITE, site) ? TRUST_BY_SITE[site] : undefined;
}

describe('locator trust map', () => {
  it('finds the bundled catalog sites', () => {
    expect(catalogSites).toContain('gemini');
    expect(catalogSites).toContain('grok');
  });

  it('gives every catalog site an online contract or an explicit no-online entry', () => {
    const problems = catalogSites.flatMap((site) => {
      const hasContract = getSiteSelectorContract(site) !== undefined;
      const listed = NO_ONLINE_LOCATORS.includes(site);
      if (hasContract && listed) {
        return [
          `${site} has a contract; remove it from NO_ONLINE_LOCATORS in ${TRUST_DIR}/index.ts`,
        ];
      }
      if (!hasContract && !listed) {
        return [
          `${site} has no SITE_SELECTOR_CONTRACTS entry (src/core/selectors/contracts/index.ts); add one, or add '${site}' to NO_ONLINE_LOCATORS in ${TRUST_DIR}/index.ts with a comment`,
        ];
      }
      return [];
    });
    const stale = NO_ONLINE_LOCATORS.filter((site) => !catalogSites.includes(site)).map(
      (site) => `${site} is in NO_ONLINE_LOCATORS but has no catalog site; remove it`,
    );
    expect([...problems, ...stale]).toEqual([]);
  });

  it('keeps each Gemini key in one part file', () => {
    const [first, second] = GEMINI_TRUST_PARTS;
    const both = Object.keys(first).filter((key) => Object.hasOwn(second, key));
    expect(both.map((key) => `gemini ${key} is in both gemini1.ts and gemini2.ts`)).toEqual([]);
  });

  it.each(catalogSites)('%s classifies exactly its locator keys', (site) => {
    const trust = trustFor(site);
    if (!trust) {
      throw new Error(
        `${site} has no trust map: create ${TRUST_DIR}/${site}.ts and register it in SITE_TRUST in ${TRUST_DIR}/index.ts`,
      );
    }
    const keys = readSiteKeys(site);
    const missing = [...keys.universe]
      .filter((key) => !Object.hasOwn(trust, key))
      .sort()
      .map(
        (key) =>
          `${site} ${key}: add it to ${trustFile(site)} as { tier: 'A' | 'B' | 'S6' } (choose by ${TIER_GUIDE})`,
      );
    const stale = Object.keys(trust)
      .filter((key) => !keys.universe.has(key))
      .sort()
      .map(
        (key) =>
          `${site} ${key}: no contract, selector-data or site.json selector uses it; remove it from ${trustFile(site)}`,
      );
    expect([...missing, ...stale]).toEqual([]);
  });

  it.each(catalogSites)('%s explains every key that stays packaged', (site) => {
    const trust = trustFor(site) ?? {};
    const keys = readSiteKeys(site);
    const profiles = BUNDLED_LOCATOR_SITES.some((entry) => entry.id === site)
      ? getBundledSiteSelectorView(site).profiles
      : {};
    const onlineValues = new Set(
      [...keys.contract].flatMap((key) =>
        Object.hasOwn(profiles, key) ? [normalize(profiles[key])] : [],
      ),
    );
    const unexplained = Object.entries(trust)
      .filter(
        ([key, entry]) =>
          !entry.why?.trim() &&
          keys.universe.has(key) &&
          deliveryOf(site, key, keys, onlineValues) === 'packaged',
      )
      .map(
        ([key, entry]) =>
          `${site} ${key} (${entry.tier}, packaged): add why: '…' in ${trustFile(site)} saying why it cannot go online, or admit it to the site's contract`,
      );
    expect(unexplained).toEqual([]);
  });
});
