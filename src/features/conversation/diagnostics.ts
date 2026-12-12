import type { ConversationReader } from '@/core/conversation/reader';
import type { DiagnosticContribution } from '@/core/services/siteCheckDiagnostics';
import type { PluginStatus } from '@/features/plugins/runtime/pluginStatus';

/** Count mounted evidence on demand. Expensive message content and identifiers stay out of reports. */
export function conversationDiagnostics(
  reader: ConversationReader,
  statuses: readonly PluginStatus[],
): DiagnosticContribution {
  const { messages, root, generating } = reader.read();
  let prompts = 0;
  let orphans = 0;
  const answered = new Set<HTMLElement>();
  for (const message of messages) {
    if (message.role === 'user') prompts++;
    else if (message.prompt) answered.add(message.prompt);
    else orphans++;
  }
  const active = statuses.filter(({ kind }) => kind === 'mounted' || kind === 'no-effect');
  const missing = active.filter(({ kind }) => kind === 'no-effect').length;
  const missedOps = active.reduce((sum, status) => sum + (status.zeroOps?.length ?? 0), 0);
  return {
    warning: (missing || missedOps) && prompts ? 'plugin-targets' : undefined,
    rows: [
      { key: 'root', value: !!root },
      { key: 'prompts', value: prompts },
      { key: 'replies', value: messages.length - prompts },
      { key: 'answered prompts', value: answered.size },
      { key: 'replies without mounted prompt', value: orphans },
      { key: 'generating', value: generating },
      { key: 'composer', value: !!reader.composer() },
      { key: 'send control', value: !!reader.sendButton() },
      { key: 'sidebar', value: !!reader.sidebar() },
      { key: 'running plugins', value: active.length },
      { key: 'plugins without targets', value: missing },
      { key: 'operations without targets', value: missedOps },
    ],
  };
}
