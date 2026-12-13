// Opt-in experiment for #1133. Run from the repo root with dependencies outside the extension.
import { build } from 'esbuild';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

if (!process.argv[2])
  throw new Error(
    'Pass a directory containing the optional dependencies. See bench/mermaid/README.md.',
  );
const deps = createRequire(resolve(process.argv[2], 'package.json'));
const project = createRequire(import.meta.url);
const { chromium } = deps('playwright-core');
const out = resolve(process.argv[3] ?? 'output/mermaid');
await mkdir(out, { recursive: true });

const engines = {
  mermaid11: {},
  mermaid9: { mermaid: 'mermaid-legacy' },
  pele: {
    '@/pages/mermaidRenderer/render': './bench/mermaid/pele.ts',
    'pele/lazy': deps.resolve('pele/lazy'),
  },
};

// The image fallback only runs on extension origins. Exercise it with the renderer's CSP.
async function buildFixture(root) {
  await writeFile(
    join(root, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Voyager diagram benchmark',
      version: '1.0',
      background: { service_worker: 'background.js' },
    }),
  );
  await writeFile(join(root, 'background.js'), '');
  const html = await readFile('src/pages/mermaidRenderer/index.html', 'utf8');
  for (const [engine, alias] of Object.entries(engines)) {
    const outdir = join(root, engine);
    await build({
      entryPoints: { entry: 'bench/mermaid/browser.ts' },
      alias,
      outdir,
      format: 'esm',
      bundle: true,
      minify: true,
      splitting: true,
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    await writeFile(join(outdir, 'index.html'), html.replace('./index.ts', './entry.js'));
  }
}

async function compare(context, origin, engine) {
  const page = await context.newPage();
  page.on('pageerror', (error) => process.stderr.write(error.message + '\n'));
  await page.goto(origin + engine + '/index.html');
  await page.waitForFunction(() => window.compareDiagrams, null, { timeout: 5000 });
  const samples = await page.evaluate(() => window.compareDiagrams.samples);
  const results = [];
  for (const [name, code] of Object.entries(samples)) {
    const prefix = join(out, engine + '-' + name);
    const result = {
      name,
      ...(await page.evaluate((source) => window.compareDiagrams.measure(source), code)),
    };
    results.push(result);
    if (result.error) continue;
    for (const theme of ['light', 'dark']) {
      await page.evaluate((theme) => window.compareDiagrams.show(theme), theme);
      await page.locator('main').screenshot({ path: prefix + '-' + theme + '.png' });
    }
    if (!result.hasExport) continue;
    const png = await page.evaluate(() => window.compareDiagrams.exportImage());
    result.png = png.startsWith('data:image/png;');
    if (result.png)
      await writeFile(prefix + '-export.png', Buffer.from(png.split(',')[1], 'base64'));
    await page.pdf({ path: prefix + '.pdf', format: 'A4', printBackground: true });
  }
  await page.close();
  return results;
}

const root = await mkdtemp(join(tmpdir(), 'voyager-diagrams-'));
let context;
try {
  await buildFixture(root);
  context = await chromium.launchPersistentContext('', {
    executablePath: process.env.CHROME || chromium.executablePath(),
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root],
  });
  await context.route(/^https?:/, (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const origin = new URL('.', worker.url()).href;
  const report = {
    chromium: context.browser().version(),
    mermaid11: project('mermaid/package.json').version,
    mermaid9: project('mermaid-legacy/package.json').version,
    pele: deps('pele/package.json').version,
    results: {},
  };
  for (const name of Object.keys(engines)) {
    report.results[name] = await compare(context, origin, name);
  }
  await writeFile(join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await context?.close();
  await rm(root, { recursive: true, force: true });
}
