import JSZip from 'jszip';
import { appendFileSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const browsers = ['chrome', 'firefox', 'safari', 'edge'];

function readBuild(dir) {
  const files = new Map();
  function visit(name) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const child of readdirSync(path).sort()) visit(posix.join(name, child));
    } else if (stat.isFile()) {
      files.set(name, readFileSync(path));
    } else {
      throw new Error('Unexpected bundle entry: ' + name);
    }
  }
  visit('');
  return files;
}

// CRXJS injects a tiny script whose dynamic import is required on every load.
// Other dynamic imports are features loaded on demand.
function loaderEntry(source) {
  const entries = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (
        arg &&
        ts.isCallExpression(arg) &&
        /^(chrome|browser)\.runtime\.getURL$/.test(arg.expression.getText(source)) &&
        arg.arguments[0] &&
        ts.isStringLiteral(arg.arguments[0])
      ) {
        entries.push(arg.arguments[0].text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (entries.length !== 1) throw new Error('Unknown content loader: ' + source.fileName);
  return entries[0];
}

function imports(name, bytes, loader) {
  if (!name.endsWith('.js') && !name.endsWith('.mjs')) return [];
  const source = ts.createSourceFile(
    name,
    bytes.toString(),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  if (source.parseDiagnostics.length) throw new Error('Cannot parse ' + name);
  const deps = [];
  for (const stmt of source.statements) {
    if (!(ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) || !stmt.moduleSpecifier)
      continue;
    const specifier = stmt.moduleSpecifier.text;
    if (!/^\.{1,2}\//.test(specifier)) throw new Error('Unresolved import in ' + name);
    deps.push(posix.join(posix.dirname(name), specifier));
  }
  if (loader) deps.push(loaderEntry(source));
  return deps;
}

export async function measureBundle(dir) {
  const files = readBuild(dir);
  function read(name) {
    if (!files.has(name)) throw new Error('Missing bundle file: ' + name);
    return files.get(name);
  }
  const manifest = JSON.parse(read('manifest.json').toString());
  const content = manifest.content_scripts.flatMap(({ js = [], css = [] }) => [...js, ...css]);
  const { scripts, service_worker } = manifest.background;
  const background = service_worker ? [service_worker] : scripts;
  const loaders = new Set(content.filter((name) => /-loader-[\w-]+\.js$/.test(name)));
  if (!loaders.size || !background?.length) {
    throw new Error('Missing content loader or background entry in manifest');
  }

  function graphBytes(roots) {
    const paths = new Set(roots);
    let size = 0;
    // Iterating a Set also visits new dependencies. Shared imports and cycles count once.
    for (const name of paths) {
      const data = read(name);
      size += data.length;
      for (const dependency of imports(name, data, loaders.has(name))) paths.add(dependency);
    }
    return size;
  }

  const zip = new JSZip();
  let unpacked = 0;
  for (const [name, bytes] of files) {
    unpacked += bytes.length;
    zip.file(name, bytes, { createFolders: false });
  }
  return {
    content: graphBytes(content),
    background: graphBytes(background),
    unpacked,
    zip: (
      await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      })
    ).length,
  };
}

export function checkBudget(target, actual, limits) {
  const lines = [
    '### ' + target + ' extension size (bytes)',
    '',
    '| Metric | Actual | Limit | Remaining |',
    '| --- | ---: | ---: | ---: |',
  ];
  let passed = true;
  for (const [metric, value] of Object.entries(actual)) {
    const cap = limits?.[metric];
    if (!Number.isSafeInteger(cap) || cap < 1)
      throw new Error('Invalid budget: ' + target + '.' + metric);
    if (value > cap) passed = false;
    lines.push('| ' + [metric, value, cap, cap - value].join(' | ') + ' |');
  }
  return { passed, report: lines.join('\n') + '\n\n' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const targets = process.argv.slice(2);
  const limits = JSON.parse(
    readFileSync(new URL('./bundle-size-budget.json', import.meta.url), 'utf8'),
  );
  for (const target of targets.length ? targets : browsers.slice(0, 3)) {
    if (!browsers.includes(target)) throw new Error('Unknown browser: ' + target);
    const actual = await measureBundle('dist_' + target);
    const { passed, report } = checkBudget(target, actual, limits[target]);
    console.log(report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
    if (!passed) {
      console.error('Bundle exceeds its budget. See scripts/bundle-size.md.');
      process.exitCode = 1;
    }
  }
}
