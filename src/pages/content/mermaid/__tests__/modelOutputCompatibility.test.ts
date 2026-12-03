import { describe, expect, it } from 'vitest';

import { renderMermaidDocument } from '@/pages/mermaidRenderer/render';

import { normalizeMermaidCode } from '../source';

describe('model-output Mermaid compatibility', () => {
  it.each([
    `sequenceDiagram
      participant 你 as 🐂 逼的你
      participant 系统 as 崩溃的核心服务器
      激活->>你:
      你->>系统: SSH登录/看日志/改配置
      系统-->>你: 瞬间恢复正常
      deactivate 你`,
    `graph LR
      subgraph 流量层 (日活十亿)
        User[用户请求] --> DNS[智能DNS/CDN]
      end
      subgraph 数据与存储 (万无一失)
        DNS --> DB[(分布式数据库 - 三地五中心)]
      end`,
    `sequenceDiagram
      participant 用户
      participant 系统
      用户->>系统: SSH 登录并检查日志
      系统-->>用户: 服务恢复正常`,
  ])('normalizes into a diagram the renderer draws', async (code) => {
    const result = await renderMermaidDocument({
      id: 'mermaid-model-output',
      code: normalizeMermaidCode(code),
      theme: 'light',
      palette: 'neutral',
      lightExport: false,
    });

    expect(result.errorMessage).toBeNull();
    expect(result.svg).toMatch(/^<svg[\s>]/);
  });
});
