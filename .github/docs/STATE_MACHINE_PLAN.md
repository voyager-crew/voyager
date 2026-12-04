# 显式状态机：改造范围与插件路线

**结论：有生命周期的功能用包内 TypeScript 的状态机运行时 `startMachine`；暂不让插件 JSON 表达状态（阶段 B，见 §4）。** 运行时已经承担了「按状态拥有和清理效果、事件串行、过期回调失效」这些最难的部分。scripted tier 只作为本地创造在 Chrome/Edge 上运行，目录插件不能带脚本，所以它不是状态化插件的出路。

## 1. 为什么做

状态分散在多个 boolean、timer 和可空字段里时，字段之间会出现非法组合，异步回调也可能在功能已经进入下一阶段后才回来。

审计后决定**不改**的（免得反复讨论）：

| 模块                                          | 理由                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `src/features/timeline/TimelineNavigation.ts` | `isScrolling` 与 `isNavigating` 正交，可同时为真；已有 generation 丢弃过期回调             |
| `src/pages/content/chatInput/vimMode.ts`      | 三个字段正交，由 `reconcileListener` 统一                                                  |
| `src/features/plugins/runtime/PluginHost.ts`  | 已有 generation、opChain、ReleaseLedger，换成单一 phase 会丢信息                           |
| `GoogleDriveSyncService`、`DataBackupService` | `SyncState` 部分字段会持久化，属受保护格式；备份服务是带版本号的写队列，不是阶段流程       |
| `src/features/folder/owner/`                  | 已是 command + 纯 reducer，由 background 作唯一写入方                                      |
| 其余 primitive、内容模块与 builtin            | 只是挂载/拆除加去抖、正交开关，或已有 generation/revision 守卫；句柄由 `scope.effect` 管理 |

## 2. 运行时契约

契约写在 `src/features/plugins/runtime/stateMachine.ts` 的文件头，测试在 `stateMachine.test.ts`，以代码为准。现有使用者用 `git grep -n "startMachine(" -- src ':!*.test.ts'` 查。

何时用哪一个：

- 功能只是挂载与拆除（样式、observer、监听、去抖），`PluginScope` 足够，关闭即整体拆除。
- 功能有一个异步结果可能比所在阶段活得更久，而且关闭或换阶段时要按阶段决定这个结果的去留，用 `startMachine`，每个阶段一个 scope，离开阶段即作废迟到的回调。例子：批量删除（确认中、执行中）、导出选择、默认模型锁定。
- 只给真正有阶段、会被打断的那条轴建状态机。彼此正交的维度（例如草稿的「恢复」「保存去抖」「发送意图」）不要强行合并成一个 union。

定位数据的 Tier A/Tier B 是同步读取策略，不是新的异步阶段；两级共用 catalog 检查与 hydration 状态机（`src/core/selectors/hydration.ts`）。

## 3. 已知边界

运行时只在 `status` 变化时重启 effect。需要「同一状态重新计时」的场景（每次输入重启的去抖、重新布防的发送意图）不适合放进同一台机器：要么每轮起一台新机器（草稿恢复按对话起机器），要么用 revision 计数（`runtime/legacyWriteBack.ts`）。

## 4. 阶段 B：插件 JSON 状态机（暂不启动）

启动条件、前置工作和政策判断见[插件状态机路线](STATE_MACHINE_PLUGIN_PLAN.md)。包内运行时不授权插件 JSON 表达状态或控制流。
