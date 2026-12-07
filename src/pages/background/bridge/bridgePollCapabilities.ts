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
  const unionOps = new Set<OpName>();

  for (const site of BRIDGE_SITES) {
    const siteGate = gate.sites[site];
    const allowed = siteGate.verdict.state === 'allowed' ? siteGate.verdict.allow : [];
    const ops: OpCapability[] = siteGate.enabled
      ? [...supportedOps]
          .filter((op) => isPolicyExemptOp(op) || (siteGate.hostPermission && allowed.includes(op)))
          .filter((op) => !unknownToServer.has(op))
          .map((name) => ({ name, v: OP_VERSIONS[name] }))
      : [];
    for (const op of ops) unionOps.add(op.name);
    sites[site] = {
      enabled: siteGate.enabled,
      policy: {
        revision: siteGate.verdict.revision ?? 0,
        state: policyLabel(siteGate.verdict),
      },
      ops,
    };
  }

  const ops: OpCapability[] = [...supportedOps]
    .filter((op) => unionOps.has(op))
    .map((name) => ({ name, v: OP_VERSIONS[name] }));

  return {
    ops,
    policy: { revision: gate.verdict.revision ?? 0, state: policyLabel(gate.verdict) },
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
