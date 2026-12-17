# 决策摘要

更新于 2026-12-17。这里记录影响后续开发的选择、触发原因和替代关系。行为查[产品规格](MVP.md)，字段和数值查[控制契约](CORE_CONTRACT.md)，验证范围查[开发计划](PROJECT_PLAN.md)。旧报告所引第 0–46 节、D01–D13 及初版参数理由可从[历史索引](archive/README.md)追溯。

## 产品范围与宿主

| 日期 | 选择与原因 | 依据 |
|---|---|---|
| 2026-09-27～10-02 | 交付 DSH 插件，复用宿主认证和侧栏。主面板与悬浮条取代独立 Tauri 窗口和桌宠，关闭面板仍能播放。原生窗口与 DPI 实验只作历史参考。 | [U3](spikes/U3-dsh-settings.md)、[U4](spikes/U4-quick-login.md)、[桌面探针](spikes/P0-05-desktop.md) |
| 2026-10-01～18 | 使用官方 DSH 的认证 RPC 和资源注册接口，避免修改宿主、手写 profile 或新增监听端口。由插件管理器或 DSH CLI 注册。宿主验证优先隔离 profile，日常 Desktop 单独记录 | [U5](spikes/U5-official-desktop.md)、[交付说明](DELIVERY.md) |
| 2026-11-04 | 正式包改名为 `dsh-feiyufm`，保留原 RPC、命令、环境变量和数据路径，便于用户升级时沿用曲库与偏好。 | [0.1.0](releases/0.1.0.md) |
| 2026-11-04 | GitHub 安装缺少运行依赖，源码清单中的 bundle 标记又会让 pnpm 跳过解析。只在临时发行树加标记，打包前后核对锁定依赖，发布前显式测试和验包。 | [P0-07](spikes/P0-07-initial-state.md)、[脚本](../scripts/README.md) |
| 2026-11-17～18 | QQ 接入采用无监听 Worker。为避免切源与账号资料混淆，次日用每实例单账号替代双登录原型。曲库、反馈、历史和推荐池按账号归档，Agent 长期偏好和模型预算归实例。 | [N8](spikes/N8-qq-provider-implementation.md)、[账号契约](CORE_CONTRACT.md#9-单账号与-qq-接入) |
| 2026-11-28 | 免费 QQ 实测中 `pay_play=0` 也可能无法完整播放。改用当前账号批量取链验证，受限曲仍可作参考，禁止用试听片段代替整曲。复用后台预检及账号内短效备选链接，减少前台重复等待。 | [现场样本](archive/README.md)、[可播回归](../test/playability-filter.test.mjs) |
| 2026-12-12 | 同一账号可能并发刷新 Cookie，不能只比较字符串。网易云私有请求返回时核对原账号上下文，切号后拒绝旧响应，避免污染新会话。 | [#26](https://github.com/A7m0spHere/dsh-feiyuFM/pull/26) |

## 进程、数据与播放

| 日期 | 选择与原因 | 依据 |
|---|---|---|
| 2026-09-27 | Core 用 Node ESM、`node:test`、`node:sqlite`；先验证宿主再锁实现。Provider 管平台、Playback 管声音、Core 管队列，可见页面不拥有音频 | [P0-01](spikes/P0-01-dsh.md)、[P0-06](spikes/P0-06-local-data.md)、[架构](ARCHITECTURE.md) |
| 2026-09-27 | Windows 使用隐藏 STA PowerShell＋WPF，经同用户命名管道和协议 v1 控制。断线取权威快照，不靠过期 supervisor 缓存；测试 WAV 现场生成 | [P1](spikes/P1-playback.md) |
| 2026-09-27～10-03 | 环境、显式反馈、Agent 偏好和 Session 影响分别保存；初始化仅补缺失偏好。有效进度与位置分开，历史／成长任务同事务、实例幂等重放，未知不写 0 | [T1](spikes/T1-environment.md)、[T3](spikes/T3-growth.md)、[N1](spikes/N1-autonomous-accounting.md) |
| 2026-09-27 | 成长只作有界非负更新，跳过和平台失败不代表讨厌，因此必须有衰减和 Session 上限，不能“选中就加分”。首版数值及理由见早期参数记录 | [T3](spikes/T3-growth.md)、[A08](spikes/A08-sessions.md)、[早期参数](archive/README.md) |
| 2026-10-05 | 已完成成长任务和命令去重保留 30 天，未完成作业、收听历史、反馈、约束和模型账本保留；证据原本已有界，撤销“日志无限增长”的判断 | [N17](spikes/N17-p1-retention-a09.md) |
| 2026-10-07 | 丢失音频宿主、持续 15 秒卡住或可重试失败先恢复原曲一次，与过期地址共享预算；保持实例／位置／静音，不补计缺口，暂停和换曲可取消 | [N21](spikes/N21-playback-interruption-recovery.md) |
| 2026-10-09 | macOS 复用协议 v1，以 Swift AVPlayer／同用户 Unix socket／Keychain 适配；首次编译 Helper 到私有数据目录。Secret 不进入进程参数，Windows 路径保留 | [MACOS_PORT](spikes/MACOS_PORT.md) |
| 2026-10-11～13 | DPAPI 助手是生产依赖，移入 `src/providers/` 并随包验证；CLI 登录仍是仓库工具。退出先停用内存会话，删除失败保留撤销引用与重试，不误报清理成功 | [beta.3](releases/0.1.0-beta.3.md)、[REV-02](spikes/REV-02-credential-cleanup.md) |
| 2026-10-23 | #12 将项目 HTTP transport 从无来源 Cookie 与自动跳转改为显式单 origin、路径／安全属性 Cookie、受控同源跳转及有界正文。Node 原生跨端口跳转未复现 Cookie 转发，不记为泄露事件；固定版本接口包内部 HTTP 不随此次重写。移除新登录借用旧 jar 的回退，CLI 模拟必须使用回环与内存凭据 | [REV-05](spikes/REV-05-http-transport-boundaries.md) |
| 2026-11-03 | 上一首之后应能沿原历史前进。Core 用固定快照游标导航，显式回听保留点播例外。URL 预取与媒体预加载分别管理，选定目标先交接，过期请求退役。手动回退可预取，自动续播仍不使用它。 | [R3](spikes/R3-playback-navigation-prefetch.md) |
| 2026-11-03 | N19、N20 的早期预热收益在后续实机上未复现。额外静音资源与真实媒体争用，5 个持有者切歌需 9–14 秒，关闭时为 5–6 秒。因此默认关闭，保留显式配置和下一首预加载。 | [N19](spikes/N19-wpf-audio-warmup.md)、[N20](spikes/N20-review-fixes.md)、[后端](../src/playback/backends.mjs) |
| 2026-11-03 | 复用播放命令已接受的快照，减少完整投影和事件传播等待。设置更新仍重新投影，远端媒体等待单独计时。 | [R3](spikes/R3-playback-navigation-prefetch.md)、[R4](spikes/R4-playback-delivery-and-reliability.md) |
| 2026-11-06～07 | WPF 公网打开失败而本地成功。改为匿名、有界、可取消的临时文件下载，接受首播等待代价。PowerShell 动态编译曾在握手前失败，下载转交 Node，WPF 只开本地媒体。网易云编号 CDN 优先 HTTPS 并保留签名，仍有低速超时。 | [#19](spikes/ISSUE-19-wpf-public-media.md) |
| 2026-11-07 | 现场 TUN 规则会影响实际出站。插件显式选择应用层直连或代理，平台请求和音频下载共用该设置。系统分流由用户管理，不能由插件配置推断实际路线。 | [网络对照](spikes/assets/NETWORK-proxy-settings.json)、[架构](ARCHITECTURE.md) |
| 2026-11-28 | 高码率下载可能持续有进展却被统一超时打断。将握手／停滞和活跃下载总时限分开，仍允许用户取消。 | [0.2.0](releases/0.2.0.md) |
| 2026-12-16 | 延续 R3 的独立取链与媒体预取。选中同一资源时，前台接管正在下载的文件和原截止时间。模拟提前取链会在暂停、改点和短有效期场景增加请求，保留 3 秒默认延迟。 | [R5 下载接管](spikes/R5-media-handoff.md) |

## 推荐与用户控制

| 日期 | 选择与原因 | 依据 |
|---|---|---|
| 2026-10-02～03 | 真实来源先验证再接发现缓存；账号推荐不称为 Agent 风格。使用有来源的曲目／艺人／关系，流派和情绪保持未知 | [N2](spikes/N2-netease-discovery.md)、[N4](spikes/N4-environment-profile.md)、[N5](spikes/N5-seeded-recommendation.md) |
| 2026-10-03～04 | 喜欢／少推荐独立可撤销，不覆盖 affinity 或同步平台收藏；重置偏好与清空输入分开，均保留账号／历史／账本。下一首是用户触发的推荐，不是用户指定歌曲 | [N10](spikes/N10-feedback-reset.md)、[N11](spikes/N11-model-playlist.md) |
| 2026-10-05 | Normal／Focus 恢复声音；独立开关不改另一个开关。“今天停止”必须有 `chooseSelf` 恢复入口，失败返回真实原因，避免按钮看似失效 | [U11](spikes/U11-mode-autonomy-restore.md) |
| 2026-10-05 | 画像显式失效缓存；个人相似图用歌单共现、艺人和播放关系补充本地评分。关系事实可进入模型输入，不靠孤立歌名猜风格；Last.fm 富化待 key | [N16](spikes/N16-p0-cache-track-graph.md)、[N18](spikes/N18-p2-progress-and-relations.md) |
| 2026-10-07 | 用户收拢为“参考歌曲 → 平台候选 → LLM 严格筛选 → 本地播放”。取代 N11 直接生成歌名和 N15 仅加分不排空的默认路径；旧数据／内部兼容保留。失败仅保留同账号有效旧歌单 | [N22](spikes/N22-platform-first-recommendations.md) |
| 2026-10-08 | 平台工作与播放控制分开排队；曲库全库搜索／后端分页，迟到平台和查询结果不可覆盖新状态。清空／重置／撤销另以输入代次取消旧导入，快照以 revision／commandVersion 去旧 | [U17](spikes/U17-control-library-fixes.md)、[REV-01](spikes/REV-01-import-reset-race.md)、[REV-03](spikes/REV-03-snapshot-ordering.md) |
| 2026-10-18 | 总数会丢失歌曲归属。将喜欢／少推荐绑定到具体候选，撤销后移除该信号。这项修订只改变信息传递，算法收益需单独评估。 | [#9](research/PREFERENCE_SIGNALS.md) |
| 2026-10-21～30 | 时间冷却未挡住短周期重复。N25 合并多批入选歌，但小池耗尽仍会重复。根据两小时反馈，N26 改为最近 50 次实际开始的硬限制，缺歌等待，明确点播和历史导航除外。 | [N25](spikes/N25-recent-playback-and-approved-pool.md)、[实测](spikes/R2-two-hour-playback-20261030.md)、[N26](spikes/N26-hard-repeat-window.md) |
| 2026-11-28 | 少量可播曲或未配置模型时，主动开始／下一首可在入选池和输入曲库耗尽后尝试预检可播的发现缓存，再做一次可取消刷新。保留防重复窗口与自动播放边界。补歌失败时以扬声器实际播放状态为准。 | [N14 初版](spikes/N14-user-next-library-fallback.md)、[回归](../test/playability-filter.test.mjs) |
| 2026-12-12 | “今天停止”期间拒绝无曲起播须先于状态写入，防止跨日被自动事件恢复。显式恢复入口仍可解除限制。 | [#26](https://github.com/A7m0spHere/dsh-feiyuFM/pull/26) |

## 模型与验证口径

| 日期 | 选择与原因 | 依据 |
|---|---|---|
| 2026-10-03～05 | 逐曲执行／解释零模型请求；总结、歌单和候选筛选为计划内低频调用，共享预算并全部入账。此项取代早期笼统“音乐零请求”；静态工具描述的 token 影响单独核对 | [N9](spikes/N9-transparent-persona.md)、[N17](spikes/N17-p1-retention-a09.md) |
| 2026-10-12 | HTTP 200／推理流不代表成功；必须检查最终回答和结束原因。输出耗尽不应用截断文本，纯推理独立报错，不自动加额／重试；输出可设 64–4096，默认 256、共享预算保留 | [N23](spikes/N23-model-route-completion.md) |
| 2026-10-16～30 | 取消连续两小时观察门槛。后续用户反馈单独保留。逐曲零请求用故障注入与 DSH 启停对照验证，缺失指标保留 `unknown`。 | [R2](spikes/R2-two-hour-playback-20261030.md)、[N24](spikes/N24-dsh-background-acceptance.md)、[REV-04](spikes/REV-04-host-failure-isolation.md) |
| 2026-11-01 | 现场 32 首入选均在防重复窗口内，后台筛选次数已用完但预算仍有余额。先前 U18 只取消手动等待，N27 进一步取消筛选次数上限与成功冷却，按整个池的可播余量补充。保留共享预算、并发限制和失败退避。 | [U18](spikes/U18-manual-picking-without-countdown.md)、[N27](spikes/N27-continuous-recommendation-supply.md) |
| 2026-12-16 | 补歌心跳只计算供给条件。即使平台还在退避，也要记录可播余量跨过 12 或 24 首的时刻。曲库摘要按已提交的输入变化失效，时间敏感的数据仅在单次同步读取内共享。 | [N28](spikes/N28-recommendation-performance.md) |
| 2026-10-18～11-11 | #7 两批数据不足以证明重排收益，保留原策略。单用户盲测、可控探索、连续试用各自回答不同问题，不能合并样本或据此直接调权重。 | [#7](research/ISSUE_7_BASELINE_20261101.md)、[盲测](research/ABLATION_V2_20261111.md)、[#10](research/EXPLORATION.md)、[#11](research/TRIAL.md) |

## 界面、表达与素材

| 日期 | 选择与原因 | 依据 |
|---|---|---|
| 2026-10-02～07 | 保持 PHL 视觉和现有角色，客户端本地模块生成单文件，不新增动效库。主界面聚焦歌曲／理由／控制，模型和用量收入设置，取代旧画像与 token 常显要求 | [U7](spikes/U7-phl-ui-motion.md)、[U15](spikes/U15-balanced-layout.md)、[N22](spikes/N22-platform-first-recommendations.md) |
| 2026-10-07 | 用户要求 GIF、静态衍生图与六张 doll PNG 一起打包，取代最初仅本地提取方案；开关无文字／无悬停说明、默认关闭，保留键盘／无障碍语义及本机同步。打包指令不改变素材许可 | [U12](spikes/U12-playback-dolls.md)、[U13](spikes/U13-easter-review-fixes.md)、[第三方声明](../THIRD_PARTY_NOTICES.md) |
| 2026-10-18 | U19 先做当前有效批次只读投影，沿用历史 JSON、以 modelCallId 关联经历；有声听过须实测 audibleMs 达阈值。不增表／发送／通知／模型调用或永久跨批历史 | [U19](spikes/U19-recent-discoveries-prototype.md) |
| 2026-10-18 | U20 用 settings 的结构化预设与独立 revision，避免 persona.md／自由指令的额外范围。仅改变有依据的本地说明，音乐状态优先；不进入模型事实，保存不阻塞播放 | [U20](spikes/U20-expression-style-prototype.md) |
| 2026-10-18 | 用户选择反馈管理首版仅查看与逐条撤销。沿用反馈表、增加独立递增版本；撤销留中立行以防重置恢复复活旧票，保留当前歌曲实例校验。以 DSH 插件及隔离 profile 验证，不以日常 Desktop 为前置 | [U21](spikes/U21-feedback-management.md) |
| 2026-10-28～30 | DSH 没有会话背景插槽，WPF 协议没有音频样本。用 `shell.overlay` 实测正文留白，在局部 Canvas 绘制模拟频谱。左锚横条取代海面和底锚竖柱，固定步长独立于绘制帧率。鲸鱼与频谱共用字符矩阵，缩放时统一重绘，短暂切歌不重置冷却。 | [U22](spikes/U22-ascii-spectrum-backdrop.md)、[频谱测试](../test/spectrum-backdrop.test.mjs) |
| 2026-11-01～03 | 主面板信息过密，改用陪伴视图和常驻底栏。第四个设置标签取代抽屉及全局重复入口，保留草稿。播放请求先反馈等待，暂停可抢占未确认的命令。 | [U23](spikes/U23-controls-and-panel.md)、[U24](spikes/U24-companion-player.md) |
| 2026-11-03 | 署名、来源、复用范围和许可集中在一份声明。生成器只更新依赖清单，保留人工核对内容。 | [第三方声明](../THIRD_PARTY_NOTICES.md) |
| 2026-11-04 | 依赖缺失、旧应答和卡住的曲库查询都可能遮住登录入口。初始化分项响应，曲库独立超时与重试。引导复用实际控件，数据未知时等待，老用户默认静默。 | [P0-07](spikes/P0-07-initial-state.md)、[P0-08](spikes/P0-08-client-state-ordering.md)、[U25](spikes/U25-first-use-guide.md) |
| 2026-11-05～28 | 歌词默认原文，支持点击定位并保留暂停，跳过时长不计入经历。为了减少留白，角色与文本始终并排，窄屏歌词下移，宽屏由内层限制内容宽度。 | [U26](spikes/U26-console-lyrics.md)、[U27](spikes/U27-companion-horizontal-layout.md)、[提案对照](design/README.md) |
| 2026-12-12 | 进度插值曾使整个面板每 200ms 重渲染。进度条订阅毫秒值，歌词订阅行号。动效不移动播放按钮，隐藏的悬浮条停止计时。 | [架构](ARCHITECTURE.md)、[浏览器记录](PROJECT_PLAN.md) |
| 2026-12-17 | 延续进度局部订阅。曲库与平台状态能在播放版本不变时独立改变，所以单独核对曲库版本。保留隐藏页以免丢失草稿，只有可见区域订阅进度。 | [U28](spikes/U28-ui-refresh.md) |
