# 开发文档

接手任务先看[当前基线](PROJECT_PLAN.md#当前基线)与[下一步](PROJECT_PLAN.md#接续顺序与所需输入)。准备改代码时，按下面的问题找对应文档。

| 要解决的问题 | 从哪里开始 |
|---|---|
| 需要跑哪些检查，怎样在本机复现？ | [贡献指南](../CONTRIBUTING.md#本地开发)选检查范围，[脚本索引](../scripts/README.md)查参数与副作用 |
| 哪些文件可以改，哪些需要重新生成？ | [仓库结构](REPOSITORY.md)查源码、生成物和本机数据，[架构](ARCHITECTURE.md)查进程职责与数据流 |
| 用户应看到什么，怎样才算通过？ | [产品规格](MVP.md)定义行为和 [A01–A10](MVP.md#6-验收清单)，[验收状态](PROJECT_PLAN.md#验收清单状态)列出证据和缺口 |
| 命令、RPC、缓存或存储怎样约定？ | [控制契约](CORE_CONTRACT.md)查字段、参数、版本和异常处理 |
| 为什么这样设计，哪些方案已被替代？ | [开发决策](DECISIONS.md)按问题查取舍，[设计记录](design/README.md)查提案与实现差异 |
| 怎样安装、升级或排障？ | [交付说明](DELIVERY.md)查操作，[发行记录](releases/README.md)查具体包的摘要与安装确认 |
| 某个结论是在什么条件下得到的？ | [专项报告](spikes/README.md)查复现和实测，[推荐研究](research/README.md)查样本与方法，[历史索引](archive/README.md)查旧版本 |
| 可以复用哪些素材或依赖？ | [第三方声明](../THIRD_PARTY_NOTICES.md)查来源、文件范围、署名和许可 |

## 改动后更新哪里

- **验证结果变了**　在 [PROJECT_PLAN](PROJECT_PLAN.md) 替换对应环境的最近结果，更新受影响的验收缺口。保留环境、版本、结论和未验范围。未采集的值写 `unknown`。
- **产品或接口变了**　更新 MVP 的行为与验收标准，或更新 CORE_CONTRACT 的接口约定。职责转移时同步 ARCHITECTURE。
- **取舍变了**　在 DECISIONS 的原问题下写明新选择、原因、替代关系和依据。详细实验按[报告要求](spikes/README.md#如何记录验证)留证，逐次提交和复跑过程可从 Git 与原始报告追溯。

提交前按[协作规则](../AGENTS.md)检查。文档链接和证据引用可用 `npm run audit:acceptance` 核对，实际通过范围仍以对应测试为准。
