import { isProductionFile, relativeFilename } from './baseline.mjs';

/** Production files in the content scripts and plugin runtime, which run on host pages. */
export function isHostPageFile(filename) {
  return (
    isProductionFile(filename) &&
    /^src\/(?:pages\/content|features\/plugins)\//.test(relativeFilename(filename))
  );
}

export function isRawIsTrustedTarget(filename) {
  return isProductionFile(filename) && relativeFilename(filename) !== 'src/core/utils/userEvent.ts';
}

/** Declaration files describe modules, such as `declare module '*.css'`, whose shape is not ours. */
export function isProductionSource(filename) {
  return isProductionFile(filename) && !filename.endsWith('.d.ts');
}

/** True when `name` at `node` refers to the global, not a local binding or import. */
function isGlobal(node, name, sourceCode) {
  if (node?.type !== 'Identifier' || node.name !== name) return false;
  for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
    const found = scope.set.get(name);
    if (found) return found.defs.length === 0;
  }
  return true;
}

function memberName(node) {
  if (node?.type !== 'MemberExpression') return undefined;
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'Literal') return String(node.property.value);
  return undefined;
}

function isGlobalMember(node, owners, name, sourceCode) {
  return (
    memberName(node) === name && owners.some((owner) => isGlobal(node.object, owner, sourceCode))
  );
}

function isLocation(node, sourceCode) {
  return (
    isGlobal(node, 'location', sourceCode) ||
    isGlobalMember(node, ['window', 'document', 'globalThis', 'self'], 'location', sourceCode)
  );
}

const RELOAD_METHODS = new Set(['reload', 'assign', 'replace']);

export function collectFullPageReloads(node, sourceCode) {
  if (node.type === 'CallExpression') {
    const callee = node.callee;
    return RELOAD_METHODS.has(memberName(callee)) && isLocation(callee.object, sourceCode)
      ? [node]
      : [];
  }
  const target = node.left;
  const assignsLocation =
    isLocation(target, sourceCode) ||
    (memberName(target) === 'href' && isLocation(target.object, sourceCode));
  return assignsLocation ? [node] : [];
}

const GLOBAL_OBJECTS = ['window', 'globalThis', 'self'];

export function collectHostRequests(node, sourceCode) {
  const callee = node.callee;
  if (node.type === 'NewExpression') {
    return isGlobal(callee, 'XMLHttpRequest', sourceCode) ||
      isGlobalMember(callee, GLOBAL_OBJECTS, 'XMLHttpRequest', sourceCode)
      ? [node]
      : [];
  }
  return isGlobal(callee, 'fetch', sourceCode) ||
    isGlobalMember(callee, GLOBAL_OBJECTS, 'fetch', sourceCode)
    ? [node]
    : [];
}

export function collectRawIsTrusted(node) {
  return !node.computed && node.property.type === 'Identifier' && node.property.name === 'isTrusted'
    ? [node]
    : [];
}

export function collectDefaultExports(node) {
  if (node.type === 'ExportDefaultDeclaration') return [node];
  return node.specifiers.some(
    (specifier) =>
      (specifier.exported.type === 'Identifier'
        ? specifier.exported.name
        : specifier.exported.value) === 'default',
  )
    ? [node]
    : [];
}

function stringValue(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return undefined;
}

function lacksPrefix(node) {
  const value = stringValue(node);
  return (
    value !== undefined && value.split(/\s+/).some((token) => token && !token.startsWith('gv-'))
  );
}

export function collectUnprefixedClasses(node) {
  if (node.type === 'AssignmentExpression') {
    return memberName(node.left) === 'className' && lacksPrefix(node.right) ? [node.right] : [];
  }
  const method = memberName(node.callee);
  if (memberName(node.callee.object) !== 'classList') return [];
  if (method === 'add') return node.arguments.filter(lacksPrefix);
  if (method === 'toggle') return node.arguments.slice(0, 1).filter(lacksPrefix);
  return [];
}

const PLUGIN_ENGINE_DIRECTORIES =
  /^src\/features\/plugins\/(?:runtime|verbs|manifest|sites|remote|builtin)\//;

/** Production engine, primitive, site and catalog code, which handles manifest and host strings. */
export function isPluginEngineFile(filename) {
  return isProductionFile(filename) && PLUGIN_ENGINE_DIRECTORIES.test(relativeFilename(filename));
}

const HTML_PROPERTIES = new Set(['innerHTML', 'outerHTML']);
const HTML_METHODS = new Set(['insertAdjacentHTML', 'createContextualFragment']);
const DOCUMENT_WRITES = new Set(['write', 'writeln']);
const INERT_PARSE_TYPES = new Set(['text/xml', 'application/xml', 'image/svg+xml']);

export function collectHtmlSinks(node, sourceCode) {
  if (node.type === 'AssignmentExpression') {
    return HTML_PROPERTIES.has(memberName(node.left)) ? [node] : [];
  }
  const method = memberName(node.callee);
  if (HTML_METHODS.has(method)) return [node];
  if (DOCUMENT_WRITES.has(method)) {
    const owner = node.callee.object;
    return isGlobal(owner, 'document', sourceCode) ||
      isGlobalMember(owner, GLOBAL_OBJECTS, 'document', sourceCode)
      ? [node]
      : [];
  }
  if (method === 'parseFromString') {
    const type = stringValue(node.arguments[1]);
    return type !== undefined && INERT_PARSE_TYPES.has(type) ? [] : [node];
  }
  return [];
}
