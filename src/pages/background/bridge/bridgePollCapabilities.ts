/**
 * Poll capability and status projections for `bridgeOwner.ts`.
 */
import {
  BRIDGE_SITES,
  type BridgeSite,
  OP_VERSIONS,
  type OpCapability,
  type OpName,
  type PolicyReport,
  type SiteBridgeStatus,
  isPolicyExemptOp,
} from '@/features/bridge/protocol';

import type { BridgeGateStatus } from './bridgePolicy';
import { policyLabel } from './bridgePollReplies';
import type { BridgeStatusData } from './bridgeRuntimeMessages';
import { DEFAULT_BRIDGE_SITE } from './bridgeSites';
import { siteSupportsOp } from './dispatcherConfig';

export interface PollCapabilitiesSnapshot {
  readonly ops: readonly OpCapability[];
  readonly policy: PolicyReport;
  readonly sites: Readonly<Record<BridgeSite, SiteBridgeStatus>>;
}

export function buildPollCapabilities(
  gate: BridgeGateStatus,
  supportedOps: ReadonlySet<OpName>,
  unknownToServer: ReadonlySet<OpName>,
): PollCapabilitiesSnapshot {
  const sites = {} as Record<BridgeSite, SiteBridgeStatus>;

  for (const site of BRIDGE_SITES) {
    const siteGate = gate.sites[site];
    const allowed = siteGate.verdict.state === 'allowed' ? siteGate.verdict.allow : [];
    const ops: OpCapability[] = siteGate.enabled
      ? [...supportedOps]
          .filter((op) => siteSupportsOp(site, op))
          .filter((op) => isPolicyExemptOp(op) || (siteGate.hostPermission && allowed.includes(op)))
          .filter((op) => !unknownToServer.has(op))
          .map((name) => ({ name, v: OP_VERSIONS[name] }))
      : [];
    sites[site] = {
      enabled: siteGate.enabled,
      policy: {
        revision: siteGate.verdict.revision ?? 0,
        state: policyLabel(siteGate.verdict),
      },
      ops,
    };
  }

  // Older peers only understand the default (ChatGPT) site. Do not advertise
  // another site's availability or policy through the legacy fields.
  const legacy = sites[DEFAULT_BRIDGE_SITE];
  const legacyGate = gate.sites[DEFAULT_BRIDGE_SITE];
  return {
    ops: legacy.ops,
    policy:
      legacyGate.enabled && legacyGate.hostPermission
        ? legacy.policy
        : { revision: legacy.policy.revision, state: 'denied' },
    sites,
  };
}

export function buildPopupSitesStatus(
  gate: BridgeGateStatus,
): NonNullable<BridgeStatusData['sites']> {
  const sites = {} as Record<
    BridgeSite,
    {
      readonly enabled: boolean;
      readonly permission: boolean;
      readonly policy: BridgeStatusData['policy'];
    }
  >;
  for (const site of BRIDGE_SITES) {
    const entry = gate.sites[site];
    sites[site] = {
      enabled: entry.enabled,
      permission: entry.hostPermission,
      policy: policyLabel(entry.verdict),
    };
  }
  return sites;
}
