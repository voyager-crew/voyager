# 插件分发决定（D1-D21、回滚、商店政策）

插件分发方案（2026-09-07 定稿，已实现）中仍然约束代码的决定。这里只记**定了什么、为什么**；机制看各条指向的代码。编号沿用原方案，代码注释里的 `plan D7`、`C1` 指的就是这里，不要改号或删号。

一句话：站点知识和插件是数据，走远程通道，合并到 `main` 即发布；原语、引擎和无法参数化的 builtin 是代码，随本体发版。

## 1. 已定决策

D15 原方案未使用。

| #   | 决策         | 结论与理由                                                                                                                                                                                                                                    |
| --- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 目录仓库     | 目录在主仓 `catalog/`，按站点目录分配 CODEOWNERS，与引擎同 PR、同 CI、同发版。退役的 `../voyager-plugins` 不再是来源                                                                                                                          |
| D2  | 分发地址     | `voyager.nagi.fun/catalog/hosts/<host>.json`，**不签名**：目录只含 CSS/JSON，使用前校验净化，HTTPS，缓存绑定扩展版本，可经 `revoked` 撤回；能改文件的人已经能改发布本身，签名不缩小信任面。发布链路若脱离仓库 CI，再补签名                    |
| D3  | 文件粒度     | 每个具体 host 一个文件，路径由 `location.host` 直接算出，不发索引请求（`hostCatalogFileUrl`）                                                                                                                                                 |
| D4  | 拉取触发     | 没有后台定时器。页面上有已启用插件指向该 host，或该站点有打包定位数据时才检查；手动检查发 `force`（`hostCatalogPolicy.ts`）                                                                                                                   |
| D5  | 阈值         | 1h / 6h / 24h / 仅手动，默认 6h；「在线更新」默认开；两者在 sync，随设置备份（`hostCatalogSettings.ts`）                                                                                                                                      |
| D6  | 合并优先级   | 按 id 合并（`mergePluginRecords`），远程权威时只按 `revoked` 撤回，缺席不下架，因为构建漏掉插件不能导致卸载。**不用版本高者胜**：revert 必须能生效                                                                                            |
| D7  | 应用时机     | CSS 与 domOps 更新即时重挂载；含 `native` op 的已挂载插件冻结在当前版本，下次整页加载才切换，因为第一方代码可能持有 UI 状态（`catalogReloadPlan.ts`）。本地插件重新导入同样适用                                                               |
| D8  | 兼容判定     | 不满足要求的插件显示但禁用并给原因，不隐藏（`runtime/pluginStatus.ts`）。新加的状态遵循同一原则                                                                                                                                               |
| D9  | 原语演进     | 只增不改：新参数必须可选，破坏性变更起新名字，语义键只增不删不改义。`paramsBaseline.json` 与 `verbs/contracts.test.ts` 强制执行，`verbs/publishedPrimitives.json` 防止整个原语被删；未发布的写 `next`，`bun run bump` 落版本                  |
| D10 | 首发原语     | 首发 `formulaCopy`、`vimInput`、`turnNavigator`。ChatGPT 导出和临时对话交接留 builtin；Claude 用量 builtin 已退役（`builtin/claudeUsage` 头注释）。之后的原语见 `verbs/`                                                                      |
| D11 | 可见性       | popup 显示插件版本，目录更新后显示角标（`gvPluginSeenVersions`，按设备、不备份），清单 `changelog` 写一行说明                                                                                                                                 |
| D12 | 健康信号     | 适配器 `userTurn` 已命中而插件目标为零、DOM 静默一段时间后才标「本页无效果」；纯 CSS 插件豁免（`runtime/healthMonitor.ts`）。默认开启的官方插件可用 `healthTracking: false` 退出，免得每个页面多一个 body 观察者                              |
| D13 | 隐私         | 打开远程通道的同一变更里更新隐私契约、站内隐私页和商店描述。文案限定为「插件目录」，不承诺「不连接任何服务器」                                                                                                                                |
| D14 | 站点定位     | 全部受支持站点（含 Gemini Enterprise 与 AI Studio）的页面定位数据走同一个目录通道和在线更新开关；按 D21 分级，官方 native 插件及协议仍打包。分级规则见 `TrustTier`（[core/selectors/trust/types.ts](../../../core/selectors/trust/types.ts)） |
| D16 | 新站点       | 远程只更新包里已有的站点，新站点随本体发版：「清单 matches → 用户授权 → 注入内容脚本 → PluginHost 拉取」这条链决定远程无法引入新 host                                                                                                         |
| D17 | 校验实现     | 不引入 zod 等 schema 库；清单、`site.json`、原语 params 都是手写 guard，发布的 JSON schema 由测试与 guard 对齐                                                                                                                                |
| D18 | matches 归属 | 插件的 `matches` 必须是站点 `matches` 的子集（`patternWithin`），`plugin:check` 与 `catalog:build` 都校验                                                                                                                                     |
| D19 | 拉取失败     | 失败退避照抄公告服务：30 分钟起、翻倍、24 小时封顶；下次检查 = 上次尝试 + max(阈值, 退避)，退避不会让检查更频繁（`hostCatalogBackoffMs`）                                                                                                     |
| D20 | 远程覆盖范围 | 远程不能覆盖 builtin、包内官方 id 和只来自本构建的 id，第一方代码的作用范围与设置不能被远程改写；`local.*` 合并在最后、在 kill switch 之外（`sources/defaultSources.ts`）                                                                     |
| D21 | 定位信任分级 | Tier A/Tier B 与 mount rule 见 `TrustTier`（[types.ts](../../../core/selectors/trust/types.ts)），逐 key 分级见 [trust map](../../../core/selectors/trust/index.ts)                                                                           |

