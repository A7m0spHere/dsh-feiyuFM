# 实验与验证报告

[开发计划](../PROJECT_PLAN.md) 记录当前状态。[早期探针](../../spikes/README.md) 可用于复现，[附件](assets/) 保存脱敏输出和截图，另见 [U10 素材元数据](U10-gif-metadata.json)。报告中的代码、参数和结论都以执行日期为准。

## 如何记录验证

[早期验证清单](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/PHASE_0.md)中的实验问题已按下表主题归类。当前验收标准见[产品规格](../MVP.md)。

记录日期、环境、宿主或提交版本、操作步骤、实际观察、脱敏证据、失败与未验范围及对应的验收项。第三方复用范围与许可归入[第三方声明](../../THIRD_PARTY_NOTICES.md)。新增报告在下表登记一次。

- 分开记录离线回归、模拟浏览器、隔离 DSH 和日常 Desktop。宿主安装、启用、认证 RPC 与退出清理分别核查。
- 网易云与 QQ 分别核对登录、导入来源、搜索、授权范围内的实际播放及换号隔离。用户在平台扫码，凭据不入报告。拿到链接、取得有效进度、实际出声分别记证据。
- 区分选中、开始播放、有效经历和成长。A09 结合故障注入、DSH 启停对照和请求账本，合成演练与用户长听反馈单列。缺失指标用 `unknown`。

## 宿主、账号与播放

