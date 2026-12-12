> **🌐 语言 / Language**: [中文](#贡献指南) | [English](#contributing-to-voyager) | [Español](CONTRIBUTING_ES.md) | [Français](CONTRIBUTING_FR.md) | [日本語](CONTRIBUTING_JA.md)

---

# 贡献指南

> [!CAUTION]
> **本项目暂时不接受任何新功能的 PR。** 如果你有一个很想做的功能，请按以下流程操作：
>
> 1. **先在 [Discussions](https://github.com/voyager-crew/voyager/discussions/new?category=ideas) 发起讨论**，与维护者讨论你的想法和方案
> 2. **等待维护者同意，并确定了一个好的实现方案后**，再开始编码并提交 PR
>
> 未经讨论直接提交的新功能 PR 将被直接关闭，不予审核。感谢理解。

> [!IMPORTANT]
> **项目状态：低频维护。** 回复较慢。优先处理带测试的 PR。

> [!WARNING]
> **PR 自动准入（[`pr-gate.yml`](workflows/pr-gate.yml)）：** 维护者（[`MAINTAINERS`](MAINTAINERS)）、列在 [`APPROVED_CONTRIBUTORS`](APPROVED_CONTRIBUTORS) 的贡献者、被维护者加上 `maintainer-approved` 标签的 PR，以及 dependabot 等 CI 机器人不受限制。其他人的 PR 必须同时满足：标题为 `fix: ...` 或 `fix(scope): ...`；改动不超过 20 个文件、增删合计不超过 1000 行。不满足的 PR 会被自动关闭并留言，**文档、翻译、重构和新功能（`docs:`、`feat:` 等标题）同样如此**，所以这类改动请先在 Discussions 与维护者对齐。如果被误关，在 PR 里 @ 维护者；只有经验证的维护者重新打开才有效，其他人重开会再次被关闭。
>
> 若[准入工作流](https://github.com/voyager-crew/voyager/actions/workflows/pr-gate.yml)未运行或启动失败，准入状态待确认。维护者可按[分诊流程](../.agents/skills/contribution-triage/SKILL.md)核对。

感谢你考虑为 Voyager 做出贡献！🚀

本文档提供贡献的指南和说明。我们欢迎错误修复、文档改进和翻译等贡献（非 `fix:` 的 PR 受上方自动准入限制）。关于新功能，请务必先在 Discussions 讨论。

## 目录

- [AI 辅助 PR 政策](./contributing/zh/ai-assisted-pr.md)
- [必须流程](./contributing/zh/required-workflow.md)
- [快速开始](./contributing/zh/getting-started.md)
- [认领 Issue](./contributing/zh/claiming-an-issue.md)
- [开发环境设置](./contributing/zh/development-setup.md)
- [进行更改](./contributing/zh/making-changes.md)
- [测试策略](./contributing/zh/testing-strategy.md)
- [提交 Pull Request](./contributing/zh/submitting-a-pull-request.md)
- [代码风格](./contributing/zh/code-style.md)
- [添加 Gem 支持](./contributing/zh/adding-gem-support.md)
- [项目范围](./contributing/zh/project-scope.md)
- [获取帮助](./contributing/zh/getting-help.md)
- [许可证](./contributing/zh/license.md)

---

# Contributing to Voyager

> [!CAUTION]
> **This project is currently NOT accepting PRs for new features.** If you have a feature you'd really like to build, please follow this process:
>
> 1. **Start a [Discussion](https://github.com/voyager-crew/voyager/discussions/new?category=ideas) first** to discuss your idea and approach with the maintainer
> 2. **Wait for approval and a solid implementation plan** before writing any code or submitting a PR
>
> New feature PRs submitted without prior discussion will be closed without review. Thank you for understanding.

> [!IMPORTANT]
> **Project Status: Low Maintenance.** Expect delays in response. PRs with tests are prioritized.

> [!WARNING]
> **Automatic PR intake ([`pr-gate.yml`](workflows/pr-gate.yml)):** maintainers ([`MAINTAINERS`](MAINTAINERS)), contributors listed in [`APPROVED_CONTRIBUTORS`](APPROVED_CONTRIBUTORS), PRs a maintainer labeled `maintainer-approved`, and CI bots such as dependabot are not limited. Everyone else's PR must have a `fix: ...` or `fix(scope): ...` title and change no more than 20 files and 1,000 added plus deleted lines. Anything else is closed automatically with a comment, **including docs, translation, refactor and feature PRs (`docs:`, `feat:` and similar titles)**, so align with a maintainer in Discussions first. If a PR was closed by mistake, tag a maintainer on it; only a verified maintainer can reopen it, and reopening by anyone else is closed again.
>
> If [PR Gate](https://github.com/voyager-crew/voyager/actions/workflows/pr-gate.yml) is missing or fails to start, admission is unconfirmed. Maintainers can use the [triage procedure](../.agents/skills/contribution-triage/SKILL.md) to assess the PR.

Thank you for considering contributing to Voyager! 🚀

This document provides guidelines and instructions for contributing. We welcome bug fixes, documentation improvements, and translations (PRs without a `fix:` title are subject to the automatic intake above). For new features, please discuss in Discussions first.

## Table of Contents

- [AI-Assisted PR Policy](./contributing/en/ai-assisted-pr.md)
- [Required Workflow](./contributing/en/required-workflow.md)
- [Getting Started](./contributing/en/getting-started.md)
- [Claiming an Issue](./contributing/en/claiming-an-issue.md)
- [Development Setup](./contributing/en/development-setup.md)
- [Making Changes](./contributing/en/making-changes.md)
- [Testing Strategy](./contributing/en/testing-strategy.md)
- [Submitting a Pull Request](./contributing/en/submitting-a-pull-request.md)
- [Code Style](./contributing/en/code-style.md)
- [Adding Gem Support](./contributing/en/adding-gem-support.md)
- [Project Scope](./contributing/en/project-scope.md)
- [Getting Help](./contributing/en/getting-help.md)
- [License](./contributing/en/license.md)
