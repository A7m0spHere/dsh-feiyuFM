# 肥鱼电台 FeiyuFM — 开发状态与下一步

更新：2026-12-20。本文是源码、发布、日常 Desktop、验收缺口和接续任务的唯一状态入口。产品规则见 [MVP](MVP.md)，接口见 [控制契约](CORE_CONTRACT.md)，操作命令见 [贡献指南](../CONTRIBUTING.md) 和 [脚本索引](../scripts/README.md)。

## 当前基线

| 状态面 | 已确认内容与边界 |
|---|---|
| 界面性能第三阶段 | 2026-12-17。[U28](spikes/U28-ui-refresh.md) 两组模拟曲库各读取 33 次状态，曲库分页请求由 33 次降为 1 次，进度变化的 27 次通知全部保留。Chrome 159 模拟 RPC 验证隐藏页渲染、浮层恢复与窄屏。[#27](https://github.com/A7m0spHere/dsh-feiyuFM/pull/27) 审阅后补验恢复订阅、慢搜索期间跨窗口清库、版本缺失与旧宿主冷却。Windows／Node 24.22.1 全量 961 项，958 通过、3 项 macOS 原生测试跳过。218 模块检查、构建、debug smoke 和隔离生命周期 14/14 通过。日常 Desktop 性能未测。 |
| 推荐性能第二阶段 | 2026-12-17。[N28](spikes/N28-recommendation-performance.md) 五组静态指纹一致。审阅后补验达到 24 首立即起播只筛选一批、无存储适配层和损坏筛选记录恢复。Windows／Node 24.22.1 首轮断线续播用例超时，单测和全量复跑通过，超时原因未定。全量 944 项，941 通过、3 项 macOS 原生测试跳过。217 模块检查、构建、debug smoke 和隔离生命周期 14/14 通过。日常 Desktop 的 CPU 占用未测。 |
| 播放性能第一阶段 | 2026-12-16。[R5](spikes/R5-media-handoff.md) 完成预下载接管、下载计时、慢网和提前取链对照。审阅后修复候选替换、接管前后静音引发的重复下载，补齐交错请求的版本与结果。Windows／Node 24.22.1 全量 927 项，924 通过、3 项 macOS 原生测试跳过。214 模块检查、构建、debug smoke 通过，前一轮隔离生命周期 14/14。该轮未替换日常 Desktop。 |
| 客户端交互 | 2026-12-14（A1+M2）：设置页保留 5 张可拖拽卡片，合并「听歌方式与偏好」，展平「输入与连接」内「音乐平台」双层折叠，移除「固定宽」伪标签，顶部工具栏收敛为单个「全部展开／全部收起」与「布局」菜单（窄屏自动隐藏不生效的自动补齐空白）；首次打开去重纵向位移叠加，切回「正在听」时歌词视口即时对齐当前句。Windows／Node 24.22.1 客户端与运行时证据定向 118/118，211 模块检查、构建和 debug smoke 通过。2026-12-12：进度插值改为局部订阅，切页、歌词、反馈、设置排序和播放按钮动效已调整（客户端、播放状态与歌词定向 119/119）。 |
| 浏览器预览 | Chrome 158、React 18、模拟 RPC。约 1 秒无请求窗口内，改前主面板、歌单和隐藏悬浮条各渲染 6 次，改后均为 0 次，进度条更新 5 次、歌词换行 1 次。实测浅深色、320–1050px 播放按钮内容边界、连续切页、键盘排序与焦点、全部展开／收起、三档动效与系统减少动态效果、悬浮条开合。仅计组件渲染和界面行为，实际起播延迟、日常 Desktop 手感未测。 |
| 主线修复 | [#26](https://github.com/A7m0spHere/dsh-feiyuFM/pull/26) 阻止网易云旧会话回包写入新账号，并在“今天停止”拒绝无曲起播时保留暂停。2026-12-12 Core 与网易云定向 47/47。此前 [#25](https://github.com/A7m0spHere/dsh-feiyuFM/pull/25) 保留暂停／跳转时的画像缓存。 |
| 发布与安装 | 2026-12-17，[npm](https://www.npmjs.com/package/dsh-feiyufm/v/0.2.1) 的 `latest` 和 [GitHub 最新正式版](https://github.com/A7m0spHere/dsh-feiyuFM/releases/tag/v0.2.1) 均为 0.2.1。两个渠道的安装包与本地验证包 SHA-256 一致。[发行记录](releases/0.2.1.md) |
| 日常 Desktop | 0.2.0 发布前已由用户验证 Windows 升级保留数据、网易云播放和歌词、切换 QQ 扫码／导入／整曲播放、受限曲跳过、一次模型选曲、设置排序与重启恢复。Windows 日常实例当前加载的提交为 `unknown`，本轮未部署。 |
| Windows 全量与隔离验证 | 2026-12-17 Windows／Node 24.22.1 全量 961 项，958 通过、3 项 macOS 原生测试跳过。构建与打包、空缓存离线安装、WPF 启动、隔离生命周期 14/14、DSH `0.3.0-rc.2` 隔离 Web 实包安装、界面与 RPC 通过。生产依赖审计报告 3 high、2 moderate。未使用音乐账号或真实模型。 |
| macOS 全量与隔离验证 | 2026-12-20，macOS 27.2 arm64、Node 24.16.0，`4621a56` 全量 961 项，949 通过、12 项 Windows 专项跳过、0 失败。218 模块检查、构建、debug smoke、包清单与 Keychain 合成项通过。AVFoundation 静音播放 14/14、隔离生命周期 14/14。npm 0.2.1 正式包 SHA-256 与[发行记录](releases/0.2.1.md)一致，空缓存离线安装及原生宿主握手通过。DSH `0.3.0-rc.4` 隔离 Web 实包安装启用、认证 RPC、后台静音播放、防重复、停用清理与重启恢复 23/23。使用合成曲目，未调用真实模型。 |
| macOS 日常 Desktop | 本轮未部署 0.2.1。2026-12-15 从 0.1.2 切到本地 0.2.0 构建，SQLite v11→v12、曲库、历史、面板和暂停状态已核对。旧凭据需重新扫码，平台播放与实际听音待验。[移植记录](spikes/MACOS_PORT.md) |

## 接续顺序与所需输入

1. **真实宿主交互与播放。** 确认加载的源码版本，复验暂停、连续切歌、歌词跳转、窄窗口、设置排序和悬浮条。按 [R5](spikes/R5-media-handoff.md) 在隔离 DSH 上分平台核对取链等待、下载、接管比例和本机起播。下载超时看 `media-download.timeoutReason`，原生打开错误另查 `playback-error`。另补 [中断恢复](spikes/N21-playback-interruption-recovery.md) 的现场证据。
2. **双平台与真实供给。** 先补 A01 的 QQ 搜索和同平台换号隔离，再测免费账号可播率，以及默认 `filtered` 下的[持续补歌](spikes/N27-continuous-recommendation-supply.md)、[最近 50 次防重复](spikes/N26-hard-repeat-window.md)、按批模型请求和成长归因。沿用 [N24](spikes/N24-dsh-background-acceptance.md) 已完成的隔离对照。[两小时播放反馈](spikes/R2-two-hour-playback-20261030.md) 已收到，不重复计时，该次请求／资源计数为 `unknown`。
3. **推荐质量。** [#7 基线](research/ISSUE_7_BASELINE_20261101.md) 保留原策略。[单用户盲测](research/ABLATION_V2_20261111.md) 的 30 个配对块、141 首有效歌曲中，FULL 相对 NO_LLM 均差 +0.200，未达预设 +0.30。按 [#10 探索对照](research/EXPLORATION.md) 用同批真实候选比较新发现、命中、多样性和成本。[#11 连续试用](research/TRIAL.md) 按用户安排后置，单独计人数、时长和评价。
4. **其他条件。** [背景频谱](spikes/U22-ascii-spectrum-backdrop.md) 仍用模拟频段，真实 FFT 先验证原生播放链路。Last.fm 未开工，需用户 key。macOS、干净系统、多显示器／DPI 与跨设备按实际环境补验。下一次发行按[脚本索引](../scripts/README.md) 重打包并验证安装与摘要。

## 验收清单状态

标准定义只维护在 [MVP 第 6 节](MVP.md)；下表维护结果与缺口。**离线通过 6 条（A02–A06、A10），部分通过 3 条（A07–A09），未通过 1 条（A01）；完整通过 0/10。**

| 条目 | 状态 | 已有依据与剩余缺口 |
|---|---|---|
| A01 双平台登录／搜索／播放 | 未通过 | [P3 网易云闭环](spikes/P3-real-loop.md) 通过。[0.2.0 实机记录](releases/0.2.0.md) 已有真实 QQ 扫码、导入、整曲播放及重启恢复。QQ 真实端搜索及同平台不同账号的个人记录隔离仍缺现场闭环证据。[REV-02](spikes/REV-02-credential-cleanup.md) 有凭据删除失败／重试与 Windows 正常删除证据，Keychain 故障仅合成验证 |
| A02 导入数量与真实来源 | 离线通过＋真实链路局部实测 | [N4](spikes/N4-environment-profile.md) 已验网易云三种来源 UI 更新，[0.2.0 实机记录](releases/0.2.0.md) 已验 QQ 导入。QQ 多来源及自动降级的完整失败／空结果／权限轨迹待验 |
| A03 开关／模式／暂停／期限 | 离线通过＋实包局部实测 | [N23](spikes/N23-model-route-completion.md) 已验四组开关、四模式和暂停优先；到期约束的完整现场覆盖仍缺 |
| A04 用户优先与约束 | 离线通过 | [REV-01](spikes/REV-01-import-reset-race.md) 取消旧导入、[REV-03](spikes/REV-03-snapshot-ordering.md) 快照去旧及慢请求回归通过；[R3](spikes/R3-playback-navigation-prefetch.md) 补 A→B→C→B→C→D、连续前后、边界、禁播／不可播与暂停保持的离线回归；真实会话事件与完整冲突轨迹待验 |
| A05 候选／筛选／探索／重复 | 离线通过＋真实链路局部实测 | N22／N23 的严格筛选和真实链路证据保留；N25 的 100 首入选池沿用。[N26](spikes/N26-hard-repeat-window.md) 已将最近 50 次实际开始设为硬限制，覆盖小池等待、50 次边界、短播跳过、普通 next 与补批恢复，隔离 DSH 原生音频小池耗尽亦已验。显式用户回退链、空缓存一次刷新、暂停取消和预检结果不完整已离线回归。[0.2.0 实机记录](releases/0.2.0.md) 已验 QQ 受限曲跳过及一次模型选曲。双平台自动补曲供给与长期推荐体验待验 |
| A06 环境／偏好／Session 分离 | 离线通过＋真实成长局部实测 | [N1](spikes/N1-autonomous-accounting.md) 及 [N24](spikes/N24-dsh-background-acceptance.md) 已验成长来源／重启、真实短会话身份与减权；旧导入取消有回归，长期差异及平台场景待验 |
| A07 DSH 音乐控制 UI | 部分通过 | [U5](spikes/U5-official-desktop.md) 基础入口、P3 离开面板续播及 [U7](spikes/U7-phl-ui-motion.md) 浏览器覆盖已验；[U24](spikes/U24-companion-player.md) 已补陪伴布局、旧版设置抽屉与 doll 的模拟浏览器验证，当前设置标签页和动效见上方浏览器预览，[U28](spikes/U28-ui-refresh.md) 补充隐藏恢复与曲库更新对照；日常宿主完整主题／窄窗口／键盘和播放中浮层组合待验 |
| A08 多 Session 与退出清理 | 部分通过 | [N24](spikes/N24-dsh-background-acceptance.md) 已补真实 Session `id`、实际模型请求并发／不抢播／暂停、Loader 停用后的 Core 与 WPF 子进程清理和重启；macOS 隔离 Web 已验停用与重启，日常 Desktop 多会话与真实平台组合仍待验 |
| A09 逐曲零模型请求／低频账本 | 部分通过 | 门控／账本／故障回归与 [N24](spikes/N24-dsh-background-acceptance.md) 的真实启停任务、静态工具、逐曲零请求及显式总结归因通过；默认 filtered 平台补批／自动调用完整现场组合、供应商内部重试仍未覆盖。两小时播放已由用户完成，本次请求计数未知，不能替代本项专项证据 |
| A10 不伪增收听或成长 | 离线通过＋隔离原生进度实测 | N1／REV-03／N24 及 [N25](spikes/N25-recent-playback-and-approved-pool.md) 覆盖有效进度、失败不入播放窗口／不成长、重启保持暂停且不重复结算；短暂开始只影响防重复，不改变成长门槛。真实平台长期行为待验 |

## 维护与追溯

只在上方更新最近一次对应环境的结果。发行包查[发布记录](releases/README.md)，专项实测查[报告索引](spikes/README.md)，研究方法查[推荐研究](research/README.md)。开发、提交与交接遵循 [AGENTS.md](../AGENTS.md)。

历史交接、旧任务表和独立实测见[历史索引](archive/README.md)。
