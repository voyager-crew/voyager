import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

import { compactCatalogJson } from '../../custom-vite-plugins';

it('keeps the raw catalog contract and every value, including spaces inside labels and selectors', () => {
  const { load } = compactCatalogJson();
  if (typeof load !== 'function') throw new Error('missing catalog loader');
  const addWatchFile = vi.fn();
  const read = (id: string): unknown => Reflect.apply(load, { addWatchFile }, [id]);
  const root = resolve('src/features/plugins/catalog/sites');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((path) =>
    /(?:^|[/\\])(?:site|plugin)\.json$/.test(path),
  );
  expect(files.length).toBeGreaterThan(0);
  for (const path of files) {
    const file = resolve(root, path);
    const raw = readFileSync(file, 'utf8');
    const compact = JSON.stringify(JSON.parse(raw));
    expect(read(file + '?raw'), path).toBe(`export default ${JSON.stringify(compact)};`);
    expect(addWatchFile).toHaveBeenCalledWith(file);
    expect(read(file)).toBeNull();
    expect(read(file + '?url')).toBeNull();
  }
  expect(read(root + '/example/plugins/test/style.css?raw')).toBeNull();
  expect(read('/other/sites/example/plugins/test/plugin.json?raw')).toBeNull();
});
