# 开发决策与依据

改动前先查对应主题。这里解释约束的由来和替代关系，具体行为见[产品规格](MVP.md)，字段、阈值和例外见[控制契约](CORE_CONTRACT.md)，实测范围见[开发状态](PROJECT_PLAN.md)。按日期查原始决定和旧编号请用[历史索引](archive/README.md)。

[宿主与发行](#宿主与发行) · [账号与网络](#账号与网络) · [播放控制](#播放控制) · [选曲与补歌](#选曲与补歌) · [反馈与成长](#反馈与成长) · [模型与验证](#模型与验证) · [界面与素材](#界面与素材)

## 宿主与发行

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 插件如何接入 | DSH 主面板和唱片悬浮窗取代独立 Tauri 窗口与桌宠。悬浮窗可自由摆放，取消强制吸边和专用手柄，避免手柄进入宿主窗口拖动区后失去操作入口。插件管理器或 CLI 负责注册，复用宿主认证 RPC 和资源路由，避免修改宿主、手写 profile 或新增监听端口。优先用隔离 profile 验证。 | [U3](spikes/U3-dsh-settings.md)、[U4](spikes/U4-quick-login.md)、[桌面探针](spikes/P0-05-desktop.md)、[U5](spikes/U5-official-desktop.md)、[交付说明](DELIVERY.md) |
| 谁拥有播放状态 | 关闭面板仍要续播。独立 Node Core 管队列和决策，Provider 管平台，Playback 管音频。ESM、`node:test` 与 `node:sqlite` 复用宿主运行时能力。 | [P0-01](spikes/P0-01-dsh.md)、[P0-06](spikes/P0-06-local-data.md)、[架构](ARCHITECTURE.md) |
| 源码和发行包为何不同 | 改名为 `dsh-feiyufm` 后保留原命令、RPC、环境变量和数据路径，便于原地升级。源码声明 bundle 会让 pnpm 跳过依赖解析，因此仅临时发行树加标记，核对锁定依赖后发布已验 tgz。安装包中的 Swift 源文件固定沿用 0.2.2 的 CRLF 换行，避免仅因打包系统不同就触发 macOS 重新编译和钥匙串访问变化。源码内容变动仍会生成新缓存键。 | [0.1.0](releases/0.1.0.md)、[P0-07](spikes/P0-07-initial-state.md)、[脚本](../scripts/README.md) |
| 如何区分原创与第三方许可 | 原创内容由 MITNC-1.0 升级至 MITNC-1.1（原从 MIT 迁移），以基于行为规则的 No Capture 排除条款取代点名排除，保留 TDM 权利并明示退出与恢复机制；已发布旧版维持各自随包许可，第三方内容保留各自条款。npm 仍指向统一声明，授权范围与署名由人工核对，生成器仅更新依赖清单。 | [许可原文](../LICENSE)、[第三方声明](../THIRD_PARTY_NOTICES.md) |

## 账号与网络

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 为什么每个实例只登录一个账号 | 双登录原型容易混用不同账号的资料。曲库、反馈、历史与推荐池按账号归档，Agent 长期偏好和预算归实例。QQ 用无监听 Worker 接入。 | [N8](spikes/N8-qq-provider-implementation.md)、[账号契约](CORE_CONTRACT.md#9-单账号与-qq-接入) |
| 平台依赖何时加载 | 网易云注册时保留固定入口的缺包检查，首次调用再加载所需接口，替代启动时载入整个 SDK。未登录和只用 QQ 的实例可省去这部分常驻开销，首次网易云请求需承担加载时间。QQ 继续按请求启动 Worker。 | [R7 内存对照](spikes/R7-memory.md) |
| 换号后如何处理旧响应 | 并发刷新会改变同一账号的 Cookie。网易云私有请求按原账号上下文核对，换号后丢弃旧响应。 | [#26](https://github.com/A7m0spHere/dsh-feiyuFM/pull/26) |
| 退出账号时如何清理凭据 | Windows 的 DPAPI 助手随包交付，macOS 用 Keychain，密钥避开命令行。退出先停用内存会话，删除失败留下可重试的撤销引用，避免误报成功。 | [beta.3](releases/0.1.0-beta.3.md)、[REV-02](spikes/REV-02-credential-cleanup.md)、[MACOS_PORT](spikes/MACOS_PORT.md) |
| 哪些 QQ 歌曲可播放 | 免费账号即使返回 `pay_play=0` 也可能拿不到整曲。用当前账号批量取链预检并短时复用，受限曲仅作参考，禁止以试听代替整曲。 | [现场样本](archive/README.md)、[可播回归](../test/playability-filter.test.mjs) |
| HTTP 边界在哪里 | 项目 transport 按来源、路径和安全属性发送 Cookie，限制同源跳转与正文大小。取消新登录借用旧 jar，CLI 模拟限回环地址和内存凭据。固定版本 SDK 内部 HTTP 单独评估，跨端口泄露未复现。 | [REV-05](spikes/REV-05-http-transport-boundaries.md) |
| 代理设置能证明什么 | 平台请求和媒体下载共用应用层直连或代理配置。系统 TUN 仍能改变出站路径，实际路线需另测。 | [网络对照](spikes/assets/NETWORK-proxy-settings.json)、[架构](ARCHITECTURE.md) |

## 播放控制

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 怎样脱离页面播放 | Windows 用隐藏 STA PowerShell、WPF 和同用户命名管道，macOS 用 Swift AVPlayer 和同用户 Unix socket。Core 直接管理原生播放进程，取代常驻的 Node 启动器。播放端按需异步编译，避免阻塞控制命令。两端共用协议 v1，断线后向宿主取权威快照。 | [P1](spikes/P1-playback.md)、[MACOS_PORT](spikes/MACOS_PORT.md)、[R7 内存对照](spikes/R7-memory.md) |
| Windows 如何及时响应暂停和切歌 | 固定休眠会让刚到达的命令等待下一轮。改为等待管道任务完成，保留空闲超时驱动媒体和存活检查，避免持续缩短轮询间隔。 | [R6 命令延迟](spikes/R6-wpf-command-latency.md) |
| 谁可以恢复播放 | 独立开关互不改写，Normal／Focus 恢复声音。“今天停止”保留显式 `chooseSelf` 入口。拒绝无曲起播必须先于状态写入，避免跨日自动恢复。 | [U11](spikes/U11-mode-autonomy-restore.md)、[#26](https://github.com/A7m0spHere/dsh-feiyuFM/pull/26) |
| 如何避免慢请求抢占控制 | 平台任务与播放控制分队列，导入用输入代次取消，查询和快照按版本丢弃过期响应。播放命令复用已接受快照以减少等待，设置变更重新投影。 | [U17](spikes/U17-control-library-fixes.md)、[REV-01](spikes/REV-01-import-reset-race.md)、[REV-03](spikes/REV-03-snapshot-ordering.md)、[R3](spikes/R3-playback-navigation-prefetch.md)、[R4](spikes/R4-playback-delivery-and-reliability.md) |
| 中断后能重试几次 | 音频宿主意外退出、持续卡住、可重试错误和地址过期在每个收听实例内共用一次原曲恢复机会，避免循环重播。保留实例、位置与静音，缺口不补计，暂停和换曲可取消。 | [N21](spikes/N21-playback-interruption-recovery.md) |
| 上一首之后怎么走 | 固定历史快照和游标让用户可以沿原路径前进。显式回听保留点播例外，手动回退可预取，自动续播仍受入选池限制。 | [R3](spikes/R3-playback-navigation-prefetch.md) |
| 为什么先下载到本地 | WPF 曾无法直接打开公网媒体，PowerShell 动态编译也曾阻断握手。Node 先匿名下载到临时文件，限制大小并支持取消，代价是首播可能变慢。握手、停滞和活跃下载分开计时，避免截断仍有进度的高码率下载。 | [#19](spikes/ISSUE-19-wpf-public-media.md)、[0.2.0](releases/0.2.0.md) |
| 预热和预下载如何取舍 | 额外静音资源争用播放器，早期预热收益在后续实机上未能复现，默认关闭。保留下一首预下载，选中同一资源时接管文件和原截止时间。过早取链会增加无效请求，保留默认延迟。 | [N19](spikes/N19-wpf-audio-warmup.md)、[N20](spikes/N20-review-fixes.md)、[后端](../src/playback/backends.mjs)、[R5 下载接管](spikes/R5-media-handoff.md) |

## 选曲与补歌

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 哪些信息能代表偏好 | 平台推荐只作候选来源。画像缓存按输入变化失效，用歌单共现、艺人和播放关系补充评分，缺少依据的流派或情绪保持未知。 | [N2](spikes/N2-netease-discovery.md)、[N4](spikes/N4-environment-profile.md)、[N5](spikes/N5-seeded-recommendation.md)、[N16](spikes/N16-p0-cache-track-graph.md)、[N18](spikes/N18-p2-progress-and-relations.md) |
| 如何避免大歌单拖慢选歌 | 过去按曲目对保存全部关系，画像失效时整图重建。现在按歌单与艺人建索引，近期播放独立更新，保留权重累计与同分顺序。艺人组合不同的合作曲仍需在首次计算中心度时逐对比较。 | [N29 相似图对照](spikes/N29-track-graph-performance.md) |
| 模型负责哪一步 | 默认 `filtered` 由平台召回、模型严格筛选、本地执行。N11 直接生成歌名与 N15 仅加分的路径只保留兼容。失败只能沿用同账号的有效入选曲。 | [N22](spikes/N22-platform-first-recommendations.md) |
| 小池耗尽要不要重播 | 时间冷却和 N25 合并多批都未解决小池重复。N26 对最近 50 次实际开始执行硬限制，缺歌等待。明确点播与历史导航例外。 | [N25](spikes/N25-recent-playback-and-approved-pool.md)、[实测](spikes/R2-two-hour-playback-20261030.md)、[N26](spikes/N26-hard-repeat-window.md) |
| 手动下一首能否回退 | 无当前曲目时主动开始，或历史前进走到尽头后请求推荐下一首，依次尝试入选池、输入库、已预检可播的发现候选，耗尽后允许一次可取消刷新。保留防重复限制，失败时按实际播放状态反馈，自动续播只选入选曲。 | [N14 初版](spikes/N14-user-next-library-fallback.md)、[回归](../test/playability-filter.test.mjs) |
| 何时补歌 | 现场曾有余下预算却无歌可播。N27 在 U18 基础上取消筛选次数上限和成功冷却，按整个待播池余量补充，保留预算、并发门控与失败退避。退避时仍记录余量跨阈值，时效数据仅在一次同步读取内共享。 | [U18](spikes/U18-manual-picking-without-countdown.md)、[N27](spikes/N27-continuous-recommendation-supply.md)、[N28](spikes/N28-recommendation-performance.md) |

## 反馈与成长

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 如何保留用户意图 | 喜欢和少推荐绑定到曲目，独立于 Agent 权重与平台收藏。逐条撤销保留中立行，防止旧票复活。清空输入与重置偏好分开，两者均保留账号、历史和账本。推荐下一首不等于指定歌曲。 | [N10](spikes/N10-feedback-reset.md)、[N11](spikes/N11-model-playlist.md)、[#9](research/PREFERENCE_SIGNALS.md)、[U21](spikes/U21-feedback-management.md) |
| 哪些收听可以改变偏好 | 环境、反馈、长期偏好和 Session 影响分开。初始化仅补缺失项。按有效进度结算，选中或跳转不增加经历，跳过和失败不推断厌恶。非负成长用衰减与会话上限控制。 | [T1](spikes/T1-environment.md)、[T3](spikes/T3-growth.md)、[N1](spikes/N1-autonomous-accounting.md)、[A08](spikes/A08-sessions.md)、[早期参数](archive/README.md) |
| 重启与保留如何兼顾 | 历史与成长任务同事务，按实例幂等重放。限期保留已完成任务和命令去重记录，保留待办、历史、反馈、约束及模型账本。运行证据已有上限，撤销早期无限增长判断。 | [N17](spikes/N17-p1-retention-a09.md) |

## 模型与验证

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 零请求如何验证 | 逐曲执行与解释不调用模型。总结、歌单和筛选共用预算并入账，静态工具 token 单独核算。用故障注入和 DSH 启停对照验证，缺失数据写 `unknown`。取消两小时观察门槛，用户反馈单列。 | [N9](spikes/N9-transparent-persona.md)、[N17](spikes/N17-p1-retention-a09.md)、[R2](spikes/R2-two-hour-playback-20261030.md)、[N24](spikes/N24-dsh-background-acceptance.md)、[REV-04](spikes/REV-04-host-failure-isolation.md) |
| 什么算模型成功 | HTTP 200 和推理流不足以确认完成。检查最终回答与结束原因，拒绝截断文本，纯推理单独报错，不自动加额或重试。 | [N23](spikes/N23-model-route-completion.md) |
| 什么证据能支持改权重 | #7 的两批数据不足以证明重排收益，保留原策略。单用户盲测、可控探索和连续试用分别统计，避免混合样本。 | [#7](research/ISSUE_7_BASELINE_20261101.md)、[盲测](research/ABLATION_V2_20261111.md)、[#10](research/EXPLORATION.md)、[#11](research/TRIAL.md) |

## 界面与素材

| 问题 | 取舍与原因 | 依据 |
|---|---|---|
| 主面板保留什么 | 陪伴视图聚焦歌曲、理由和底栏控制，模型配置与用量移入设置。第四个标签页取代抽屉和重复入口，保留草稿。请求即时显示等待，暂停可抢占。沿用 PHL 视觉和本地单文件构建。 | [U7](spikes/U7-phl-ui-motion.md)、[U15](spikes/U15-balanced-layout.md)、[N22](spikes/N22-platform-first-recommendations.md)、[U23](spikes/U23-controls-and-panel.md)、[U24](spikes/U24-companion-player.md) |
| 初始化失败怎么办 | 状态分项返回，曲库独立超时与重试，避免阻塞登录入口。引导复用实际控件，数据未知时等待，老用户默认静默。 | [P0-07](spikes/P0-07-initial-state.md)、[P0-08](spikes/P0-08-client-state-ordering.md)、[U25](spikes/U25-first-use-guide.md) |
| 长时间切歌如何限制歌词占用 | 保留最近 100 首的命中能力，以异步无损压缩减少长歌词常驻对象。短歌词保持原始结构，避免每次读取都承担解压成本。账号变更与过期清理规则见契约。 | [R9](spikes/R9-retention.md)、[歌词契约](CORE_CONTRACT.md) |
| 哪些变化应触发重绘 | 整面板曾每 200ms 重绘。进度条订阅时间，歌词订阅行号，定位保留暂停，窄屏歌词下移。隐藏页保留草稿并退订进度，悬浮窗隐藏时停止计时。播放版本未变时也要检查平台和曲库版本。 | [U26](spikes/U26-console-lyrics.md)、[U27](spikes/U27-companion-horizontal-layout.md)、[提案对照](design/README.md)、[架构](ARCHITECTURE.md)、[浏览器记录](archive/README.md)、[U28](spikes/U28-ui-refresh.md) |
| 展示能否影响选曲 | 发现记录只投影当前有效批次，按 `modelCallId` 关联经历，有声听过须达到实测阈值。表达采用结构化预设与独立版本，避免引入自由指令，仅改本地说明，不进入模型事实。 | [U19](spikes/U19-recent-discoveries-prototype.md)、[U20](spikes/U20-expression-style-prototype.md) |
| 频谱为何用模拟输入 | DSH 缺少会话背景插槽，WPF 协议没有音频样本。用 `shell.overlay` 测量留白，局部 Canvas 绘制左锚横条，鲸鱼共用字符矩阵。固定步长独立于帧率，短暂切歌不重置冷却。 | [U22](spikes/U22-ascii-spectrum-backdrop.md)、[频谱测试](../test/spectrum-backdrop.test.mjs) |
| 彩蛋如何交付 | GIF、静态衍生图和六张 doll PNG 随包提供，取代本机提取方案。左右开关无文字、无悬停说明，默认关闭，同步本机偏好并保留无障碍语义。宿主常驻时预读全部图片会持续占用内存，改为按请求读取。玩偶按最大显示尺寸绘制，保留随包原图与既有授权范围。 | [U12](spikes/U12-playback-dolls.md)、[U13](spikes/U13-easter-review-fixes.md)、[第三方声明](../THIRD_PARTY_NOTICES.md) |
