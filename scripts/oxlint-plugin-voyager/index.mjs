import { baselinedRule, isProductionFile, isTestCode } from './baseline.mjs';
import { collectDoubleCasts } from './double-cast.mjs';
import {
  collectDefaultExports,
  collectFullPageReloads,
  collectHtmlSinks,
  collectHostRequests,
  collectRawIsTrusted,
  collectUnprefixedClasses,
  isHostPageFile,
  isPluginEngineFile,
  isProductionSource,
  isRawIsTrustedTarget,
} from './production-rules.mjs';
import { collectSleeps } from './sleeps.mjs';
import { collectTimeouts, collectUnlinkedSkips } from './test-api.mjs';
import { collectUnforgeableStubs } from './unforgeable-stub.mjs';

export default {
  meta: { name: 'voyager' },
  rules: {
    'no-real-sleep-in-tests': baselinedRule(
      'voyager/no-real-sleep-in-tests',
      'Advance fake timers or await the event the code emits instead of sleeping on real time.',
      collectSleeps,
    ),
    'no-per-test-timeout': baselinedRule(
      'voyager/no-per-test-timeout',
      'Keep the shared test timeout; advance fake timers or await completion instead of extending a test timeout.',
      collectTimeouts,
    ),
    'no-unlinked-skip': baselinedRule(
      'voyager/no-unlinked-skip',
      'Link the quarantine with a // quarantine: #<issue> comment on the same or preceding line, or enable the test.',
      collectUnlinkedSkips,
    ),
    'no-double-cast': baselinedRule(
      'voyager/no-double-cast',
      'Parse the value into the type with a type guard or narrowing instead of forcing it through unknown.',
      collectDoubleCasts,
      { targetsFile: isProductionFile, nodeTypes: ['TSAsExpression', 'TSTypeAssertion'] },
    ),
    'no-unforgeable-global-stub': baselinedRule(
      'voyager/no-unforgeable-global-stub',
      'Move the test page with setPageUrl() or count reloads with watchFullPageLoads() from @/tests/pageUrl: the VM pools run tests in a browser realm, which cannot redefine location, window, document or top.',
      collectUnforgeableStubs,
      { targetsFile: isTestCode },
    ),
    'no-full-page-reload': baselinedRule(
      'voyager/no-full-page-reload',
      "Navigate with the host's in-app links or History API/router events; a full page load needs the owner's explicit approval (then raise this file's allowance in scripts/oxlint-plugin-voyager/baseline.json).",
      collectFullPageReloads,
      { targetsFile: isProductionFile, nodeTypes: ['CallExpression', 'AssignmentExpression'] },
    ),
    'no-unapproved-host-request': baselinedRule(
      'voyager/no-unapproved-host-request',
      "Voyager reads host data from the requests the page sends itself; a new request to a host site's endpoint needs the owner's explicit approval (then raise this file's allowance in scripts/oxlint-plugin-voyager/baseline.json).",
      collectHostRequests,
      { targetsFile: isHostPageFile, nodeTypes: ['CallExpression', 'NewExpression'] },
    ),
    'no-raw-is-trusted': baselinedRule(
      'voyager/no-raw-is-trusted',
      "Tell a person's input from a script's with isUserEvent (src/core/utils/userEvent.ts) so tests can mock it.",
      collectRawIsTrusted,
      { targetsFile: isRawIsTrustedTarget, nodeTypes: ['MemberExpression'] },
    ),
    'no-default-export': baselinedRule(
      'voyager/no-default-export',
      'Use a named export.',
      collectDefaultExports,
      {
        targetsFile: isProductionSource,
        nodeTypes: ['ExportDefaultDeclaration', 'ExportNamedDeclaration'],
      },
    ),
    'gv-class-prefix': baselinedRule(
      'voyager/gv-class-prefix',
      'Prefix classes Voyager adds with gv-; when toggling a class the host page owns, suppress this line with a comment naming the host.',
      collectUnprefixedClasses,
      { targetsFile: isHostPageFile, nodeTypes: ['CallExpression', 'AssignmentExpression'] },
    ),
    'no-html-sink': baselinedRule(
      'voyager/no-html-sink',
      'Plugin code builds DOM with createElement/textContent; HTML strings from manifests, catalogs or hosts are an injection path (DECISIONS C2).',
      collectHtmlSinks,
      { targetsFile: isPluginEngineFile, nodeTypes: ['CallExpression', 'AssignmentExpression'] },
    ),
  },
};
