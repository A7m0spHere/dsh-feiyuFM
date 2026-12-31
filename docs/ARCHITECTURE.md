# 技术架构

更新：2026-12-31。本文维护进程、模块职责和数据流；字段、数值门控与恢复细节见 [控制契约](CORE_CONTRACT.md)，部署及验收状态只看 [开发状态](PROJECT_PLAN.md)。

## 运行结构

```text
DSH 插件宿主（index.js）
 ├─ Adapter / CoreBridge：事件、工具/命令、进程生命周期
 ├─ 认证 RPC：主面板与 shell.overlay
 ├─ PersonaModelService：复用 DSH 模型，执行低频调用
 └─ 独立 Node Core
     ├─ MusicCore：播放状态、队列、用户命令与决策版本
     ├─ Provider：平台适配、导入、候选、搜索、资源解析
     │   └─ QQ Worker → 固定 SDK 的无监听 handleRequest
     ├─ 本地选择器 / 平台缓存 / LLM 入选歌单
     ├─ MusicStore：SQLite、反馈、历史/成长与模型账本
     └─ PlaybackService → 本机 IPC → WPF / AVFoundation 宿主
```

音频不依赖可见页面；停用插件清理其 Core／Playback。生产入口复用宿主认证路由，不新增监听端口，宿主接入依据见 [U5](spikes/U5-official-desktop.md)。结构不能替代完整退出、多窗口或并发的现场验证。

## 模块职责与代码入口

| 模块 | 负责 | 入口 |
|---|---|---|
| Adapter / Bridge | 真实事件映射、工具／命令注册、Core 启停和重建 | `index.js`、`src/dsh-adapter.mjs` |
| Core Host | RPC、Provider／Playback 协调、维护和画像缓存 | `src/core-host.mjs` |
| Music Core | 队列、用户优先、命令版本、收听完成 | `src/core.mjs` |
| Provider | 账号／来源／候选／搜索及短期资源；不选曲 | `src/providers/` |
| Network | 应用层直连／自定义代理配置、版本和每请求独立 Agent；Provider 与媒体暂存共用 | `src/network.mjs` |
| 推荐 | 输入画像、种子、发现缓存、相似图、评分、旧歌单核对 | `environment`、`recommendation`、`discovery`、`track-graph`、`selection`、`model-recommendations` 模块 |
| 模型 | 事实包、路线、预算预留、筛选、usage 与调度 | `src/persona*.mjs` |
| Playback | 独立音频进程、IPC、版本守卫和真实时间线；不选曲／写库／读凭据 | `src/playback/` |
| Storage / Growth | 迁移、事务、幂等、反馈和有界成长 | `src/storage.mjs`、`src/growth.mjs`、`src/feedback.mjs` |
| UI / Expression | 状态投影、命令、本机展示偏好和确定性表达 | `src/ui/client/`、`src/ui/dsh-settings.mjs`、`src/expression.mjs` |
| 运行证据 / 研究 | 有界脱敏采集与写入健康；研究工具只读导出／离线回放 | `src/runtime/`、[脚本索引](../scripts/README.md) |

网易云固定使用 `@neteasecloudmusicapienhanced/api@4.40.1`。Provider 注册时只解析包和所需模块路径，首次请求通过账号与取消检查后，才加载共享请求模块和对应接口。跳过会扫描全部接口并加载 Express 的包入口。QQ 固定 `@yakult-green-tea/qq-music-api@3.3.7` 的 `/serverless` 公开入口，在延迟启动的 Worker 内经消息调用。Worker 的独立 fetch 上下文采用请求级网络配置和取消信号，退出时一并终止。两平台共享 Provider 状态机，Core 统一管理每个插件实例的单账号登录。版本、来源与许可查 [第三方声明](../THIRD_PARTY_NOTICES.md)。

## 推荐与状态所有权

导入 → 来源事实／用户环境 → 仅补缺失的 Agent 偏好。显式喜欢／少推荐与成长分开保存，候选事实按歌曲带反馈；不从未知流派、情绪或工作上下文猜信号。