| 主题 | 报告 |
|---|---|
| 宿主与会话 | [P0-01 生命周期](P0-01-dsh.md)、[I1 适配层](I1-dsh-adapter.md)、[U5 官方桌面](U5-official-desktop.md)、[A08 多会话](A08-sessions.md)、[N24 隔离验收](N24-dsh-background-acceptance.md) |
| 安装与初始化 | [P0-07 首次安装](P0-07-initial-state.md)、[P0-07 人工验收卡](P0-07-desktop-checklist.md)、[P0-08 应答顺序](P0-08-client-state-ordering.md)、[U25 首次引导](U25-first-use-guide.md) |
| 网易云 | [P0-02 扫码探针](P0-02-netease.md)、[P2 平台适配](P2-netease.md)、[U6 授权修复](U6-qr-login-repair.md)、[P3 真实播放](P3-real-loop.md)、[N2 候选来源](N2-netease-discovery.md) |
| QQ 音乐 | [P4/P5 早期离线适配](P4-P5-platforms.md)、[N8 SDK选型与双账号原型](N8-qq-provider-implementation.md) |
| 音频宿主 | [P0-04 播放探针](P0-04-playback.md)、[P1 独立进程](P1-playback.md)、[macOS 移植](MACOS_PORT.md)、[N19 早期预热](N19-wpf-audio-warmup.md)、[N20 超时与预热复测](N20-review-fixes.md) |
| 播放故障与延迟 | [N21 中断恢复](N21-playback-interruption-recovery.md)、[R3 导航与预取](R3-playback-navigation-prefetch.md)、[R4 事件延迟](R4-playback-delivery-and-reliability.md)、[#19 公网媒体暂存](ISSUE-19-wpf-public-media.md)、[R5 下载接管](R5-media-handoff.md)、[R6 Windows 命令延迟](R6-wpf-command-latency.md)、[R7 内存基线](R7-memory.md)、[R8 下载、预加载与界面内存](R8-memory.md)、[R9 连播与切歌内存](R9-retention.md) |

## 推荐与成长

| 主题 | 报告 |
|---|---|
| 偏好和经历 | [T1 环境](T1-environment.md)、[T2 选择](T2-selection.md)、[T3 成长](T3-growth.md)、[N1 自主记账](N1-autonomous-accounting.md)、[N4 画像](N4-environment-profile.md) |
| 本地推荐 | [N3 发现缓存](N3-discovery-cache.md)、[N5 种子关系](N5-seeded-recommendation.md)、[N6 推荐说明](N6-recommendation-insights.md)、[N16 缓存与相似图](N16-p0-cache-track-graph.md)、[N18 进度与关系事实](N18-p2-progress-and-relations.md)、[N29 相似图性能](N29-track-graph-performance.md) |
| 模型与反馈 | [N9 人格与用量](N9-transparent-persona.md)、[N10 反馈重置](N10-feedback-reset.md)、[N22 平台先推荐](N22-platform-first-recommendations.md)、[N23 模型最终回答](N23-model-route-completion.md) |
| 早期歌单方案 | [N11 生成歌单](N11-model-playlist.md)、[N12 核对修复](N12-playlist-verification-fix.md)、[N13 重建与预算](N13-crash-recovery-and-verification-bound.md)、[N14 手动回退](N14-user-next-library-fallback.md)、[N15 筛选加分](N15-llm-discovery-filter.md) |
| 防重复与补充 | [N25 多批入选池](N25-recent-playback-and-approved-pool.md)、[N26 硬性窗口](N26-hard-repeat-window.md)、[N27 持续补歌](N27-continuous-recommendation-supply.md)、[N28 推荐性能](N28-recommendation-performance.md) |

## 界面与交互

| 主题 | 报告 |
|---|---|
| 早期界面 | [P0-05 桌面工具链](P0-05-desktop.md)、[U1 窗口桥接](U1-bridge.md)、[U2 面板逻辑](U2-panel.md)、[U3 设置入口](U3-dsh-settings.md)、[U4 登录与悬浮条](U4-quick-login.md) |
| 布局演进 | [U7 样式与动效](U7-phl-ui-motion.md)、[U8 布局](U8-panel-layout.md)、[U14 紧凑布局](U14-compact-layout.md)、[U15 分区](U15-balanced-layout.md)、[U24 陪伴电台与设置标签](U24-companion-player.md) |
| 播放与搜索 | [U11 恢复入口](U11-mode-autonomy-restore.md)、[U17 慢导入与搜索](U17-control-library-fixes.md)、[U23 命令反馈](U23-controls-and-panel.md)、[U26 歌词跳转](U26-console-lyrics.md)、[U27 陪伴区横排](U27-companion-horizontal-layout.md)、[U28 界面轮询与隐藏页渲染](U28-ui-refresh.md) |
| 找歌与偏好 | [U16 挑歌反馈](U16-recommendation-feedback.md)、[U18 取消手动倒计时](U18-manual-picking-without-countdown.md)、[U19 近期发现](U19-recent-discoveries-prototype.md)、[U20 表达预设](U20-expression-style-prototype.md)、[U21 反馈管理](U21-feedback-management.md) |
| 素材与频谱 | [U9 角色融合](U9-character-blend.md)、[U10 GIF处理](U10-user-gif-cutout.md)、[U12 玩偶开关](U12-playback-dolls.md)、[U13 同步与裁切](U13-easter-review-fixes.md)、[U22 水平频谱](U22-ascii-spectrum-backdrop.md) |

## 运行观察与专项复核

| 主题 | 报告 |
|---|---|
| 运行证据 | [N0 采集](N0-runtime-evidence.md)、[N7 宿主契约](N7-host-contract.md)、[N7 短跑](N7-short-run.md)、[R2 合成演练](R2-soak.md)、[R2 两小时用户反馈](R2-two-hour-playback-20261030.md) |
| 数据与故障 | [P0-06 本地存储](P0-06-local-data.md)、[R1 故障与资源](R1-faults.md)、[N17 保留与账本](N17-p1-retention-a09.md) |
| 状态与凭据 | [REV-01 旧导入取消](REV-01-import-reset-race.md)、[REV-02 凭据清理](REV-02-credential-cleanup.md)、[REV-03 快照去旧](REV-03-snapshot-ordering.md)、[REV-04 宿主故障隔离](REV-04-host-failure-isolation.md)、[REV-05 HTTP边界](REV-05-http-transport-boundaries.md) |
