# 维护脚本索引

从仓库根目录运行。常规入口由 `package.json` 管理；脚本名称不代表生产验收已经通过。

## 构建与离线检查

| 入口 | 作用 |
|---|---|
| `npm run check` | Node 版本、源码语法与客户端 bundle 一致性 |
| `npm run build:client` | 从 `src/ui/client/` 生成 DSH 单文件客户端 |
| `npm run build` | 生成客户端、检查、构建 `dist/` 并运行 debug smoke |
| `npm test` | 自动化回归；Windows 和 macOS 默认包含对应的静音 WPF 或 AVFoundation 回归，需可用音频环境 |
| `npm run audit:acceptance` | 验收引用和文档链接核对，只检查证据存在，不替代运行验收 |
| `npm run verify:lifecycle` | 在隔离临时状态目录验证生命周期，不访问真实 DSH home |
| `node scripts/playback-navigation-latency.mjs --out <新目录> [--repo <源码目录>] [--real-provider] [--wait-natural]` | Windows 新建隔离 DSH Web profile、真实认证 RPC/挂载客户端/静音 WPF，记录 1/4/10/20 秒 next、快速点击（controller 同步与 GUI 顺序点击）、next→pause、历史前进与自然续播。默认本地静音媒体；`--real-provider` 读取本机 FeiyuFM 数据库和 DPAPI 凭据的副本，仅改隔离副本并禁用模型，远端自然结束需 `--wait-natural`。分别记录状态投影与 DOM 显示，范围和结果见 [R3](../docs/spikes/R3-playback-navigation-prefetch.md)、[R4](../docs/spikes/R4-playback-delivery-and-reliability.md) |
| `node scripts/verify-dsh-integration.mjs --runtime-node <exe> --runtime-root <bundled-dsh> --out <新目录> [--package <tarball>] [--model-home <已有home>]` | Windows／macOS 后台真实 DSH Web profile、认证 RPC、Session、原生静音播放、成长与停用；传 `--package` 时安装最终包，合成 Provider 探针也从该 profile 的实际安装目录加载生产模块并核对版本。显式提供模型 home 才调用模型。范围及复现见 [N24](../docs/spikes/N24-dsh-background-acceptance.md) |
| 上述入口增加 `--repeat-policy`，不传 `--model-home` | 受控 filtered、两批合成批准、原生静音播放的窗口／失败／重启／待播池验证，并核对小池耗尽等待、普通 next 不能绕过最近 50 次硬窗口；预算为 0，不调用真实模型，见 [N26](../docs/spikes/N26-hard-repeat-window.md)，旧证据见 N25 |
| `npm run research -- --help` | #7 单批推荐只读导出、离线比较与人工评价；见 [研究说明](../docs/research/README.md)，不调用模型或播放 |
| `npm run research -- trial-init / trial-report` | #11 生成任务卡与自愿参与材料、校验并匿名汇总本机反馈；完整参数见 [试用操作卡](../docs/research/TRIAL.md) |
| `npm run research -- signals --out <新目录>` | #9 用固定合成候选检查反馈、成长、重置与切号语义；[语义表与边界](../docs/research/PREFERENCE_SIGNALS.md)，不访问生产数据库或真实模型 |
| `npm run research -- exploration --input <快照> --out <新目录>` | #10 复用 #7 指标比较探索边界与排名假设；[操作和限制](../docs/research/EXPLORATION.md)，没有新模型请求或生产策略切换 |

托管 CI 通过 `FISHFM_TEST_REAL_AUDIO=0` 跳过真实媒体回归，协议和控制测试仍运行。不要把跳过、引用审计或构建当作生产通过。

## 预览、包与素材维护

