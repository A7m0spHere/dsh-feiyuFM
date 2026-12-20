# 项目协作规则

本文件只维护稳定的协作约束与事实入口；部署、测试数量和待验项只在 PROJECT_PLAN 更新。

## 开发与交接

- 用户指定日常直接在 `main` 开发；跨设备串行接续，工作区干净时先 `git pull --ff-only`。每项完成任务独立提交并推送 `main`，保持检查、测试和构建可运行。
- 提交保留 `feat:`、`fix:`、`docs:` 等英文类型前缀，标题与说明使用简体中文，技术标识与代码名称保留原文。

## 文档维护原则

- 按读者要解决的问题组织现行文档。优先改写已有条目，不按日期、提交或开发轮次追加流水账。同一事实只在下表指定的入口维护，其他地方用链接引用。
- `PROJECT_PLAN` 按环境更新最近一次验证的日期、版本、结果和未验范围。验收项分列已有证据与剩余缺口，下一步写明优先级和所需条件。复跑结果替换旧基线，仍未解释的失败保留说明和证据链接。
- 行为变更同步 `MVP` 的产品规则与验收标准，接口变更同步 `CORE_CONTRACT`，职责或数据流变更同步 `ARCHITECTURE`。规格只描述现行规则。
- `DECISIONS` 按主题和问题维护。取舍改变时在原条目写清当前选择、原因、替代了什么及证据。只有出现独立的新问题才新增条目。
- 提交经过由 Git 追溯，实验步骤、测量数据和复跑细节留在专项报告，发行确认按版本归档。精简前为独有证据保留报告或固定提交链接。
- 文档改动提交前运行 `npm run audit:acceptance` 和 `git diff --check`。引用检查通过不能提升验收状态。

## 事实与维护入口

| 内容 | 唯一维护入口 |
|---|---|
| 源码／发布／日常 Desktop、测试基线、验收缺口与下一步 | [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) |
| 用户行为与 A01–A10 标准 | [docs/MVP.md](docs/MVP.md) |
| 模块职责／数据流、内部命令／RPC／存储 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、[docs/CORE_CONTRACT.md](docs/CORE_CONTRACT.md) |
| 取舍、文档导航、文件／脚本位置 | [docs/DECISIONS.md](docs/DECISIONS.md)、[docs/README.md](docs/README.md)、[docs/REPOSITORY.md](docs/REPOSITORY.md) |
| 原始设计、实测证据、发行确认、旧记录 | [design](docs/design/README.md)、[spikes](docs/spikes/README.md)、[releases](docs/releases/README.md)、[archive](docs/archive/README.md) |

`src/ui/client/` 是界面维护源；`src/ui/dsh-client.js` 是受 Git 管理的生成 bundle，改后运行 `npm run build:client` 或 `npm run build` 并同步提交。运行素材唯一位置为 `src/ui/assets/`，预览复用生产资源路由，不复制到原型目录；来源、hash 与许可按 [第三方声明](THIRD_PARTY_NOTICES.md) 和对应报告核对。根 `spikes/` 是早期可执行探针，`docs/spikes/` 是报告。

## 实现与验证边界

- 默认 `filtered`：参考歌曲 → 当前账号平台候选 → LLM 筛选 → 本地播放，自动播放只取入选曲。每个插件实例同时连接一个音乐账号，支持网易云和 QQ。开发和验收状态见 [开发状态](docs/PROJECT_PLAN.md)。Last.fm 需用户 key，未开工。
- Provider 管平台、Playback 管音频、Core 管队列和决策；可见页面不能是播放服务唯一宿主。先验证 DSH 真实接口再适配，内部事件名不能当作宿主已提供的 API。
- 用户命令优先，暂停不能被自动事件撤销；用户约束与 Agent 长期偏好分开保存。中断恢复保持每实例原曲一次预算、暂停／换曲可取消。
- 逐曲执行不新增 LLM 请求，不逐轮注入音乐状态。计划内总结／歌单／筛选共用预算、门控和账本；筛选按整个待播池余量批量补充，无固定每日次数或成功冷却，后台失败退避，精确规则见契约。
- U12/U13 彩蛋保持无文字、无悬停说明的左右开关，默认关闭并同步本机偏好；GIF／静态图／六张 doll PNG 随包提供，许可边界不变。
- 两小时连续观察不作为阻塞验收手段；用户后续完成的播放反馈按实际来源单列，不替代请求、资源或成长专项证据。离线回归、模拟浏览器、隔离安装和日常原生 Desktop 分别记录，不能相互代替；未采集用 `unknown`，未验仍写未验。
- 用户 2026-10-18 明确以 DSH 插件为交付和验证对象，日常 Desktop 部署不作为功能开发前置；宿主验证优先使用隔离 DSH profile，并单列安装、启用、RPC 与生命周期结果。
- 不提前创建空代码包、安装依赖或承诺未经实测的兼容性、性能和许可。第三方复用先记来源／版本／文件范围／许可；凭据、音频和运行数据库不入库。
