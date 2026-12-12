import { posix } from 'node:path';
import ts from 'typescript';

import tsconfig from '../../tsconfig.json';

const aliases = Object.entries(tsconfig.compilerOptions.paths).sort(
  ([left], [right]) => right.length - left.length,
);

function targetPath(file: string, specifier: string): string {
  const path = specifier.split(/[?#]/)[0];
  if (path.startsWith('.')) return posix.join(posix.dirname(file), path);
  for (const [pattern, [target]] of aliases) {
    if (pattern === path) return target;
    if (pattern.endsWith('/*') && path.startsWith(pattern.slice(0, -1))) {
      return posix.normalize(target.replace('*', path.slice(pattern.length - 1)));
    }
  }
  return posix.normalize(path.replace(/^\//, ''));
}

export function isLayerSource(file: string): boolean {
  return (
    file.startsWith('src/') &&
    /\.[cm]?[jt]sx?$/.test(file) &&
    !/(?:^|\/)(?:__tests__|__fixtures__)\/|\.(?:test|spec|fixtures)\.[^/]+$/.test(file)
  );
}

const BRIDGE_PLUGIN = /^src\/features\/plugins\/builtin\/([^/]+LocalBridge)(?:\/|$)/;

/** These boundaries have no remaining exceptions, including for types. */
function isForbiddenImport(file: string, target: string): boolean {
  if (file.startsWith('src/core/')) return /^src\/pages(?:\/|$)/.test(target);
  if (
    file.startsWith('src/features/bridge/page/') &&
    target.startsWith('src/features/plugins/builtin/')
  )
    return true;
  const owner = BRIDGE_PLUGIN.exec(file)?.[1];
  const dependency = BRIDGE_PLUGIN.exec(target)?.[1];
  return !!owner && !!dependency && owner !== dependency;
}

/** Shared infrastructure and codecs are independent of feature code. */
export function permitsLegacyImport(file: string, target: string): boolean {
  return (
    !isForbiddenImport(file, target) &&
    !/^src\/core\/(selectors|runtime|stars|storage|sync)\//.test(file)
  );
}

function reverseDependency(file: string, target: string, typeOnly: boolean): boolean {
  if (isForbiddenImport(file, target)) return true;
  if (typeOnly) return false;
  if (file.startsWith('src/features/')) return /^src\/pages(?:\/|$)/.test(target);
  if (!file.startsWith('src/core/')) return false;
  // Packaged site data is input to the core readers. Catalog code still belongs to features.
  return (
    /^src\/features(?:\/|$)/.test(target) &&
    !/^src\/features\/plugins\/catalog\/sites\/[^/]+\/(?:site|selector-data\/[^/]+)\.json$/.test(
      target,
    )
  );
}

function typeBindings(
  bindings: ts.NamedImportBindings | ts.NamedExportBindings | undefined,
): boolean {
  return (
    !!bindings &&
    (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((entry) => entry.isTypeOnly)
  );
}

function importPath(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + '*';
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return importPath(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const prefix = importPath(node.left);
    if (prefix !== undefined) return prefix + (importPath(node.right) ?? '*');
  }
  return undefined;
}

/** First occurrence of each reverse edge, keyed by its normalized target module. */
export function reverseImports(
  file: string,
  text: string,
  eagerImports?: Set<string>,
): Map<string, number> {
  const edges = new Map<string, number>();
  if (!isLayerSource(file)) return edges;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  function add(node: ts.Node | undefined, typeOnly = false, eager = true): void {
    if (!node) return;
    const specifier = importPath(node);
    if (!specifier) return;
    const target = targetPath(file, specifier);
    if (eager && !typeOnly) eagerImports?.add(target);
    if (reverseDependency(file, target, typeOnly) && !edges.has(target)) {
      edges.set(target, source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      add(
        node.moduleSpecifier,
        clause?.isTypeOnly || (!clause?.name && typeBindings(clause?.namedBindings)),
      );
    } else if (ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier, node.isTypeOnly || typeBindings(node.exportClause));
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal, true);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression, node.isTypeOnly);
    } else if (ts.isCallExpression(node)) {
      const {
        expression,
        arguments: [first],
      } = node;
      if (
        expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(expression) && expression.text === 'require')
      ) {
        add(first, false, expression.kind !== ts.SyntaxKind.ImportKeyword);
      } else if (
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === 'glob' &&
        ts.isMetaProperty(expression.expression) &&
        expression.expression.keywordToken === ts.SyntaxKind.ImportKeyword
      ) {
        if (first && ts.isArrayLiteralExpression(first)) {
          for (const pattern of first.elements) add(pattern, false, false);
        } else add(first, false, false);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return edges;
}

/** Check synchronous module initializers. Deferred imports form legitimate chunk boundaries. */
export function initializationCycles(graph: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const errors: string[] = [];
  const done = new Set<string>();
  const visiting = new Map<string, number>();
  const stack: string[] = [];
  function visit(file: string): void {
    if (done.has(file)) return;
    const start = visiting.get(file);
    if (start !== undefined) {
      errors.push('Circular runtime imports: ' + [...stack.slice(start), file].join(' → '));
      return;
    }
    visiting.set(file, stack.length);
    stack.push(file);
    for (const target of graph.get(file) ?? []) {
      const dependency = [
        target,
        target + '.ts',
        target + '.tsx',
        target + '/index.ts',
        target + '/index.tsx',
      ].find((path) => graph.has(path));
      if (dependency) visit(dependency);
    }
    stack.pop();
    visiting.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  return errors;
}
