/**
 * Shows the version each store serves to users, from public endpoints (no credentials).
 * Exits 1 when a store does not serve the expected version, so a release can check that
 * the previous one reached every store before the next submission.
 *
 * Usage: bun run release:stores [version]   (default: the latest v* tag)
 */
import { execFileSync } from 'node:child_process';

const CHROME_ID = 'iifacdnjakkhjjiengaffnegbndgingi';
const EDGE_ID = 'gibmkggjijalcjinbdhcpklodjkhhlne';
const AMO_SLUG = 'gemini-voyager';

interface Store {
  name: string;
  read: () => Promise<string>;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
  return response.text();
}

function field(json: unknown, path: readonly string[]): string {
  let value: unknown = json;
  for (const key of path) {
    value = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  }
  if (typeof value !== 'string') throw new Error(`no ${path.join('.')} in response`);
  return value;
}

const STORES: readonly Store[] = [
  {
    name: 'Chrome',
    // The update check Chrome itself runs against the Web Store.
    read: async () => {
      const xml = await fetchText(
        `https://clients2.google.com/service/update2/crx?response=updatecheck&prodversion=999.0&acceptformat=crx3&x=id%3D${CHROME_ID}%26uc`,
      );
      const version = /<updatecheck\b[^>]*\bversion="([^"]+)"/.exec(xml)?.[1];
      if (!version) throw new Error('no version in update check');
      return version;
    },
  },
  {
    name: 'Edge',
    read: async () =>
      field(
        JSON.parse(
          await fetchText(
            `https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${EDGE_ID}`,
          ),
        ),
        ['version'],
      ),
  },
  {
    name: 'Firefox',
    read: async () =>
      field(
        JSON.parse(await fetchText(`https://addons.mozilla.org/api/v5/addons/addon/${AMO_SLUG}/`)),
        ['current_version', 'version'],
      ),
  },
];

function latestTagVersion(): string {
  const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], {
    encoding: 'utf8',
  }).trim();
  return tag.replace(/^v/, '');
}

const expected = process.argv[2] ?? latestTagVersion();
const results = await Promise.all(
  STORES.map(async (store) => {
    try {
      return { name: store.name, version: await store.read() };
    } catch (error) {
      return { name: store.name, error: error instanceof Error ? error.message : String(error) };
    }
  }),
);

/** AMO also counts a Firefox-only hotfix of that version (`2.3.8.1`, release-firefox-hotfix.yml). */
function servesVersion(store: string, version: string, expected: string): boolean {
  if (version === expected) return true;
  return (
    store === 'Firefox' &&
    new RegExp(`^${expected.replaceAll('.', '\\.')}\\.[1-9]\\d*$`).test(version)
  );
}

let behind = 0;
for (const result of results) {
  if ('error' in result) {
    behind += 1;
    console.log(`✗ ${result.name.padEnd(8)} could not read: ${result.error}`);
  } else if (!servesVersion(result.name, result.version, expected)) {
    behind += 1;
    console.log(`✗ ${result.name.padEnd(8)} ${result.version} (expected ${expected})`);
  } else {
    console.log(`✓ ${result.name.padEnd(8)} ${result.version}`);
  }
}
if (behind > 0) {
  console.log(`\n${behind} store(s) not serving ${expected}: still in review, rejected or failed.`);
  process.exit(1);
}
