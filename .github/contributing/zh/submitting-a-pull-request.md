# 提交 Pull Request

用简明的 Conventional Commit 标题，例如 `fix(export): 刷新后继续导出同一条 Gemini 对话`。合并时会用它作为提交标题。

用你熟悉的语言填写[四段式模板](../../pull_request_template.md)。

- **问题**　说明用户如何触发问题、看到什么、期望什么。
- **改动**　解释修复原理。跨模块时，按接口、实现、调用方的顺序给出阅读路径，把关键决策与对应测试放在一起，批量移动文件可以合并说明。
- **范围**　关联问题或获批提案。[受限问题](claiming-an-issue.md)需确认已获分配。说明受影响的站点、数据兼容性、权限或协议变化，以及留待后续的工作。只解决了部分问题时用 `Refs`。
- **验证**　注明测试提交、复现方法和修复前后的实际结果。列出命令、结果和未完成项。改动影响运行时行为时，逐项记录浏览器版本、验证层级、实际站点或模拟页及观察结果。标明缺失项、原因和补测负责人。参见[浏览器验证矩阵](../../../.agents/skills/voyager-contribute/references/browser-testing.md)。

界面改动和新功能在评审前需要可视化证据。附上脱敏的前后截图，涉及交互和时序时可附短视频。仅供 PR 使用的媒体请上传到 PR，勿提交到仓库。[录屏技能](../../../.agents/skills/record-feature-clip/SKILL.md)使用虚构数据。草稿中可以列出待验证项。

用 `bun run pr:size origin/main HEAD` 预览已提交改动的规模。叠加 PR 请改用当前层的实际基线。CI 从共同祖先计算完整差异。混合改动按非测试行数计算，纯测试改动按测试行数计算，忽略空白差异和空行。[自动准入](../../CONTRIBUTING.md)仍按 GitHub 的原始文件数和增删行数判断。

使用 AI 时请用 [pr-description](../../../.agents/skills/pr-description/SKILL.md) 撰写正文，并遵守[贡献者政策](ai-assisted-pr.md)。维护者可用 [contribution-triage](../../../.agents/skills/contribution-triage/SKILL.md) 做只读分诊。

## 提交信息格式

遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

- `feat:` - 新功能
- `fix:` - 错误修复
- `docs:` - 文档更改
- `chore:` - 维护任务
- `refactor:` - 代码重构
- `test:` - 添加或更新测试
- `perf:` - 性能优化
- `style:` - 仅格式调整
- `build:` / `ci:` - 构建系统或 CI 变更
- `deps:` - 依赖更新
- `revert:` - 回滚提交
- `ux:` - 用户体验调整

标题应控制在 100 个字符以内，scope 使用小写（见 [`commitlint.config.cjs`](../../../commitlint.config.cjs)）。

---