默认 `filtered`：参考输入召回所选平台候选 → `discovery-filter` 预留／批量挑选 → 按预留索引映射 → 本地只执行入选歌单。账号、批次和代次保护旧响应；普通失败可保留同账号有效旧歌单，切号／清空不能复用。旧直接生成歌名／搜索核对保留内部兼容，见 [N22](spikes/N22-platform-first-recommendations.md)。

本地选择先过滤硬约束、不可播、当前和冷却，再按 `local-v7` 的偏好、关系、反馈、重复限制与模型排名评分。自主续播不回退输入；用户主动开始／下一首在入选池与输入库都耗尽时，可依次回退输入曲库和平台发现缓存中已确认可播的候选并记录来源，回退池为空时允许一次可取消的找歌刷新。逐曲选择／解释／控制不请求模型，总结／歌单／筛选共用预算和账本。

Core 是播放状态唯一所有者；用户环境／反馈、Agent 经历／偏好、表达风格各自保存。U19 是当前批次的只读投影；U20 只改变本地说明，使用独立配置 revision，不改变播放 revision 或模型事实。

推荐状态和补歌检查在一次同步读取中共享平台、可播性和最近播放窗口。后台检查只计算可选余量及是否需要刷新。参考曲库的已评摘要按输入变化失效，选曲与画像按批读取曲目和反馈。对外快照仍由 Core 独立复制。测量方法见 [N28](spikes/N28-recommendation-performance.md)。

平台召回、选歌评分和歌单关系事实共用每个 MusicStore 的相似图。曲库索引保留歌曲与歌单、艺人的双向关系，播放序列单独维护。评分按需查两首歌的相似度，关系事实只遍历目标歌曲所属的组与相邻播放，召回种子排序才计算中心度。画像失效不再连带清空曲库索引。版本范围见[控制契约](CORE_CONTRACT.md)，对照见 [N29](spikes/N29-track-graph-performance.md)。

## 并发与故障

用户命令去重，播放变更取消旧解析并更新版本；迟到结果不能撤销暂停或新曲目，结束／成长按实例幂等。慢平台任务与播放／状态读取分开处理；重置使旧导入失效，客户端快照及查询统一去旧，细节见契约第 2–3 节。

多 Session 共享一条音乐队列，但活动会话与短期影响隔离；只允许安全事件尝试自主启动。真实事件字段与采集边界见 [N7 宿主契约](spikes/N7-host-contract.md)。Core 可由桥重建；音频断线取权威快照，中断恢复、解析与替换均有预算，暂停和换曲可以取消。插件卸载调用 `CoreBridge.dispose()` 阻止停用后的重启，依次经 `shutdown`、stdin EOF 与进程树终止收尾；`fishfm-core` 附带 `--owner-pid` 看门狗并在关机时取消在途平台请求与原生音频宿主。

## 音频、持久化与客户端

Windows 使用隐藏 STA PowerShell 中的 WPF `MediaPlayer`，优先 `pwsh`、后备 Windows PowerShell，经同用户命名管道通信。宿主等待连接或下一条完整命令，空闲时每次等待上限为 200 ms。每批最多处理 8 条命令，随后处理媒体事件、进度和父进程存活检查。断线后继续播放并重新等待连接。

macOS 实验性适配用 Swift `AVPlayer` 和同用户 AF_UNIX socket。PlaybackSupervisor 直接启动并管理原生进程。播放首次需要 Helper 且无缓存时异步运行 `/usr/bin/swiftc`，构建期间可响应停用，成功后将可执行文件原子写入私有目录。Keychain 同步调用复用同一缓存。静听用真实音频静音，位置与有效／Agent／有声时长分开累计，seek、睡眠和失联不补计。预热配置、故障码和恢复预算只在契约第 6 节维护。

数据遵循 `DSH_HOME`，默认 `~/.dsh/fishfm/`；实体与保留规则见契约第 7 节。历史、统计和成长入队同事务，重启保留曲目／位置并强制暂停。Cookie 用 Windows DPAPI CurrentUser 或 macOS Keychain，SQLite 只存引用；加密文件存在不等于会话有效。短期媒体 handle 只在 Provider→Playback 间传递，不进 UI、数据库或模型事实。

