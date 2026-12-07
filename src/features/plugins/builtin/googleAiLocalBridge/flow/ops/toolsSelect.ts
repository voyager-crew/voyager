/**
 * `tools.select` (leased) for Google Flow (`flow.google.com`):
 * toggles `Flow 智能体` (`agent` / `flow-agent`) and/or opens Flow Tools (`tools`).
 */
import type { ToolsSelectParams, ToolsSelectResult } from '@/features/bridge/protocol';

import { budgetRemaining } from '../../shared/opContext';
import type { SiteOpContext } from '../../shared/runtime';
import { findFlowAgentToggle, findFlowToolsTrigger, isFlowAgentActive } from '../pageReaders';

const TOOL_SWITCH_TIMEOUT_MS = 5_000;

function canonicalFlowTool(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (norm === 'flow-agent' || norm === 'flow_agent' || norm === 'flowagent') return 'agent';
  if (norm === 'flow-tools' || norm === 'flow_tools') return 'tools';
  return norm;
}

export async function runFlowToolsSelect(
  { ctx }: SiteOpContext,
  params: ToolsSelectParams,
): Promise<ToolsSelectResult> {
  const requested = [...new Set(params.tools.map(canonicalFlowTool))];
  const agentBtn = findFlowAgentToggle();
  const toolsTrigger = findFlowToolsTrigger();

  const available: string[] = [];
  if (agentBtn) available.push('agent');
  if (toolsTrigger) available.push('tools');

  const missing = requested.filter((t) => !available.includes(t));
  if (missing.length > 0) {
    return ctx.fail('menu-not-found', `Requested Flow tool not found: ${missing.join(', ')}.`, {
      missing,
      available,
    });
  }

  let changed = false;
  if (agentBtn) {
    const wantAgent = requested.includes('agent');
    const currentAgent = isFlowAgentActive(agentBtn);
    if (wantAgent && !currentAgent) {
      ctx.click(agentBtn);
      changed = true;
      await ctx.waitFor(() => (isFlowAgentActive(agentBtn) ? true : null), {
        timeoutMs: budgetRemaining(ctx, TOOL_SWITCH_TIMEOUT_MS),
      });
    } else if (!wantAgent && params.exclusive && currentAgent) {
      ctx.click(agentBtn);
      changed = true;
      await ctx.waitFor(() => (!isFlowAgentActive(agentBtn) ? true : null), {
        timeoutMs: budgetRemaining(ctx, TOOL_SWITCH_TIMEOUT_MS),
      });
    }
  }

  if (requested.includes('tools') && toolsTrigger) {
    if (!location.pathname.includes('/tools')) {
      const href = toolsTrigger.getAttribute('href');
      if (href) ctx.allowRoute(href.split(/[?#]/)[0]);
      else ctx.allowRoute(`${location.pathname.replace(/\/$/, '')}/tools`);
      ctx.click(toolsTrigger);
      changed = true;
    }
  }

  const active: string[] = [];
  if (agentBtn && isFlowAgentActive(agentBtn)) active.push('agent');
  if (location.pathname.includes('/tools')) active.push('tools');

  return {
    requested,
    active,
    available,
    changed,
    evidence: { route: location.pathname },
  };
}