| 入口 | 作用与输入 |
|---|---|
| `npm run preview:ui -- --react-root <已有 node_modules> --port 4179` | 模拟 UI；`/spectrum-ab` 对照密度柱与亚字符扭曲、12/24fps；复用生产渲染与样式，不访问账号或播放歌曲 |
| 同一预览服务的 `/guide` | 首次引导隔离预览；可选新用户、已有曲库、模拟已授权、P0 失败、曲库未知、存储不可用场景。仅使用模拟 RPC，全部图片复用生产资源路由 |
| `node scripts/probes/first-use-guide-ui.mjs --url http://127.0.0.1:4179/guide --out <全新目录>` | 真实 React／生产 bundle／Chrome 的焦点、Tab／Enter、跨重载状态、窄屏及减少动态效果验证，不读取真实账号 |
| `node scripts/probes/initial-state-install.mjs --package <源码目录> --out <全新目录> --guide` | 官方隔离 DSH、默认真实 Core／空库的引导与真实进程重启验证；源码目录模式拒绝依赖故障注入和旧数据复制。`--guide` 只导航／聚焦，不发起扫码、导入、播放或模型流 |
| `node scripts/probes/initial-state-install.mjs --package <源码目录> --out <全新目录> --lyrics` | 官方隔离 DSH 的生产歌词区域、默认原文、认证歌词／seek 路由及输入拒绝验证；空库检查未登录的定位守卫，不登录或播放。可加 `--artwork` 对照素材 HEAD 长度与 GET 全部字节 |
| `npm run verify:package` | 核对统一版权声明、随包许可与 npm dry-run 白名单；测试版要求 beta 标签，正式版本要求 latest；不发布 |
| `npm run pack:release -- --pack-destination <目录>` | 构建／检查后在临时发行树加入 bundle 标记，生成自带依赖的 tgz；源码 manifest 不宣称已打包依赖。发布前另跑 `npm test` 和 `npm run verify:package`，只发布已检查的 tgz，不直接发布源码目录 |
| `node scripts/probes/release-rehearsal.mjs --out <全新目录>` | 只在临时源码副本设为 0.1.1，重复构建、比对 tgz、核对锁定依赖并以空缓存正常离线安装；仅对本机只读模拟 registry 做 publish `--dry-run`，验证文件／目录生命周期差异，不发布也不修改仓库版本 |
| `node scripts/probes/wpf-branch-compare.mjs --baseline <main 源码快照> --out <全新目录>` | 校验播放源码／两项媒体测试相同，记录音频环境，按 main→fix→fix→main 串行执行原始测试；不增加阈值、不跳过或改动音频设置 |
| `node scripts/probes/initial-state-install.mjs --package <tgz> --out <全新目录>` | 官方隔离 DSH、默认生产 Core、认证 minimal RPC、安装客户端的登录入口与阶段诊断；`--missing-dependency` 注入缺包，`--database-from <库> --reinstall` 只读复制旧库并核对重装保留，`--online` 允许普通源码依赖解析，`--qr` 只申请二维码、授权由用户完成 |
| `node scripts/verify-installed-package.mjs <consumer-directory>` | 在已安装的隔离消费者目录核对入口、资源、依赖及本机音频宿主握手；消费者通常应在仓库外 |
| `node scripts/verify-macos-credentials.mjs [安装包根目录]` | 在 macOS 登录钥匙串用随机测试项验证写入、跨进程读取、目录隔离、更新和删除，默认使用当前源码 |
| `node scripts/verify-windows-credentials.mjs <installed-package-root>` | 必须在 Windows 上实测已安装包的 DPAPI：PowerShell 7、5.1、仅 5.1 PATH 的写入/跨进程读取/删除；使用合成数据，不输出凭据。非 Windows 明示不适用 |
| `node scripts/probes/initial-state-install.mjs --package <tgz> --out <新目录> --single-account` | 隔离真实 DSH 的双适配器注册、单扫码限制、QQ 二维码、取消和重启验证。仅通过认证 RPC 操作，账号授权由用户另行完成 |
| `node scripts/probes/qq-provider-live.mjs --out <新目录>` | 独立 QQ 真实账号验证，手机 QQ 扫码后检查导入、搜索、取链、静音音频、歌词、推荐与重启恢复。使用新建隔离加密存储，结束清理临时凭据，仅保存脱敏步骤结果 |
| `node scripts/dependency-notices.mjs` | 仅更新版权声明中的依赖清单，核对 README／子目录原文与补充通知；`--check` 只检查是否过期；生成结果需审阅并提交 |
| `node scripts/import-doll-artwork.mjs --source <Workshop目录>` | 按 U12 来源 hash 提取原图；正常安装不需要再提取 |
| `python scripts/cutout-whale-pot.py --source <原附件>` | U10 指定附件的逐帧资产构建，不用于普通运行；工具依赖见 U10 |

素材声明见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)，素材文件只维护在 `src/ui/assets/`；原型和真实客户端共用这套资源路由。

## 音频、账号与观察