运行证据有界脱敏，写失败必须可见；未采集的 DSH 请求／上下文指标保持 `unknown`。来源事实的本地投影不等于推荐质量，研究回放也不等于完整 Core 重演。

`src/ui/client/` 为维护源，`src/ui/dsh-client.js` 为受 Git 管理的生成 bundle，改后构建同步。React 由宿主提供；`preview:ui` 仅服务 loopback 白名单和模拟 RPC。独立 `bridge/ipc/window-state` 验证模块不代表产品交付独立桌面窗。目录、生成物和维护命令统一查 [仓库入口](REPOSITORY.md)。

[素材路由](../index.js)注册时只保留 [白名单](../src/ui/artwork-assets.mjs) 路径，GET 按请求流式发送，HEAD 仅读取文件元数据。彩蛋开启时，[玩偶层](../src/ui/client/dolls.mjs)按最大绘制尺寸生成位图，退出后释放位图和画布。宿主不支持位图缩放时仍可使用原图。安装包与预览共用原始素材。

工作区背景由 `spectrum-backdrop` 挂到 `shell.overlay` 并测量真实会话留白；`spectrum-bars` 负责固定步长模拟与连续亮度场，`spectrum-whale` 只改写同一字符矩阵，`spectrum-canvas` 用上下亚字符位移将左锚水平条绘制到一个透明局部 Canvas。它只读安全播放投影，不承载音频或改变布局；未来频段输入的本地边界见契约，视觉取舍见 [U22](spikes/U22-ascii-spectrum-backdrop.md)。

U24 主面板按陪伴视图组织，2026-11-02 修订将设置从右侧抽屉迁入第四个页面，与正在听、发现记录、偏好与反馈共用页面切换和底部播放控制；各页面首次访问时挂载，之后通过 hidden 切换可见性，保留表单草稿和折叠状态。主面板（含电台设置标签页）与悬浮窗仍共享客户端控制器与同一 Core，DSH 全局设置不再有独立入口。进度条和歌词共用面板内的播放时钟。进度条订阅毫秒值，歌词订阅当前行号，进度插值不触发面板重渲染。[唱片悬浮窗](../src/ui/client/floating.mjs) 根据宿主原生窗口留白与实际可用尺寸放置唱片和控件，位置计算由 [recordPlacement](../src/ui/client/presentation.mjs) 负责。外圈和展开面板共用同一进度时钟，隐藏时停止计时，实际音频仍由 Playback 管理。可选歌曲从整个有效批准池投影安全元数据，不把 UI 列表当成固定播放队列；没有新增播放器宿主或模型调用路径。见 [U24](spikes/U24-companion-player.md)。

[U28](spikes/U28-ui-refresh.md) 在保留页面草稿的同时，跳过隐藏页因播放进度产生的重复渲染。账号、连接和扫码等状态变化仍会传递，返回页面时显示最新数据。Core 歌词服务保存最近使用的规范化结果，大条目异步压缩，读取与解压后均核对账号代次，具体边界见[契约](CORE_CONTRACT.md)。切换到其他标签页时，歌词区退订播放时钟并卸载逐行按钮，保留同曲数据、显示选项、跟随状态和手动浏览位置。折叠的候选列表只挂载前三行。悬浮窗和频谱分别订阅自己的显示开关，显示时才订阅播放状态。普通轮询按[曲库版本](CORE_CONTRACT.md)复用当前页，播放、平台和曲库各自判断变化。

## 单账号与平台会话

Core 全局登记扫码尝试与当前账号，平台随账号确定。SQLite 活动表供曲库、选择器和历史查询使用，切换时把账号私有记录事务性归档并加载目标账号。推荐缓存归属由平台和稳定账号 ID 决定，旧请求通过账号 revision 和取消信号失效。

QQ 使用 sealed 会话，稳定运行时密钥与 token 通过 DPAPI／Keychain 保存。重启后后台验证账号资料，HTTP 200 空资料映射为失效。并发续期共用独立请求，各等待者可以分别取消，退出取消整个账号的请求与私有资源。当前 Worker 入口、实包与待验边界见 [N8 实施记录](spikes/N8-qq-provider-implementation.md)。
