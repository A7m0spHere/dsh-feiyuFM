# 肥鱼电台开发状态

截至 2026-12-31，**公开正式版为 0.2.2，0.2.3 已备包，尚未发布**。0.2.3 含内存优化、单曲找相似、悬浮窗歌词及主面板精简。macOS 隔离验证已完成，下一步是 [Windows 实机回归](releases/0.2.3.md#windows-实机交接)。日常 Desktop 未更新。

## 当前基线

- **发布包**　[npm](https://www.npmjs.com/package/dsh-feiyufm/v/0.2.2) 的 `latest` 与 [GitHub 最新正式版](https://github.com/A7m0spHere/dsh-feiyuFM/releases/tag/v0.2.2) 均为 0.2.2，两个渠道与本地验证包的 SHA-256 一致。[发行记录](releases/0.2.2.md)含摘要、公开安装核对与依赖审计结果（7 high、2 moderate、2 low，可达性未验）。
- **源码**　相似图分开更新曲库和播放序列，五组合成曲库的对照见 [N29](spikes/N29-track-graph-performance.md)。Windows 音频宿主收到命令即可唤醒，静音对照见 [R6](spikes/R6-wpf-command-latency.md)。播放预下载、推荐补充和界面刷新的对照见 [R5](spikes/R5-media-handoff.md)、[N28](spikes/N28-recommendation-performance.md)、[U28](spikes/U28-ui-refresh.md)。日常 Desktop 的起播延迟和 CPU 占用未测。

### 自动化与隔离环境

**macOS 27.2 arm64 · 2026-12-31 · 0.2.3 候选包**　[安装包摘要与升级演练](releases/0.2.3.md)含空缓存离线安装、合成数据与钥匙串跨版本读取、依赖审计和未验范围。旧版取自本机安装副本。

- **离线与原生回归**　Node 24.16.0，226 个模块检查、构建、debug smoke、包检查、实包入口与资源核对通过。全量 991 项（并发 2），978 通过，13 项 Windows 专项跳过，0 失败。生命周期、AVFoundation 静音冒烟各 14/14。测试代理截断响应的修复与对照见[发行记录](releases/0.2.3.md#升级与回归边界)。此前管道跳转等待起播超时的原始消息顺序未采集，见 [R8](spikes/R8-memory.md#回归中发现的问题)。
- **内存专项**　运行代码 `9e9e043`，Node 24.22.3。待机与直启见 [R7](spikes/R7-memory.md)，下载与界面见 [R8](spikes/R8-memory.md)。[R9](spikes/R9-retention.md) 单曲播放 300 秒后连续预加载切换 120 次，另验完整新版 120 次快速交换。交换后 600 ms 的原生占用中位数为 18.5 MiB，15 秒回落至 13.1 MiB，六轮均释放旧媒体。尚不能具体归因 R8 的 1.4 MiB 组间差异。模拟一万次点播，最后三千次 GC 后 JS 堆未持续增长，末次 RSS 较旧版高 4.52 MiB。系统工具检查原生进程，未测真实账号长时间播放。模拟浏览器沿用[前一版记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/0b708a1/docs/PROJECT_PLAN.md#自动化与隔离环境)。
- **隔离 DSH Web 0.4.0-rc.2**　Node 24.22.3。候选包离线安装、启用、认证 RPC、无页面播放、两批入选曲防重复、停用清理和重启恢复等 23/23 通过。空账号下 Edge 连接、歌词与定位守卫 7/7、11 项素材 GET 和 HEAD、正常退出通过。使用合成 Provider 和静音 WAV，未登录音乐账号或调用真实模型。

**Windows 0.2.3**　实机待验。托管 CI 关闭真实媒体用例，WPF 播放、DPAPI、实机升级与内存对照需换设备完成。

**Windows 0.2.2**　2026-12-29，Node 24.22.1，220 个模块检查、构建、debug smoke 与包检查通过。全量 974 项中 971 通过，3 项 macOS 专项跳过，0 失败，包含真实 WPF 媒体回归。生命周期 14/14、实包空缓存离线安装、隔离 DSH Web 0.4.0-rc.1 的 WPF 静音回归 23/23 通过。Chromium 模拟验证歌词 503 自动恢复、切页取消、保留同曲歌词及手动重试。本版未复验真实账号、日常 Desktop 或 macOS。详见 [0.2.2 发行记录](releases/0.2.2.md)。

**唱片悬浮窗 · 2026-12-29**　Windows 隔离 DSH Web 0.4.0-rc.1 以源码和 0.2.2 安装包分别离线安装，空账号下认证 RPC、圆形样式、悬停三键、拖动（向左 240、向上 120 像素）、点击展开四种模式、跳转电台设置与进入面板后隐藏唱片通过。Chromium 模拟 RPC 另验四角和缩放、鼠标与模拟触摸拖动、减少动态效果、暂停跳转、音量、专注模式、隐藏及位置重置。未验真实账号音频、原生 Desktop 标题栏命中及 macOS。

**0.2.1 基线**　两端均通过 218 个模块检查、构建、debug smoke、包检查、空缓存离线安装和隔离生命周期 14/14。全量测试各 961 项，跳过的均为另一系统的专项用例。两端的隔离验证均未登录音乐账号或调用真实模型。macOS 播放验证使用合成曲目。

| 环境 | Windows | macOS 27.2 arm64 |
|---|---|---|
| 最近验证 | 2026-12-17 · Node 24.22.1 | 2026-12-20 · Node 24.16.0 |
| 全量测试 | 958 通过，3 跳过，0 失败 | 949 通过，12 跳过，0 失败 |
| 原生能力 | WPF 启动与静音媒体回归通过 | AVFoundation 静音冒烟 14/14，Keychain 合成项通过 |
| 隔离 DSH Web | 0.3.0-rc.2，正式包安装、启用、界面与认证 RPC 通过 | 0.3.0-rc.4，正式包安装、启用、认证 RPC、后台播放、防重复、停用清理与重启恢复 23/23 |

Windows 在推荐性能回归中曾出现一次断线续播超时，单项和全量复跑均通过，原因未定。[原始记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/2dcc90139e2499eb2c2bbe605088c207730ed4dc/docs/PROJECT_PLAN.md#当前基线)

### 日常 Desktop

| 环境 | 上次确认 | 仍需确认 |
|---|---|---|
| Windows | [0.2.0 发布前用户实测](releases/0.2.0.md)覆盖升级保留数据、网易云播放与歌词、QQ 扫码与整曲播放、受限曲跳过、一次模型选曲、设置排序和重启恢复 | 当前加载的提交为 `unknown` |
| macOS | 2026-12-30 核对 desktop 安装脚本与 0.2.2 一致。[日常运行记录](spikes/R7-memory.md)含三次起播与两次预下载接管。迁移和暂停恢复见[本地 0.2.0 构建](spikes/MACOS_PORT.md) | 日志缺少实际加载的提交号，听感、界面增量和全进程内存未验 |

## 接续顺序与所需输入

1. **Windows 发版前回归**　携带候选包与校验文件，按[实机清单](releases/0.2.3.md#windows-实机交接)核对 SHA-256，使用本机 DSH 的隔离 profile 验证。完成后汇总未验项，等待用户确认发布。
2. **内存与延迟**　用两平台账号分别复测首次登录、切号、连续切歌与下载峰值，在同机同输入下记录首用耗时、JS 堆、缓冲区及专属进程占用。补测 Windows 工作集与私有字节。分别比较插件停用、启用但隐藏、打开面板、关闭面板时的宿主和界面增量。对照 [R9](spikes/R9-retention.md) 追踪多轮 RSS 的平台值，区分原生分配、运行时保留和数据库缓存。检查真实歌词压缩耗时与命中率。
3. **宿主播放与交互**　先记录实际加载版本。复验暂停、连续切歌、歌词跳转、窄窗口、设置排序与唱片悬浮窗。在隔离 DSH 分平台测取链、下载、预下载接管比例和本机起播，补验[中断恢复](spikes/N21-playback-interruption-recovery.md)。下载超时查 `media-download.timeoutReason`，原生打开失败查 `playback-error`。
4. **真实账号与模型**　先补 A01，再比较免费账号可播率。用默认 `filtered` 跟踪[持续补歌](spikes/N27-continuous-recommendation-supply.md)、防重复、分批请求和成长归因，按 A05、A09、A10 分别留证。
5. **推荐质量**　沿用 [#7 基线](research/ISSUE_7_BASELINE_20261101.md)。[单用户盲测](research/ABLATION_V2_20261111.md)均差 +0.200，未达预设 +0.30。按 [#10](research/EXPLORATION.md) 用同批真实候选比较新发现、命中、多样性和成本。[#11 连续试用](research/TRIAL.md)后置，单独统计。

按条件推进的工作包括干净系统、多显示器／DPI 与跨设备复验。[频谱](spikes/U22-ascii-spectrum-backdrop.md)仍使用模拟输入，接入 FFT 前需验证原生音频链路。Last.fm 未开工，需用户提供 key。

## 验收清单状态

[验收标准](MVP.md#6-验收清单)共 10 项，**完整通过 0 项，离线通过 6 项，部分通过 3 项，未通过 1 项**。下表将已有证据和缺口分列，方便选择下一次测试。

| 条目 | 状态 | 已有证据 | 还缺什么 |
|---|---|---|---|
| A01 登录与换号 | 未通过 | [网易云闭环](spikes/P3-real-loop.md)、[QQ 实机](releases/0.2.0.md)、[凭据删除与重试](spikes/REV-02-credential-cleanup.md) | QQ 真实搜索、同平台不同账号的个人记录隔离。Keychain 故障仅做合成验证 |
| A02 导入 | 离线通过 | [网易云三种来源](spikes/N4-environment-profile.md)、[QQ 导入](releases/0.2.0.md) | QQ 多来源及降级时的失败、空结果和权限轨迹 |
| A03 模式与期限 | 离线通过 | [实包四组开关、四模式与暂停优先](spikes/N23-model-route-completion.md) | 约束到期前后的现场行为 |
| A04 用户优先 | 离线通过 | [取消旧导入](spikes/REV-01-import-reset-race.md)、[快照顺序](spikes/REV-03-snapshot-ordering.md)、[历史导航](spikes/R3-playback-navigation-prefetch.md)、[下载接管](spikes/R5-media-handoff.md) | 真实慢请求、会话事件与用户命令交错时的完整轨迹 |
| A05 筛选与重复 | 离线通过 | [严格筛选](spikes/N22-platform-first-recommendations.md)、[最近 50 次防重复与小池等待](spikes/N26-hard-repeat-window.md)、[QQ 跳过受限曲与模型选曲](releases/0.2.0.md) | 双平台连续自动补曲及长期推荐体验 |
| A06 偏好隔离 | 离线通过 | [成长来源与重启](spikes/N1-autonomous-accounting.md)、[真实短会话减权](spikes/N24-dsh-background-acceptance.md) | 跨平台持续观察用户环境、长期偏好和会话影响的差异 |
| A07 控制界面 | 部分通过 | [宿主入口](spikes/U5-official-desktop.md)、[键盘与动效](spikes/U7-phl-ui-motion.md)、[陪伴视图](spikes/U24-companion-player.md)、[模拟浏览器](archive/README.md#021-开发记录)、[隐藏恢复与曲库刷新](spikes/U28-ui-refresh.md) | 日常宿主的主题、窄窗口、键盘与播放中浮层组合 |
| A08 会话与退出 | 部分通过 | [隔离 DSH 并发、暂停与停用清理](spikes/N24-dsh-background-acceptance.md)，macOS 隔离重启见上表 | 日常 Desktop 多会话与真实平台组合 |
| A09 模型请求 | 部分通过 | [启停对照、逐曲零请求与总结归因](spikes/N24-dsh-background-acceptance.md) | 默认筛选的真实补批、自动调用及供应商内部重试。[两小时反馈](spikes/R2-two-hour-playback-20261030.md)的请求与资源计数为 `unknown`，无需重复计时 |
| A10 收听与成长 | 离线通过 | [有效进度与成长](spikes/N24-dsh-background-acceptance.md)、[失败、短播与重启结算](spikes/N25-recent-playback-and-approved-pool.md) | 真实平台长期播放时核对进度、历史和成长 |

[开发文档](README.md) · [验证命令](../scripts/README.md) · [专项报告](spikes/README.md) · [历史记录](archive/README.md)