| 入口 | 实际边界 |
|---|---|
| `npm run smoke:playback` | 本机 WPF／AVFoundation 合成测试音，无平台账号。默认发声，设置 `FISHFM_PLAYBACK_VOLUME=0` 可静音 |
| `node scripts/probes/wpf-command-latency.mjs [基线宿主.ps1]` | Windows 本机静音 WAV，分 PowerShell 版本测暂停应答、预加载切换应答和实际进度确认延迟。可选传入可信的旧版宿主做对照。见 [R6](../docs/spikes/R6-wpf-command-latency.md) |
| `node scripts/probes/media-memory.mjs` | 分进程回环测试前台和预下载，逐次核对复用与清理。macOS 加 `--native <可信旧版源码根目录>` 测静音 AVFoundation 播放、备用就绪和交换后的占用。 |
| `node scripts/probes/macos-memory.mjs` | macOS 临时空库、网易云模块加载、静音播放器与本机回环下载的内存对照。加 `--p0` 只测真实平台空库、SDK 注册与首次离线请求、播放和暂停。`--audio` 单测播放子进程，`--latency <可信旧版源码根目录>` 交错比较直启前后的应答和起播。需 Swift 编译器及 vmmap，输出指标见 [R7](../docs/spikes/R7-memory.md) |
| `npm run login` | 网易云独立扫码探针，凭据使用探针引用，插件登录在 DSH 设置完成 |
| `npm run observe:runtime -- --seconds <时长> --out <报告>` | 附着已运行生产插件的证据，不启动第二个 Core |
| `node scripts/observe-processes.mjs --seconds <时长> --out <报告>` | Windows 进程资源只读观察，不输出命令行/凭据 |
| `node scripts/audit-real-observation.mjs --report <报告> --database <库>` | 只读数据库核对既有真实观察，不实例化 Core |
| `node --expose-gc scripts/probes/core-retention.mjs <模式>` | `markers` 模拟宿主输出，`lyrics 1000` 测千行歌词缓存，`switches 10000` 以临时 SQLite 和模拟音频检查 Core 重复点播。 |
| `node --expose-gc scripts/probes/playback-retention.mjs swap 120 300` | macOS 静音连播 300 秒再预加载切换 120 次。换成 `direct` 可跳过预加载，末参数为 0 可直接切歌。 |
| `node scripts/probes/native-switch-memory.mjs` | macOS 用 vmmap、heap、lsof 与 leaks 检查探针自己的 Swift 进程，比较直接打开与备用交换。见 [R9](../docs/spikes/R9-retention.md)。 |
| `npm run soak -- --fake --minutes 5` | 合成耐久演练；延长到 120 分钟仍不能代替 A09 的真实平台/DSH 对照 |

不要为了“整理仓库”执行登录、真实发声、生产观察或长跑。需要这些证据时按 [开发路线](../docs/PROJECT_PLAN.md) 的具体任务运行。

| `node scripts/probes/evidence-failure.mjs` | 复现 REV-04 的日志写失败（合成故障）；只打印观测 JSON，不是测试、不改产品 |
| `node scripts/probes/evidence-review.mjs` | 复核 REV-04 的永久失败/恢复/回调/接管语义；同上 |
| `node scripts/probes/evidence-flush-cost.mjs` | 量测同步 flush 成本（合成上限） |
| `node scripts/probes/evidence-flush-realistic.mjs` | 量测真实事件混合下的 flush 成本 |
| `node scripts/probes/recommendation-performance.mjs` | 用合成内存库核对推荐供给、快照、摘要耗时与选歌指纹。加 `--cpu` 测每组 300 次心跳，加 `--steady` 在 267 首曲库上跑三组各 5,000 次。见 [N28](../docs/spikes/N28-recommendation-performance.md) |
| `node --expose-gc scripts/probes/track-graph-performance.mjs [旧版track-graph.mjs路径]` | 合成曲库测建图、关系查询与历史更新。传入可信的旧版模块后同时比对度数、邻居顺序、相似度、种子和选歌结果。见 [N29](../docs/spikes/N29-track-graph-performance.md) |
| `node --expose-gc scripts/probes/ui-memory.mjs <React 18 所在 node_modules> <Chromium 可执行文件>` | 使用生产 UMD、已构建的客户端、模拟 RPC 和隔离浏览器。测素材路由、歌词切页与玩偶绘制像素，核对手动滚动位置与跳转。 |
| `node scripts/probes/ui-refresh.mjs` | 用两组内存曲库统计 33 次状态读取中的快照、平台、曲库请求和控制器通知。先运行 `npm run build:client`。见 [U28](../docs/spikes/U28-ui-refresh.md) |

`make-tone.mjs`、`client-bundle.mjs` 和 `fixtures/` 是脚本复用模块/替身。早期 P0 探针放在根 [spikes/](../spikes/README.md)，当前流程以本索引和生产源码为准。

`scripts/probes/` 是**审计探针**，不是测试：`test/` 下的一切都会被 `node --test` 执行，因此探针放在这里以免混进套件、虚增测试数。它们只打印观测 JSON 供报告引用。

`node scripts/read-last-error.mjs <实际 music.sqlite 路径>` 是 #19 的独立只读取证助手，兼容 npm 0.1.1；仅输出固定消息白名单（含中文 WPF pack URI 报错）、安全错误码和 HRESULT，不导出自由文本或凭据，不把重现宿主版本当作故障进程事实。详见 [#19](../docs/spikes/ISSUE-19-wpf-public-media.md)。