## 10. 回滚

- 远程内容：revert 主仓提交，Pages 重新部署并 purge CDN。已随 bundle 发布的插件不会因缺席被移除，必须把旧 id 加入站点的 `revoked.json`；重新发布已撤回的 id 时先从 `revoked.json` 移除。
- 站点定位数据：
  1. 在 main 修好该站点的片段，保留失败的 DOM fixture；提交后第一父链的 `catalogRevision` 必须变大。
  2. 跑相关测试和 `bun run catalog:build`，逐个检查受影响 host 文件的 revision、`site.locators` 键和大小上限。
  3. 经 Pages workflow 发布，purge 每个受影响的 `/catalog/hosts/<host>.json` CDN 缓存，再请求这些 URL 确认。
  4. 客户端在下次检查并刷新页面后生效。要撤回全部修复，发布更新的 host 文件：`site.locators` 缺省或为空，**并且**每个被接纳的 `site.selectors` 值恢复成包内值；只清空 `site.locators` 时语义键修复仍然生效。撤回要一直保留在之后的发布里，直到有评审过的修复替代。已经完成的操作无法撤回。
  5. 用户本地关闭「在线更新」并刷新，即恢复包内 profile 和基线语义读取，不清用户数据和目录缓存。
- 商店审核兜底：`VOYAGER_PLUGIN_CATALOG_REMOTE=off` 编出从不连接目录的构建（C6）。

## 11. 商店政策结论（2026-09-07 调研，含原文出处）

### 11.1 结论

- **Chrome**：远程 JSON/CSS 明确允许，Remotely Hosted Code 的定义「不包括数据或 JSON、CSS 之类」。红线是解释器：「构建解释器执行从远程获取的复杂命令，即使这些命令以数据形式获取」属违规。出处：[MV3 additional requirements](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)。
- **Firefox AMO**：[Add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) 只禁止加载远程代码执行，但审核指南的即拒表里有一条「add-on makes use of remote CSS scripts … Reject Immediately」（[Review Decision](https://wiki.mozilla.org/Add-ons/Reviewers/Guide/Review_Decision)，2024-09-27 修订）。上下文是与 `innerHTML`、`dangerouslySetInnerHTML` 并列的「未净化远程内容进 DOM」，不是把 CSS 当代码，但它是活的审核项。判定：中等信心可过，按会被审核员命中来准备。
- **源码提交政策**：远程资源（如数据文件）不得用于掩盖扩展逻辑，不得基于外部资源做控制流决策。
- **先例**：uBlock Origin（AMO 推荐，远程过滤规则由内置引擎解释）、Stylus、Stylish 均在架。Dark Reader 当前源码无运行时远程拉取，不算先例。

### 11.2 由此新增的硬约束

| #   | 约束                                                                                                                                                                      | 落点                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | 清单是无序集合，不含条件、循环、顺序依赖；`params` 是配置，不是指令                                                                                                       | 原语 params 评审项；guard 把 params 限为有界纯 JSON。不按字段名机械拒绝：`yieldWhen` 这类选择器参数是数据。本地导入 gate 只能比它更严 |
| C2  | 远程内容进 DOM 只走 `textContent` 和属性 API                                                                                                                              | oxlint `voyager/no-html-sink`；`setAttribute` 名字走白名单，值不得含外部 URL（`manifest/sinkGuards.ts`）                              |
| C3  | CSS 什么也不加载                                                                                                                                                          | `styleSheetIssue`（`manifest/sinkGuards.ts`）                                                                                         |
| C4  | 远程通道有用户可关的开关（D5）；商店文案照 uBO 模板写明「插件目录只在更新时连接 voyager.nagi.fun，关闭在线更新后停止自动目录请求，仍可手动检查」，范围限定插件目录（D13） | 隐私页与商店描述                                                                                                                      |
| C5  | Firefox `data_collection_permissions: { "required": ["none"] }`                                                                                                           | `vite.config.firefox.ts`                                                                                                              |
| C6  | 远程开关构建期可配：AMO 若拒绝，Firefox 先以快照模式发布，其他浏览器不受影响                                                                                              | `VOYAGER_PLUGIN_CATALOG_REMOTE=off`（`remote/config.ts`）                                                                             |
| C7  | `data_collection_permissions` 保持 `none`；文案写明请求内容与频率（仅 IP/UA，按 D5 阈值）；AMO 若不认，以 C6 快照模式发布 Firefox                                         | 隐私文案。AMO 是否把仅带 IP/UA 的目录请求视为数据收集，仍待验证                                                                       |
