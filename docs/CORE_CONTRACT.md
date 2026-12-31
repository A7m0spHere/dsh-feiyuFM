# 内部控制契约

更新：2026-12-31。本文只维护内部字段、命令与边界，DSH 外部接口经 Adapter 映射；职责见 [架构](ARCHITECTURE.md)，用户行为见 [MVP](MVP.md)，实现／部署／验收状态只看 [开发状态](PROJECT_PLAN.md)。历史理由查 [决策摘要](DECISIONS.md) 与 [实验记录](spikes/README.md)。

## 1. 曲目、账号与资源

Track key 为 `(provider, providerTrackId)`，`provider` 仅为 `netease/qq`，字符串键为 `provider:providerTrackId`。标题不能替代 ID，不凭同名跨平台合并。可带 `title/artist/artists/durationMs/metadataSource`，缺失时长和特征保持未知。

Provider 暴露账号和能力状态，`resolve(track, {signal, version})` 返回 `{handle, expiresAt?}`。handle 仅交 Playback，不进 SQLite、Core/UI 快照或模型输入。缺能力、过期账号、无可播资源和空候选分别报告。

网易云导入可指定 `source/playlistId`，保留实际来源、sourceRef、数量及失败尝试。核对 `login_status` 账号 ID 后才保存平台凭据引用（Windows DPAPI，macOS Keychain）；退出先停用会话，再按第 3 节的失败／重试规则清理。QQ 使用手机 QQ 扫码，账号确认与恢复见第 9 节。

项目 HTTP transport 必须显式提供独立于端点表的单一 `trustedOrigin`。Core 将网易云固定为 `https://music.163.com`；QQ 生产路径经第 9 节的 Worker 调用 SDK，自定义 HTTP profile 必须声明自己的 origin。URL 中不接受用户名／密码，默认只允许 HTTPS；`allowInsecureLoopback` 仅供显式 IP 回环测试。端点在构造与每次请求前校验，`redirect: manual` 最多跟随 5 次同源跳转，跨源（含端口／子域变化）和 HTTPS→HTTP 在发下一次请求前拒绝；301/302 的 POST 与 303 按 GET 续接，307/308 保留方法与表单。

每个 transport 独有 Cookie jar，不再支持注入共享 jar。`useSecret` 清空旧会话后，将已有原始凭据头绑定至本 origin 的 `/`；HTTP `Set-Cookie` 按来源校验 Domain，并保留 Path／Secure／到期与删除语义。origin 始终精确匹配，父域 Cookie 也不扩大可访问站点；`toSecret(url)` 只输出该 URL 可发送的 Cookie。`loginQr/loginPoll` 使用请求内新 jar，既不发送旧 Cookie，也不从旧 jar 补全登录结果；共用 Provider 状态机同样不允许该回退。`includeCookies: false` 不发送、不吸收、不返回本地会话；描述符不能自行附加 Cookie／Authorization 或 Host 头。

`HTTP_LIMITS` 默认正文 4 MiB、Cookie 16 KiB；`maxResponseBytes/maxCookieBytes` 可在 transport／内部 adapter 配置调整，`maxRedirects` 在 transport 调整。正文同时检查 Content-Length 和解压后实际流字节，超限取消流；Cookie 输入与全 jar（含路径）均受限，更新失败不部分写入。边界错误为 `endpoint_untrusted/redirect_blocked/redirect_limit/response_too_large/cookie_too_large/invalid_cookie`；网络失败只暴露固定描述和 `ETIMEDOUT/ECONNRESET`，不携带原始错误 URL、凭据或 cause。CLI 的 `FISHFM_NETEASE_BASE` 只接受 `--dry-run` 的 IP 回环模拟端点，不读取持久化凭据。

以上 HTTP 跳转／流式限额不改写固定版本网易云接口包内部的 Axios 请求；接口包调用、固定域名与验证边界见 [REV-05](spikes/REV-05-http-transport-boundaries.md)，不能据此宣称所有第三方 HTTP 路径都已受同一限额保护。

## 2. 用户命令

歌词由 Provider 的 `lyrics(track,{signal})` 独立读取。网易云通过固定接口包的 `lyric` 模块匿名请求，既不读取／发送用户会话，也不保存响应 Set-Cookie；歌词权限失败不使播放账号过期。`supportsLyrics()` 与能力投影如实标明支持情况，QQ 支持按 MID 读取 LRC。

`lyrics={track,source,format,status,lines,text}`，状态为 `synced/unsynced/unavailable/instrumental/unsupported`；同步行含 `id/startMs/endMs/text/translation/romanization`，时间统一毫秒，未知结束时间为 null。普通 LRC 经 lrc-kit 解析，按时间排序／合并同时间行、应用 offset，副行只匹配相差不超过 250ms 的最近原文时间；不按行号拼接，不补造翻译或时间。每个原始文本上限 256000 字符、5000 行，展示行文本最多 2000 字符；这是解析后的限额，不覆盖接口包内部 HTTP 流。

Core 独立歌词服务最多缓存 100 首，按曲目及账号状态／登录代次隔离，成功保留 24 小时，无词／纯音乐保留 10 分钟；失败不缓存。读取时清理过期项和同平台过时登录代次，退出当前账号时清空缓存并取消在途读取。逐行歌词达到 128 行或纯文本长度达到 4,096 个 UTF-16 代码单元时，尝试在内存中无损压缩。缓存命中共享解压任务、分别返回独立副本，不续期。最多四个不同取词请求并发，同键共享等待，12 秒截止，关闭时取消。歌词全文不进入 SQLite、播放快照、模型输入或日志。客户端仅在「正在听」可见或唱片悬浮窗处于展开态且已连接时取当前曲目，超时、隐藏、收起或换曲取消本地等待并拒绝迟到响应。仅客户端对 `fishfm/lyrics` 的 HTTP 503 或平台接口码 503 进行自动重试，依次等待 600ms、1500ms，三次尝试共用页面 17 秒截止时间。服务端要求等待更久时停止自动尝试。权限、限流、无词和纯音乐不触发此重试。

命令带非空 `commandId`，可带 `expectedRevision`。重复命令返回当前快照，旧 revision 返回 `stale_revision`；接受后递增 `decisionVersion`，影响播放时递增 `commandVersion` 并取消旧解析。播放控制可附安全格式 `traceId`，只用于关联 UI/RPC 的计时，不替代 `commandId` 或改变幂等语义；带 traceId 的应答附 `timing={traceId,coreReceivedAt,coreAcceptedAt}`。客户端 `getPlaybackTrace()` 保留最多 200 条内存时间戳，按播放实例关联 UI 投影，自动续播不冒用上次点击的 traceId，不增加轮询或控制请求。

| 命令 | 参数 | 约定 |
|---|---|---|
| `pause/resume` | 无 | 暂停优先；恢复保持自主/声音设置，宿主仍持有暂停曲时直接恢复，否则重新解析并尝试恢复位置；确认恢复后重建后台预取 |
| `seek` | `playInstanceId/positionMs` | 目标为非负安全整数且小于已知时长；仅作用于当前已就绪实例和支持原地定位的宿主。保持暂停意图与实例，递增命令版本去旧；异步失败写独立 `seekError`，不触发自动换曲 |
| `next` | 无 | 历史回退后优先沿固定游标前进，回到最新位置后才走队列/推荐选择器；历史前进绕过自动防重复窗口，仍跳过禁播/不可播；后续历史全部被阻止时返回 `no_next_history` 且游标不动；暂停期间换曲仍暂停 |
| `previous` | 无 | 返回实际播放历史中的上一首；用户显式操作可绕过最近 50 首自动防重复窗口，但仍跳过禁播/不可播；连续返回用固定历史游标，不因新播放记录来回跳；无更早可播返回 `no_previous`；暂停期间换曲仍暂停 |
| `requestTrack` | `track` | 明确点播并解除暂停，不自动改声音或自主开关；禁播返回 `constraint_conflict` |
| `setListening/setHumanPlayback/setDiscovery` | `value: boolean` | 独立开关；关闭自主会暂停当前 Agent 曲目 |
| `setVolume` | `value: number`，有限且为 `0..1`，可选 `previousVolume: 0 < number <= 1` | 正值保存音量并开启声音。0 关闭声音并保留最近一次非零音量，拖动合并时可用 `previousVolume` 原子保存刚才选中的非零值。保持播放版本、当前实例和暂停意图 |
| `setDiscoveryRate` | `value: 0..1` | filtered 模式作筛选偏好，0 不自动播陌生曲；旧兼容模式仍作池选择概率 |
| `setMode` | `normal/focus/silent/off` | normal/focus 启用自主并恢复声音；silent 静听；off 关闭两开关并暂停 |
| `stopForToday/chooseSelf` | 无 | 禁止当日自主并暂停 / 解除当日限制、开启自主并尝试恢复 |
| `banTrack/unbanTrack` | `track` | 独立用户约束，不暗中取消禁播 |
| `setTrackFeedback` | `track, playInstanceId, value: -1/0/1` | 校验当前曲目与实例，旧实例返回 `stale_track`；不改 affinity 或平台收藏 |
| `resetTaste/resetLibrary` | `value: {clearFeedback: boolean}` | 保存可撤销恢复点，与去重记录同事务；模型预留/运行中返回 `summary_busy` |
| `undoTasteReset` | 无 | 恢复最近恢复点，缺备份返回 `no_reset_backup`，重置后新增反馈优先 |
| `setRecommendationMode` | `value: filtered/llm/platform` | filtered 默认平台召回后筛选；后两项保留内部兼容，界面不提供旧来源切换 |

`settings.volume` 保存最近一次非零输出音量，范围 `0 < volume <= 1`，旧数据缺省为既有的 `0.35`。`humanPlayback=false` 时界面显示 0%。`setVolume` 通过现有认证 `fishfm/command` 转发，客户端采用独立串行写入并合并在途拖动的最新值，保持暂停／换曲可用。旧响应继续受快照 revision 与播放代次保护，在途非零响应不会覆盖用户刚选择的恢复音量。音量同步失败显示独立 `volumeError`，保留当前曲目，可重试。音量调节不刷新画像或平台候选。

快照附 `playbackCapabilities.seek`（当前宿主／实例是否可原地定位）、`seekPending={playInstanceId,positionMs}|null` 和 `seekError={code,message}|null`。接受跳转时保留真实旧位置，宿主确认后允许位置前移或后退并重新锚定；失败查询实际宿主位置，不伪造已到达。新暂停／换曲取代旧定位，快速连点以最后有效版本为准；重启清空等待和跳转错误。客户端在等待时复用 500ms 的轻量控制刷新，逐行滚动本身不增加 RPC。该位置变动不累计收听、不登记 started，不修改推荐或最近 50 次记录。

悬浮窗使用客户端本机偏好 `fishfm.widget.visible.v1` 和 `fishfm.widget.position.v2`。位置为可用区域左上角起算的 CSS 像素 `{left, top}`，不含宿主标题栏和边距。v2 缺失时兼容 v1 的 `{edge, top}`，首次移动保存自由坐标，重置写入 `null` 恢复默认位置。窗口缩放仅校正显示位置，不覆盖用户选择。

主面板底栏、悬浮快捷控制和歌词共用 `seek`。进度条悬停与拖动预览只在本地计算，松手时最多提交一次，取消或切换实例时丢弃旧手势。进度条最右端的目标限制为 `durationMs - 1`，实际播放位置及失败由快照确认。

`resetTaste` 保留输入曲库；`resetLibrary` 还清空输入/来源及队列。两者保留账号、历史、约束与模型账本，不改变当前播放。重置边界前的成长不能重新写回旧偏好。

成功的 `resetLibrary/resetTaste/undoTasteReset` 使此前接收的在途及排队平台导入失效；提交前校验独立输入代次，过期导入返回 `cancelled`，不写曲库、来源或偏好。暂停、音量等播放控制不改变输入代次，且仍可越过慢平台队列。

无当前曲目时主动 `resume` 起播记 `user-start`，推荐下一首记 `user-next`，两者均为 `selectedBy='agent'`，保留来源、评分和 decisionId；`requestTrack` 与显式历史前后导航记为 `selectedBy='user'`。历史快照在首次回退时固定，导航产生的新播放记录不改变快照或方向；新推荐、自然续播和指定歌曲重新锚定。尚未开始的当前选择只作为内存导航锚点，不据此新增实际开始记录。历史加载失败明确报错，保留该目标的游标位置，后续导航继续检查禁播/不可播；实际播放沿用原历史、有效进度和成长规则，不自动写喜欢反馈。选择不是有效收听，旧历史不倒改归属。

今天限制到期不自动解除暂停。无当前曲目时，要求开始自主而失败应返回 `autonomy_blocked/no_candidates`，不得静默无操作。完整控制语义见 [MVP 第 3 节](MVP.md)。

## 3. Host、UI RPC 与快照

初始化必须先完成 `bridge.start()`。Core 启动异常通过 `startup-error` 返回固定错误码；缺依赖为 `dependency_missing`，启动超时为 `core_start_timeout`，意外退出为 `core_exited`，请求超时为 `core_request_timeout`。不把原始异常、路径或凭据放进启动应答。

`fishfm/state` 的 snapshot 为必要结果；platforms／library 分别结算，失败时保留其余成功结果，附 `platformError`／`libraryError` 固定描述与安全错误码，不伪造平台可用性或清空已有曲库。platforms 失败时客户端收起账号操作并提供“重试连接状态”；曲库失败不阻断可用平台的扫码入口。客户端状态读取 18 秒到期后必须结束本次等待、释放读取锁，即使宿主 RPC 忽略 abort 也能重试；迟到应答不写入新状态。

曲库不参与初始化的完成屏障：snapshot／platforms（完整读取时还含原有画像项）就绪后，只收集此时已完成的 library；未完成则返回 `libraryPending:true` 并取消本次初始曲库请求，不伪装成读取失败。客户端通过既有 `fishfm/library` 独立读取；轮询不取消或重复启动该查询，旧页码／旧代次不能覆盖新结果。独立读取同样有 18 秒实际结束等待的上限，超时只显示曲库错误和重新查询入口，保持平台登录可用；失败后由用户重试或后续成功的状态曲库结果恢复。沿用现有接口和持久化结构。

已连接的客户端仅对当前账号、相同关键词与分页、已成功接收的曲库页，在 `minimal:true` 时带 `knownLibrary`（上次的非空 `library.revision`，最多 160 字符）。此时桥接层用 `snapshot` 的 `includeLibraryRevision:true` 请求附带版本。Core 在应答顶层返回可选的 `libraryRevision`，不改播放快照。版本一致时省略曲库页，仍读取平台状态。版本不同或缺失时返回 `libraryPending:true`，同时给出实际的 `libraryRevision`（未知为 `null`），让客户端核对校验期间开始的搜索，按需补读当前页。主动搜索、翻页和重连直接读取。补读失败时保留原计数和重试入口。换号时清空旧查询、反馈筛选和页码，拒绝迟到的旧账号结果。

页面隐藏或最后一个订阅退出时，保留查询条件与曲库页，但暂时禁止用旧首曲起播和点击旧列表。恢复后先校验，不变的页直接可用。仅播放状态的 `playbackOnly` 应答不能让旧页恢复可用。已有曲目的播放与暂停不依赖此校验。

独立查询尚未完成时，`minimal:true` 携带 `libraryInFlight:true`，不重复请求曲库页。桥接层仍在快照请求中校验曲库并在 `fishfm/state` 应答顶层返回 `libraryRevision`，无法取得版本时为 `null`。版本变化立即停用旧页。若搜索结果先到，轮询核对刚接收的页。若轮询先到，迟到的旧结果不展示，沿用原查询条件与 18 秒截止时间补读。若无法取得版本，一次搜索至多为此原因补读一次，兼容无版本的宿主。

版本只用于相等比较，包含 Core 实例随机标识、当前平台及来源版本、曲库成员与已导入曲目元数据的连接内计数、SQLite `data_version`。计数由临时触发器随事务回滚，元数据计数独立于推荐摘要。其他连接提交时保守失效。版本读取失败仍可查询曲库，未返回版本的页不参与复用。

导入、清空输入库与撤销恢复确认成功后，客户端推进曲库读取代次并取消确认前的独立查询；迟到查询及轮询不能覆盖新库。写入期间若用户切换查询／页码，旧写响应的曲库页被丢弃，保留用户选择并重新读取一次。写响应自身返回 `libraryPending` 时也走同一独立读取，不阻塞写入完成或播放控制。

轮询与平台操作共用状态投影：`platformError/libraryError` 不因操作成功而丢失；收到新的平台／曲库数据才清对应旧错误，未返回的曲库保留原缓存。平台读取失败时清除可用性缓存，界面显示未知／失败并提供重试，不能把旧 authorized 当成当前授权。真实授权判定仍由 Core 完成。复现与回归见 [P0-08](spikes/P0-08-client-state-ordering.md)。

平台操作开始及应答／恢复时推进独立的平台代次，轮询只可写入同代的平台状态与错误；旧轮询不能在退出后恢复旧授权或清除新错误。该保护只丢弃过期的平台字段，不取消同时进行的播放快照和独立曲库读取。

初始化诊断记录 `type=initialization`、`phase=core-start/snapshot/platforms/library`、`status=started/ok/error`、安全 `code` 与 `durationMs`。客户端 `getInitializationTrace()` 保留最多 60 条 RPC 阶段、错误码及耗时；不携带请求 payload、账号、曲名、Cookie、二维码 key 或链接。证据与安装边界见 [P0 初始化修复](spikes/P0-07-initial-state.md)。

P1 引导只使用客户端状态与既有读取：`libraryReady` 表示收到带有效 total 的实际曲库结果，不以默认空数组判断首次使用；自动判定还等待面板原有 profile 读取就绪。账号、曲库、当前播放／队列／导航、已有收听／偏好等证据用于静默旧用户，未知数据不自动展示。没有新增 RPC、服务或数据库字段。

同一浏览器 profile／origin 内以 `fishfm.guide.v1` 保存 `{version:1,status}`，只含 `started/skipped/completed/existing` 枚举；`started` 在新客户端重启时重新依据使用证据判定，跳过／完成／已有使用保持静默。主动重开不覆盖既有持久化关闭记录，后续显式跳过／完成才写新状态；同源 storage 事件同步关闭，异常降级为本次内存状态。`guideVisible/guideStage` 是临时界面状态，不送入 Core 或模型；步骤跳转只切页、展开和聚焦，复用真实登录／导入／播放控件，不自动执行它们。见 [U25](spikes/U25-first-use-guide.md)。

Host 协议 v1 使用 JSON-lines：启动发 `ready`，请求返回带 `id` 的 `result/error`，状态变化发 `state`，退出发 `exiting`。快照含递增 `revision`、开关、策略、队列、当前实例、暂停和错误，不含凭据或 handle。插件卸载经 `CoreBridge.dispose()` 标记永久停用（后续 `start()` 拒绝为 `core_disposed`），按有界超时依次发送 `shutdown`（默认 600ms）、关闭 stdin、等待退出（1600ms）并在超时后终止进程树（500ms）；`fishfm-core` 支持 `--owner-pid` 看门狗（1500ms 轮询）与 2200ms 退出兜底，收到终止信号或 stdin 关闭时取消在途平台请求并由 `PlaybackSupervisor.dispose()`（500ms/600ms/400ms）停止音频宿主。

客户端所有快照入口统一拒绝较低 `revision`；相等时拒绝较低 `commandVersion`。正常 Core 重启保留存储 revision，增加 commandVersion 并恢复暂停，因此重连可接收暂停，重启前迟到响应不能覆盖它。独立 playbackEpoch 继续保护本地播放命令取代的请求。

`command` 应答代表接受后的快照，可能仍是 `resolving`；异步失败经后续状态呈现。控制/读取不被慢账号或导入排队，stdio 持续接收取消命令。调试用 `wait` 等媒体任务收尾，`setQueue/autonomous` 为固定候选及调试入口。

播放链路（2026-11-03 优化）：切歌时先并行启动平台解析与（旧宿主上的）停止，解析结果命中资源缓存或后台预取时不再请求平台；宿主声明 `autoplay/reuseSwitch` 能力时，`load` 一次完成打开、静音与起播，且用 `Open()` 替换旧源而不先 `Stop()+Close()`，避免把网络流拆除耗时放进用户等待路径；旧宿主仍走 `stop→resolve→load→mute→play` 兼容路径。宿主声明 `preload` 能力时，下一首的媒体在后台用备用播放器打开（`preload`），切歌时暂停旧播放器并交换引用（`load{usePreload:true}`），用户等待从一次冷打开变成一次换源；备用流在暂停/选中其它曲目时取消。恢复（宿主丢失/媒体过期/卡顿）强制重新解析，不复用刚失败的 handle。预取/预加载只是建议：失败或选曲变化只意味着回退到按需解析。额外静音预热与下一首预加载独立，配置见第 6 节。

URL 解析与媒体预加载分为两个阶段。Core 每次写入解析缓存时分配独立的 `mediaId`，只在进程内传给 `PlaybackService.preload`、`isPreloaded(resource, mediaId)` 和 `load`。复用要求解析身份、handle、已连接的宿主代次一致。换号或过期重新取链即使得到相同 URL 也不能复用旧媒体。`state().preloadStatus` 为 `idle/loading/ready`，仅 `ready` 才可请求原生播放器交换，`load()` 的 `preloaded` 表示实际交换结果。

从头播放且命中未完成的预加载时，前台接管同一次下载或正在打开的本地文件，沿用预取开始计算的截止时间。旧的预取等待者不得再打开或释放该文件。暂停、换曲、重置账号和关闭服务都可取消前台任务。旧原生打开请求的超时只结束该请求，不断开前台管道。接管不改变选歌或计入收听，仍以播放宿主的实际开始和进度为准。

后台 `preload` 与 `preloadCancel` 超时只移除并拒绝对应的 IPC 请求，忽略迟到应答，不能断开前台播放的连接。前台 `load` 保留原有的超时断开保护。备用目标更换时，Core 立即清除旧就绪标记，新的后台任务由其独立控制器标识，直到宿主确认就绪。

预取先看历史前进或自动推荐；自动池无候选时，可按手动 next 的同一 `libraryFallback` 路径准备资源，但只允许手动 next 使用该回退曲，不能据此扩大自动续播范围。窥视保存并恢复 RNG，包含自动失败与曲库回退的同一选择顺序；真实选择继续由 Selector 执行。播放命令 RPC 复用 dispatch 已生成的快照，避免接受后重复计算平台发现投影；设置命令仍在更新 Provider 状态后返回新投影。

CoreHost 周期发布先检查 Core revision，未变化时不计算完整快照。发现状态变化仍通过原回调递增 revision 后发布。一次同步读取可共用账号、候选、可播性、入选池和近期播放窗口。触发平台刷新后重新读取状态，异步回包仍校验账号和候选代次。画像和筛选内部只读所需的 Core 字段，对外快照仍独立复制。

默认 `filtered` 的 400 ms 心跳只检查补池条件，不计算展示列表。允许补池且没有筛选任务时，先按当前可播余量维护 12／24 首的补池状态，再判断在途请求和失败退避。满足平台刷新时间且需要补池，才检查是否还有可筛选候选。手动刷新、登录恢复、模型请求预算和最近 50 次硬窗口沿用原规则。

筛选结果成功提交后，在自主选曲前按新池更新补池状态，不触发平台刷新。达到 24 首后即使立即起播降至 23 首，也保持停止补池。仅有平台适配器、未绑定 MusicStore 时，`filterInputs` 返回 `null`，主机沿用兼容状态查询，适配器不提供未经核验的待筛曲目。

`discovery_filter_v1` JSON 无法解析时，状态、发现手记、筛选预留和旧库入选池重建统一按没有上一批处理。读取和预留不覆盖损坏记录，下一次成功筛选按原事务更新。有效入选池继续保留，损坏批次不能补出入选曲。其他存储错误仍向上抛出。

共享解析由独立 AbortController 所有，后台取消仅撤销自己的等待；切歌选中同一资源时先交给前台，过时目标才中止底层解析。单次前台等待 4 秒，后台/底层请求上限 15 秒；前台超时会退役并中止旧请求，100ms 后真正重新请求一次，迟到结果不写缓存。缓存/预加载失效或宿主失败均保留按需加载和既有有界恢复路径。默认预取仍在确认开始/直接恢复后延迟 3000ms，保留并发资源保护。计时只记录 traceId、版本、播放实例、阶段与命中事实，不传 URL 到 UI/证据文件，见 [第二轮修复](spikes/R3-playback-navigation-prefetch.md)。

状态、发现、环境、选择与批准池投影使用批量查询（`unavailableKeys/environmentKeys/effectiveListenKeys/feedbackScores` 等），投影内容不变；逐曲 SQLite prepare 曾让一次快照占 100–360ms 并阻塞事件循环。媒体打开失败按 code 分类并在 `playback-error` 记录 `downloadProgress/bufferingProgress/openElapsedMs/expiresAt/resourceAgeMs`（不记录 URL）；`media_open_timeout`/`media_stalled` 退避 1 分钟，`media_failed`/`media_download_failed` 5 分钟，当前账号无完整音源的 `media_unavailable`/`resource_unavailable` 排除 24 小时（按账号归档隔离，重新扫码登录当前平台时清理）。WPF `MediaOpened` 只在 `status='loading'` 时生效，超时后迟到的打开事件不能标记新状态。见 [R4](spikes/R4-playback-delivery-and-reliability.md)。

网易云 `resolve()` 在资源进入 Core 缓存前，将 `http://m<数字>.music.126.net`（默认端口或显式 `:80`）升级为 HTTPS 默认端口，原始路径、查询与 fragment 逐字节保留，`expiresAt/version` 沿用解析结果。规则限于该编号域名结构；凭据形式、非标准端口及其他来源使用原解析结果。前台、恢复和预加载共用 Provider 结果。

Core 运行记录用 `metadata.playbackPipeline=media-handoff-v1` 标识本版计时口径。`media-download` 的 `phase` 为 `headers/complete/error/cancelled`，保留单次下载随机 `traceId`、发起时的 `version` 和 `background`、`protocol`（仅 `http/https`）、可用时的 `httpStatus/declaredBytes`、`receivedBytes/durationMs` 和失败安全 `code`。前台下载带播放实例 UUID。预取转前台时，`media-handoff` 用同一下载 UUID 关联前台的 `playInstanceId` 和新 `version`，原下载的版本不变。`phase` 区分 `downloading/opening/ready`，`durationMs` 从预下载开始算到接管。预取的宿主命令和就绪记录也保留下载标识。下载与接管事件不含歌曲键、地址或账号。

`playback-stage` 和 `playback-error` 按发起命令的 `version` 归属，前者用 `status=ok/cancelled/error` 标明该阶段的结果。版本只接受非负安全整数。旧记录缺失版本时不能凭日志到达次序推断所属命令。

从下载起点到首个响应头（含重定向）和首个音频块分别记为 `firstResponseMs`、`firstByteMs`。`transferMs` 从首个到最后一个非空音频块，`idleMs` 从最近进展到结束，含文件收尾。未观测到的阶段省略。超时附 `timeoutReason=stall|total`，下载错误仍用 `details:{stage:'download'}`。按播放实例和命令版本核对 `playback-stage.resolve`（前台取链等待）、`host-command.load`（本机打开含 IPC）及 `started.durationMs`（Core 开始解析到收到起播事件）。这些区间可重叠，不能相加推算用户听到声音的时间。时限见第 6 节，验证见 [R5](spikes/R5-media-handoff.md)。

应用层代理设置通过认证 `fishfm/network-proxy` RPC 读取／保存。空 payload 只读取；写入需 `{mode:'direct'|'proxy',url,expectedRevision}`，返回 `{networkProxy:{version:1,revision,mode,url}}`。`network_proxy_v1` 保存在既有 settings 表，缺失或损坏记录采用 `{version:1,revision:0,mode:'direct',url:''}`。URL 校验接受 HTTP／HTTPS 主机与有效端口，拒绝认证信息、非根路径、查询、fragment 和控制字符；代理模式要求有效地址。保存事务核对 `expectedRevision`，冲突为 `network_proxy_conflict`，无效输入为 `invalid_network_proxy`，错误消息为固定文本。同值保存保持 revision，实际变化推进 revision。

`src/network.mjs` 使用 Node 24 内置 `Agent({proxyEnv})`，每次请求读取最新保存设置并持有独立 Agent。直连模式显式清空应用层 HTTP(S) 代理并采用 `NO_PROXY='*'`；自定义模式仅采用所保存代理。既有平台 HTTP transport 使用同一网络客户端的 fetch 适配，网易云社区 SDK 在其 AsyncLocalStorage 调用上下文中用 Axios 请求拦截器设置对应 Agent，音频由 Node 暂存器按同一策略下载后交给 WPF／实验性 AVFoundation 本地打开。设置生效边界是随后发起的请求，在途响应与原取消／超时规则继续完成。UI 仅在网络卡首次挂载或重连时读取，保存与读取有独立代次，迟到旧响应不能覆盖新设置或未保存输入。

上述直连范围为应用代理。用户指定 TUN／VPN 分流由外部管理；客户端和网络层如实说明该范围。宿主模型请求仍使用其既有路线。每请求 Agent 的退出、失败、取消与响应关闭均须释放，接口的手动重定向、Cookie origin 约束与解压后大小限制不变。媒体暂存的大小和超时见第 6 节。

UI 经宿主认证 `/api` 调用；完整白名单见 [dsh-settings.mjs](../src/ui/dsh-settings.mjs)，不能把全部 Core 命令自动暴露给浏览器。

| RPC | 返回/用途 |
|---|---|
| `fishfm/state` | 默认返回 `snapshot/platforms/library/insights/persona/features`，可携带 `library:{query,offset,limit}` 保留查询页；`playbackOnly:true` 仅返回权威 `snapshot`，不读曲库／画像／模型清单；`minimal:true` 返回 `snapshot/platforms/features` 和按需读取的曲库页，支持 `knownLibrary/libraryInFlight`，不读画像、不 warm 模型，供首屏轮询使用 |
| `fishfm/profile` | 按需返回 `insights/persona/summaryModels/features/accountRevision`；面板切到画像相关标签页时请求一次，播放实例变化或断线重连后刷新一次，不进入 2.2s 轮询 |
| `fishfm/library` | 当前账号曲库搜索与分页，`library.accountRevision` 标明数据归属，可选 `library.revision` 用于后续状态轮询，只读查询使用既有播放状态 |
| `fishfm/command` | 白名单用户命令与更新状态 |
| `fishfm/lyrics` | `{track:{provider,providerTrackId}}`，只允许当前曲目；独立只读请求返回 `lyrics`，不返回或改写播放快照 |
| `fishfm/login-start/login-poll/logout` | `provider=netease / qq` 指定扫码、账号确认与退出，省略时沿用网易云。扫码确认使用本次 attemptId，写操作携带快照 accountRevision |
| `fishfm/import/playlists` | 接受同一 `provider`，来源导入与账号歌单保留数量／尝试轨迹 |
| `fishfm/discovery-refresh` | 后台刷新状态，可补跑一次有预算的筛选；可选携带当前账号平台的 `seedTrack` 作为首轮唯一高优种子发散召回，不移动常规种子轮换游标，沿用 1 分钟手动节流与账号隔离 |
| `fishfm/persona-summary/persona-recommendations` | 旧展示总结 / 平台召回后模型筛选；后者不生成歌名 |
| `fishfm/persona-budget/persona-output/persona-automatic` | 预算、输出上限与自动更新设置 |
| `fishfm/expression-style` | 独立表达配置，参数和版本规则见第 8 节；不返回播放快照 |
| `fishfm/feedback-list` | `query/filter/offset/limit`，返回 `feedbackPage`，不返回播放快照 |
| `fishfm/feedback-clear` | `track/commandId/expectedRevision/view`，返回 `feedbackPage/feedback`，版本属于反馈域 |

U23 客户端将请求中状态与音频状态分开投影；暂停可抢占当前页面未确认的播放／换曲，撤销其 RPC 等待并忽略迟到的应答／错误，已写入 Core 的命令仍由 Core 接管。每个写请求有自己的取消控制器与超时；旧请求不能释放新请求的 UI 锁或覆盖其快照。待确认或 `resolving/selecting` 时，以 500ms 间隔串行读取 `playbackOnly`；正常轮询仍为 2200ms，隐藏、取消订阅、停用时清理加速计时器。页面恢复可见或首个界面订阅建立时立即读取。主面板已卸载且两个浮层均隐藏时停止状态轮询。不增加模型调用或更改原生音频协议。见 [U23](spikes/U23-controls-and-panel.md)。

`logout` 分离会话停用与持久化清理：清理失败返回 `credential_cleanup_failed`（可重试），带 `cleanupPending/sessionDisabled`；内存 secret、cookie jar、扫码会话与发现缓存仍清空。数据库保留 `revoked` 引用，重启不复用残留凭据；账号显示 `login_required/cleanupPending`，再次退出可重试删除。只有删除完成或凭据已不存在才移除引用并提示清理成功。

Host `library` 接收 `query/offset/limit`：关键词最多 200 字符，offset 为非负安全整数，limit 为 1–100（默认 12）。按标题/艺人/平台 ID 在全库搜索，返回 `total/matched/query/offset/limit/tracks/firstTrack`；偏移超出结果时收敛到最后一页，空结果回到 0。`firstTrack` 取当前播放平台的首曲，独立于查询，供手动模式在空搜索结果时开始播放。只返回安全曲目元数据，UI 不接受音频 URL。`insights` 统计按最近 200 次决策关联，不代表历史全期；反馈、成长与解释独立。业务错误有应答不等于 Core 断连；平台失败后以补查状态的结果更新连接标记，无法补查时保留实际错误语义。客户端平台任务与播放命令分别持有取消控制器；慢登录/导入不阻塞播放控制或状态轮询，命令之后到达的旧平台快照不能覆盖播放。曲库查询使用独立代次，旧搜索、旧轮询和旧平台响应不能替换新查询页。见 [U17](spikes/U17-control-library-fixes.md)。

### 本地频谱渲染边界

工作区背景只读取既有安全播放快照与本机动效偏好，不新增 RPC、模型事实或持久化频谱数据。`createSpectrumEngine().step(dt, {frequencyBands})` 为未来归一化频段预留本地输入口：非空数组按频率位置采样并限于 0..1，缺省／空数组使用模拟输入，均经过相同包络和峰值链；该口尚未接入真实 FFT。渲染输出统一字符矩阵、上下连续位移与左侧基线／水平条长信息，鲸鱼改写同一矩阵后交给一个透明 Canvas；UI 不接受媒体 URL、凭据或音频样本。见 [U22](spikes/U22-ascii-spectrum-backdrop.md)。

### 历史反馈管理

`feedback-list` 的 filter 为 `all/liked/reduced`，query 最多 200 字符，offset 为非负安全整数，limit 为 1–100、默认 12。只查询 score=±1，按更新时间倒序、曲目键升序；搜索歌名／艺人／平台 ID，百分号和下划线按普通字符处理。`feedbackPage` 含 `version/revision/query/filter/offset/limit/total/matched/counts/items`；total、counts 是全部有效反馈数量，matched 是筛选搜索结果，offset 收敛到有效页。items 只含 `key/track/score/updatedAt` 的安全元数据。

`settings.feedback_revision_v1` 缺省为 0，读旧库不写默认值。当前歌曲反馈、历史撤销、重置与恢复在各自事务内递增该版本，不随恢复点回退。历史撤销携带反馈域 expectedRevision 和 commandId，事务内去重／比对版本后写 score=0；保留中立行，避免恢复重置时复活旧票。冲突报 `feedback_conflict`，不写入、不自动重放。原 `setTrackFeedback` 的播放实例校验不变，历史管理不开放任意改票。

Host 的 `feedback-list/feedback-clear` 越过慢平台队列；撤销只使投影缓存失效，不触发平台刷新、模型调用或播放命令。`feedbackView` 保留 version=1，并新增 `managementVersion=1/revision/playInstanceId`。客户端独立查询／写入状态和查询代次，按反馈 revision 去旧；仅在 playInstanceId 匹配时接受当前曲目反馈提示，撤销应答不应用播放快照。新客户端连接旧 Core 隐藏管理入口。见 [U21](spikes/U21-feedback-management.md)。

## 4. 推荐缓存与歌单核对

网易云 `getDiscoveryTracks` 在有界刷新中接收最多 3 个种子，来源包括 `netease_similar/netease_daily/netease_personal_fm`。缓存容量 200、TTL 6 小时；新召回与未过期旧候选合并去重，内容相同的刷新不改变 revision。种子按偏好排序后轮换，`discovery_cache_v1.seedOffset` 保存游标，重启继续、切号／清理重置。默认 filtered 在需要补池且未评候选耗尽时，平台最短刷新间隔 1 分钟；其他模式保留自动 30 分钟，手动最短 1 分钟，平台失败重试间隔 5 分钟并持久化 `failureUntil`。账号切换、关闭、清理与代次取消拒绝迟到结果。

支持预检的平台需明确返回 `playable` 曲目键，刷新只缓存确认完整可播的新候选。缺失结果保留为未知，下次刷新可重试，退避按平台请求失败处理，只有 `unplayable` 会写入不可播标记。重复召回可复用未过期缓存，保留原过期时间。取消刷新后，当前账号按剩余有效缓存回到就绪或待命。

陌生候选排除已导入、有效听过、喜欢或不可播曲目。`snapshot.discovery` 包含 `state/count/cached/sources`、刷新时刻和 `picked/filtering`；`picked` 统计仍可用且已加入模型排名的条目，不计缓存外/不可用排名。

真实宿主首次加载 N22 默认迁移为 `filtered`：平台推荐先形成候选，再由 LLM 选出一个歌单，本地只从入选歌曲播放。保留原曲库、账号、历史和开关。`llm/platform` 保留旧内部兼容；用户 `next` 和无当前曲目时主动 `resume`，在筛选歌单耗尽后仍可经 `libraryFallback` 回退输入、已知或喜欢歌曲并说明。今天停止约束仍拦截主动起播。自动续播、切换听歌方式与恢复自主继续只使用入选曲。

显式用户回退链（2026-11-28）：入选池、输入曲库依次为空时，用户主动 `resume`（无当前曲目）与 `next` 再尝试 ③ 平台发现缓存中已预检可播的候选（`discoveryFallback`）。第 ③ 段只读 `discovery.fallbackTracks()`：未过期、未标不可播、未导入／未有效听过／未喜欢；平台支持预检时，预检剔除的曲目已在缓存外。它同样经过当前曲排除与最近 50 次硬窗口过滤，命中后 `lastSelection={pool:'discovery',fellBack:true,fallbackReason:'…已从平台相似推荐选取可播歌曲'}`，播放解析遇 `media_unavailable` 沿用该回退语境与既有 8 次有界连跳预算，可播性探测批量包含这些候选。`selectAutonomously` 不接受 `discoveryFallback`，自动续播仍只播入选曲。

③ 首次为空且发现能力可用、探索开启时，Core 先接受用户命令（`status='selecting'`，保持原暂停意图）再做一次有界 `refreshDiscovery({manual:true})`，完成后重走一次同一回退链；命令版本变化（暂停、点播、换曲、模式切换）立即取消等待并保留暂停，迟到候选不再选歌。刷新后仍无候选时，状态必须与扬声器一致：刷新前原曲仍在播放且未被切走则保持 `status='playing'/paused=false`，只把 `no_candidates` 记入 `lastError` 作为提示，不暂停播放器；无当前曲、原本暂停或仍在解析时，先 `_invalidate()` 取消旧解析并下发 `pause`，再落 `paused=true/status='error'`，避免迟到解析在错误态之后起播。刷新沿用手动 1 分钟节流、失败退避与账号代次，不发模型请求；缓存为空时低可播率最多轮换三轮种子（拿到 12 首可播候选即停），每轮仍受单批预检上限约束。

filtered 未配置 `recommendation_route_v1` 且确实无候选时，`no_candidates` 提示引导到「电台设置」选择模型或补充可播放歌曲；客户端不再展示无法触发筛选的「重新找歌」。

旧直接生成歌名的记录继续保留原有搜索匹配与有界核对契约，filtered 模式不调用这条核对路径，也不把旧歌名记录加入默认播放池。

`local-v7` 的真实评分保存在决策中，解释只读事实；旧 `local-v6` 的小池重播记录按当时规则读取，不覆盖当前硬窗口。filtered 模式只播放 LLM 入选曲，`llmRank/llmReason` 参与正常本地评分；未入选歌曲不进入默认自动池。N15 的“只加分、不排空”保留旧兼容模式。

`recent_playback_v1` 为 `{version:1,entries:[{playInstanceId,trackKey,startedAt}]}`，按实际开始顺序从旧到新保留最近 50 个实例；旧库只由有进度历史及已开始当前实例回填。`started` 或首个有效进度确认开始，零有效增量的位置变化不算开始；同实例恢复不再次登记。此设置与历史一起保留，不因偏好重置／换批清空，不增加收听或成长。推荐 next 的队列与曲库回退也不能绕过策略；明确 `requestTrack` 和沿固定游标的显式历史前后导航可重播，真正开始仍正常入窗。

推荐选择只使用：窗口外且满足 30 分钟冷却 → 窗口外但放宽时间冷却；不再允许窗口内最久未播回退。自动续播、推荐队列和推荐 next 的曲库回退均适用，内部旧 `allowRepeatFallback` 参数也不能放宽。当前或刚播完同曲、禁播和不可播不放宽。成功选择的 `lastSelection.detail.repeat` 含 `window=50`、`relaxed`、`reason=null/cooldown-exhausted` 与 `distance=null`；只允许放宽时间冷却。窗口内歌曲导致无可选曲时返回 `track=null`、`reason=recent-window-exhausted`，`detail.algorithm=local-v7`、`detail.repeat={window:50,relaxed:false,reason:'recent-window-exhausted',distance:null}`。自动续播保持无 current 等待；推荐 next 在按上述回退链（含可选的一次发现刷新）仍无候选时以 `no_candidates` 结束，保留当前曲目／暂停状态——刷新等待中的失败经后续状态呈现，不由命令应答提前宣称成功；明确 `requestTrack` 和固定游标的历史前后导航保留重播例外。

窗口不足不增加逐曲模型请求，后台按 N27 的整个池水位与共享 token 预算补批。filtered 新批准批次完成后沿用 `persona-finish` 的自主续播入口，只在听歌开启、未暂停、未受停止约束且无 current 时开始窗口外歌曲；新批次不能撤销暂停。旧 `recent-exhausted` 表示历史小池重播，新的等待状态不复用该原因码。无需修改数据库 schema 或清理现有开始窗口。

`filtered_playback_pool_v1` 为 `{version:1,owner,entries:[{approvedAt,track}]}`，owner 沿用候选账号指纹。成功且仍属当前账号／候选代次的筛选完成时，与账本和当前批次同事务合并最多 100 首，同平台 ID 采用最新批准信息并保留来源、rank/reason、modelCallId 和原 expiry；先去过期，再淘汰最早批准。旧库只从当前有效且可核验批次兼容读取，下一成功批次一起落盘；不由旧候选账本反推批准。账号变化、清缓存及现有重置／撤销重置流程清理池，迟到／取消／失败结果不入池。数据仍在 settings，schema 版本不变。

`snapshot.discovery`／`persona.recommendationPipeline` 的 `playbackPool:{total,available,recentBlocked,replenishing,lowWater,target}` 描述整个有效池：`available` 排除最近 50 次、当前曲、禁播、不可播、到期及探索设置不允许的歌曲。余量 <=12 进入补池，>=24 停止，启动默认补至 24，区间内保持状态；`lowWater=12/target=24`。原 `picked/tracks/summary/filterCallId/remaining` 继续描述当前批次，不能作为整个池的低水位。`discovery-filter-status` 增加可选 `playbackPool/candidateSignature`，`count` 在 filtered 下是未评且窗口外候选数；调度器按不同候选签名连续处理批次，达到目标／无新候选／失败／预算不足即停止，30 秒轮询兜底。详见 [N27](spikes/N27-continuous-recommendation-supply.md)。

`discovery_reviews_v1` 为 `{version:1,owner,context,entries:[{key,reviewedAt,expiresAt}]}`，最多 400 条、最多保留 6 小时；只在成功且未迟到的筛选事务中登记实际送入的候选，包括明确未选中或空批。相同歌曲不因刷新时间或 revision 改变而重评；参考曲目集合、明确反馈 revision、偏好重置、探索设置和模型路线改变时 context 失效。已有效批准的歌曲无需再次筛选。切号／清缓存／重置清理，失败／取消／过期响应及事务回滚不写入；不发送 context 或该记录给模型。

每个 MusicStore 最多复用一个已提交的 context 摘要。SQLite 连接内的临时触发器追踪参考歌曲键的增删和平台变化，`data_version` 识别其他连接的提交。事务内重算的结果不会进入缓存。摘要仍按原排序、字段顺序和 SHA-256 格式生成，未改持久化表或 schema 版本。候选到期、禁播与账号验证状态每轮单独检查。见 [N28 性能对照](spikes/N28-recommendation-performance.md)。

相似图使用独立的 `MusicStore.graphRevision()`。曲库版本包含参考键、库内曲目元数据、来源成员关系和 `data_version`。历史版本跟随播放记录增删及曲目键、结束时间变化。仅历史版本变化时，复用曲库索引与已算出的基础度数，重读最近 400 条播放记录。外部连接提交会让整图失效。事务中新建的图不写入共享缓存，旧图仍保留原先的播放关系。临时计数器随事务回滚，无持久化迁移。

相似度按歌单、共同艺人、相邻播放顺序累加并封顶，度数保留封顶前的累计权重。多个共同艺人各贡献一次原有 Jaccard 权重。邻居按第一条有效关系出现的顺序返回，保证同分时歌单事实的取舍稳定。见 [N29 对照](spikes/N29-track-graph-performance.md)。

U24 为 filtered 状态投影的 `playbackPool` 可选增加 `tracks`：最多 100 首，集合与 `available` 使用相同的近期／当前曲／权限／探索过滤；只含 `normalizeTrack` 的安全元数据和 `discovery:{source,llmReason}`（理由最多 420 字符），不包含媒体地址、凭据、内部 handle 或模型调用标识。旧 `recommendationPipeline.tracks` 仍表示最新批次。新客户端优先使用整个池的 `playbackPool.tracks`，空数组表示确实无可选曲，不回退旧批次；缺字段的旧宿主按“当前批次”明确展示。该列表不是固定播放顺序，不改变选曲或补池策略。

同一客户端控制器保存尚待下次手动挑歌应用的模型选择，主面板的正在听／电台设置页共用；选项变化本身不发模型请求，手动开始时仍由原 `persona-recommendations` 路径校验并保存路线。所有迟到状态入口同时保护 `recommendationPipeline`，不能以旧播放／曲库代次复活旧池。UI 行为与验证见 [U24](spikes/U24-companion-player.md)。

`fishfm/persona-recommendations` 现在先保存已配置模型路线、触发并等待平台推荐，再运行 `discovery-filter`；不调用直接生成歌名的用途。内部 `recommendation-route` 保存路线并进入 filtered 模式；启动/导入/候选变化/歌单低水位按需筛选，首次可沿用已配置模型，不要求先生成总结。推荐 DTO 使用 `persona.recommendationPipeline`（状态、歌曲、理由、剩余数量）与 `recommendationRoute`。见 [N22](spikes/N22-platform-first-recommendations.md)。

### 当前批次只读投影

`persona.discoveryJournal` 为 `current-valid-filtered-batch`：含 `status=ready/empty/unavailable`、空状态 `reason`、`recommendedAt/retained/historyLimited` 和最多 12 个 `items`。item 仅含安全曲目元数据、结构化 `evidence` 及 `recommended/userRequested/agentExperienced/silentExperienced/audibleHeard/latestListenAt`，不返回原始历史、账号 owner 或未核实的模型理由；旧宿主缺字段时隐藏，不新增路由或模型工具。

筛选曲目的 `discovery.modelCallId` 沿 `current.origin` 和历史 JSON 保存，自主经历按本批 call ID 关联。手动点播只记推荐后的同曲操作，不归为自主成长或推荐转化。有效有声须实测 audibleMs 达阈值；有效自主经历且明确零有声才标静音。批次／账号／时效和 200 条索引历史窗口边界见 [U19](spikes/U19-recent-discoveries-prototype.md)。

## 5. 模型预留与账本

用途为 `persona-summary/model-recommendations/discovery-filter`，经 `persona-reserve → persona-start → persona-finish`，用预留时的事实映射和同一 token 账本。逐曲执行和解释不调用模型。

默认共享日预算 100000 tokens，可设 0–100000；已有显式预算（包括 0）不覆盖。单次输出默认 256，可设 64–4096，歌单至少 128。提高输出上限须仍能满足共享日预算的保守预留，不自动扩大预算。并发预留/运行只能一条，相同事实与模型复用缓存。未知 usage 按保守预留记账，失败不抹费用；重启把未结束调用标为 interrupted。模型结束原因为 max-tokens 时记为 model_output_limit，即使已有可解析文本也不应用；只有推理块而无最终文本时记为 model_no_final_text，不将推理内容作为结果，也不在同一次调用中自动提高输出上限或重试。

总结/旧歌单遵循日尝试上限 3，次数不含 discovery-filter，普通用途冷却 1 小时。候选筛选无固定每日次数上限，成功后没有模型冷却；仅后台失败／取消／中断按完成时间（缺失则开始时间）退避 1 分钟，手动重试无需等待。并发与共享 token 预算继续生效，所有尝试仍入账。此项修订 N22／U18 的筛选 12 次及自动 15 分钟规则，精确门控见 [persona.mjs](../src/persona.mjs)。

`persona.recommendationAvailability` 含 `reason/serverNow/retryAt/retryAfterMs/resetAt/remainingAttempts/dailyAttempts/runningPurpose`，表示手动按钮可用性；筛选的 `remainingAttempts/dailyAttempts=null` 表示不设次数上限，`retryAt=null/retryAfterMs=0`，不投影后台退避，仅任务占用和预算可阻塞。时间为服务端毫秒时间戳，日界线按服务端本地日历计算；非零余额能否容纳本批仍由预留检查。门控错误的 RPC `details` 只转发有效计时／次数字段，旧宿主缺字段或返回冷却时用普通提示，不显示分钟倒计时。客户端从接收画像时起计时，切回隐藏过的标签页时扣除已过去的时间，只等待剩余时长。

手动挑歌在平台刷新前读取门控，预留事务按真实 `automatic` 参数区分手动／自动并最终复验；预留／启动使调用投影缓存失效。平台保留 1 分钟刷新节流，过密请求可复用同批缓存、不重复扣费，见 [U18](spikes/U18-manual-picking-without-countdown.md)。

旧画像自动总结仍保留内部契约，filtered 模式不再调度这条独立展示任务。自动候选筛选作为推荐流程按需运行，不要求自动总结开关，受整个池的 due、失败退避、单任务并发和共享预算限制；播放/下一首不调用模型。默认输出 256 时提示最多六首，低上限减少数量；结构解析最多保留十二个有效去重序号，明确空筛选登记已评候选，不循环重试相同输入。

候选 revision、账号归属摘要与完整候选元数据只存本机预留，不发送给模型。模型输出依预留索引映射；finish 检查当前 revision，候选变化时失败但记用量。普通刷新保留同账号有效的旧筛选歌曲；账号切换、清空输入或缓存清理使其失效，不让旧输出覆盖新候选。

#9 在 `discovery-filter` 的候选事实中增加可选 `feedback: "liked" | "reduced"`，只读取 `user_track_feedback` 的明确 +1/-1，0 和缺失不发送该字段。总数不能替代逐曲归属；用户反馈与 Agent 艺人权重仍分别表达，不推断情绪或艺人整体喜恶。已发送的预留不因新反馈自动重试，下一正常批次读取最新值，本地下一首始终读取当前反馈。输入/输出数量、字节和共享 token 预算不变，输出仍为候选序号；禁播在本地硬过滤，reduced 不等于禁播。语义、账号范围与对照见 [用户偏好信号](research/PREFERENCE_SIGNALS.md)。

歌单事实不发平台 ID，筛选事实含候选曲目键用于映射，不发凭据。A09 的逐曲零请求、低频调用门控和 DSH 对照标准统一见 [MVP](MVP.md)，不要求连续计时观察。

## 6. Playback 与有效进度

`PlaybackService` 通过协议 v1 控制独立本机音频宿主：Windows 使用同用户命名管道与 WPF，macOS 使用同用户 AF_UNIX socket 与 AVFoundation：

| 方法/事件 | 字段与要求 |
|---|---|
| `load` | `{resource, mediaId?, playInstanceId, startPositionMs, version, signal, volume?, muted?, autoplay?, usePreload?}`，媒体就绪返回实际 `{positionMs, playing, preloaded}`。可选音量与静音在起播前应用 |
| `play/pause/stop/setMuted` | 携带版本，拒绝旧命令；暂停/停止可取消 pending open |
| `setVolume` | `{volume,muted}`，原子更新原生输出。使用独立输出状态，不携带或递增播放版本，保持加载／跳转／暂停。宿主快照含实际 `volume` |
| `seek` | `{playInstanceId,positionMs,version,signal}`；需 hello 的 `seekInPlace:true`（旧 `seek` 仅表示加载起点能力），返回宿主实际 `{positionMs}`；不重新 Open／Play、不改变暂停或静音 |
| `started` | 当前时间线确实推进后才发，系统 Play 返回不算证据 |
| `progress` | 实例、版本、`positionMs/effectiveDeltaMs/progressSource`；只向前报，连续观测限定有效增量 |
| `positioned` | PlaybackService 确认定位或暂停快照后向 Core 发出的位置更新，可向后；不累计有效时间，不登记播放开始 |
| `ended/error` | 当前实例/版本，结束带最终位置，错误保留分类 |

若同一批管道消息含 `load` 应答与播放事件，按播放实例和版本暂存至多一个起播事件和一个终态。加载成功并确认自动起播后才交付对应的 `started`，随后交付终态。失败、取消或已过期的加载丢弃这些事件。没有宿主起播事件时不根据加载应答合成起播。

正在播放或准备歌曲时，单独切换声音开关、静听、日常和专注模式保留在途下载与原截止时间。准备期间通过音量同步路径更新静音状态，预加载交换将最新音量应用到新播放器。旧静音命令的迟到失败不能覆盖更新的输出操作。`off` 仍关闭两开关并暂停。非自动起播宿主在 load 完成后重新读取当前声音开关，再发送 setMuted。WPF 与 AVFoundation 的显式诊断 `volume` 参数或 `FISHFM_PLAYBACK_VOLUME` 保留覆盖优先级。协议继续使用 v1。

Supervisor 分别保留最近 40 条宿主标记与 40 条诊断，单条和未换行的片段最多保留 4,096 个 UTF-16 代码单元。超长行丢弃后续字符直到换行。实时日志逐行传递，标记用于诊断和提前唤醒，不替代握手。

macOS 播放进程由 Supervisor 直接启动，传入 `playback` 子命令与原有音量、socket、Core PID 和协议版本。冷编译复用并发启动任务，停用时取消编译并禁止迟到的启动。收到 `FISHFM_PLAYBACK_READY` 后可提前重试一次连接，仍须通过协议握手，握手中的 PID 对应实际原生进程。

macOS 的备用 AVPlayer 保持静音，只有同一临时文件已就绪且请求命中时才交换。每 200 ms 采样当前播放器的媒体时间，停滞时独立计时。日常推进只发 started／progress，连接时的 state 快照重置有效时长基准，不能随进度重复发送。

断线主动要新快照，不用 supervisor 缓存判断资源是否还在；匹配实例/版本的 `ended/error` 补发一次，不补计失联时间。每实例/版本共享恢复任务，最多三轮连接/快照尝试；await 后检查实例和版本，旧恢复不能清掉新曲目。超时/写入异常拒绝所有等待者；宿主退出、所有者消失及 `dispose` 都停止音频。

跳转等待期间暂缓普通进度与结束事件，结束后以 seek 应答或失败核对得到的权威快照确认终态：确实结束则补发一次，已在新位置播放则忽略旧结束。更新的 play／setMuted 取代未确认定位时，采用该控制应答中的实际位置重新锚定并核对终态，迟到 seek 不得恢复旧位置或覆盖新版本；同样不补计定位跳过的时间。正常暂停只采纳向前的位置，防止 WPF 恢复后的瞬时零值清掉已确认进度；取代未确认跳转的暂停仍可采纳该跳转到达的低位置。

播放期间的媒体失败上报 `media_failed`；连续 15 秒时间线不推进上报 `media_stalled`，暂停和实际推进重置检测。终态快照附加 `errorCode/errorMessage/retryable`，不改变协议版本。Core 对 `playback_host_lost/media_stalled` 或可重试的 `media_failed` 重新解析原曲一次，尝试从已确认位置继续，保留实例和实际收听累计；与过期地址恢复共用一次预算。暂停/换曲可取消，恢复 load 失败保留已听片段，未开始加载不伪造收听。见 [N21](spikes/N21-playback-interruption-recovery.md)。

额外静音预热默认关闭。未设置、空值或无效的 `FISHFM_PLAYBACK_WARM_HOLDERS` 按 0 处理，1–8 指定固定数量，0 关闭。显式参数优先。见 [warmHoldersFromEnv](../src/playback/backends.mjs) 和[修订理由](DECISIONS.md)。

实例分别累计 `effectiveMs/agentEffectiveMs/audibleMs`，与位置分离。逻辑进度只接受已知时长，真实静听用音频静音。恢复起点、长缺口、seek 与睡眠不补计，未有效播放不能伪造收听。

Provider 解析最多 3 次；不可播替换有有限预算（`media_unavailable`/`resource_unavailable` 单轮最多连跳 8 次，其他候选媒体失败保持最多 2 次；主动 `user-start`/`user-next` 遇到 `media_unavailable` 时沿用当次曲库回退语境并可执行一次最多 20 首的批量可播预检，自然续播仍不回退输入曲库，显式 `requestTrack` 不自动换曲），明确资源不可用排除 24 小时，媒体打开失败排除 5 分钟，超时／卡顿排除 1 分钟。账号/网络失败不写负面偏好，已知过期资源最多重新解析一次。见 [N1](spikes/N1-autonomous-accounting.md)、[N13](spikes/N13-crash-recovery-and-verification-bound.md)。

### 匿名媒体暂存

前台与预下载共用分块暂存。每块异步写入完成后，只有网络客户端确认来自自身请求（`ownsResponse`）、没有额外 data 监听、且占用完整可转移 ArrayBuffer 的 Buffer 才尝试提前释放。池化、切片、外部响应及不支持转移的情况交给正常回收。暂存完成后清除传输任务及其取消控制器。备用打开确认前保留前台接管所需的下载引用，确认后仅依靠已有文件完成交换。输入限额、超时和取消规则不变。

[Core Host](../src/core-host.mjs) 向 [PlaybackService](../src/playback/service.mjs) 注入同一个网络策略下的 [MediaDownloads](../src/playback/media-download.mjs)。`load/preload` 的 HTTP(S) handle 经 Node 匿名下载，完整落盘后再交给 WPF 或实验性 AVFoundation。前台下载前停止旧源；暂存器的 AbortController 随版本／暂停／停止／关闭取消，迟到下载只释放自身文件，不能提交或清理新曲目。预加载按原 handle 与宿主代次识别，消费时转移同一文件、不重新下载；两个后端在交换时释放退役本地源，再释放旧文件。禁止默认／代理认证、Cookie、URL 用户信息、非 HTTP(S) 跳转和 HTTPS 降级；遵循第 3 节的直连或自定义代理设置，最多 5 次跳转、64 MiB，同时检查声明与实际字节、空文件和截断。下载采用双层超时：默认单次握手／无字节停滞超时 `openTimeoutMs`（12000ms），字节持续流入时的活跃下载总上限 `downloadTimeoutMs`（25000ms，显式传入更小 `openTimeoutMs` 时共用同一上限）；下载耗时从总预算扣除后，本地打开余量仍以 `openTimeoutMs` 为上限，不给两段各一份完整预算。下载失败代码 `media_download_failed`，按候选失败退避 5 分钟，不生成收听／成长；准备超时为 `media_open_timeout`，本机解码仍为 `media_failed`。临时文件由 Playback 服务保留至对应播放器释放，取消／失败／正常退出后清理；文件仍被原生播放器占用时延后到控制应答／关闭后重试。不进入存储、UI、模型或日志；异常强杀可能留下系统临时文件。见 [#19 修复依据](spikes/ISSUE-19-wpf-public-media.md)。


## 7. 存储与恢复

仓库 schema v12，高于支持版本时拒绝打开。主要数据域：

| 数据域 | 实体 |
|---|---|
| 配置/控制 | `settings/core_state/constraints/processed_commands` |
| 曲目/来源 | `tracks/seed_imports/user_environment/environment_sources/track_availability` |
| 独立偏好 | `agent_preferences/session_influence/user_track_feedback` |
| 播放/成长 | `listen_history/track_stats/growth_jobs` |
| 账号/模型 | `credential_references/music_account_archive/music_model_calls` |

历史、统计与成长作业入队同事务，`playInstanceId` 幂等；成长可重放，不重复应用。RNG 随 Core 保存，重启保留曲目和位置但强制暂停，不用墙钟补进度。

命令去重及已完成成长作业保留 30 天；未完成成长、历史、反馈、约束和模型账本保留。维护清理最多每小时一次，见 [N17](spikes/N17-p1-retention-a09.md)。数据位置与平台凭据限制见 [使用说明](DELIVERY.md)。

诊断脱敏且有界，观察脚本只读，不启动另一个 Core、不把模拟事件当生产证据；无法采集的请求／上下文指标保持 `unknown`，验收缺口只在开发状态维护。正常关闭时，最后一份磁盘运行报告必须在同一次原子写入中包含 `closed: true` 和最终事件；写失败或被新实例拒绝时，旧实例不得声称干净收尾。实测与回归见 [N24](spikes/N24-dsh-background-acceptance.md)。

## 8. 独立表达配置

`settings.expression_style_v1` 保存 `{version:1,style,revision}`，style 仅为 current/concise/lively；缺省 current/revision=0，不新增表或迁移。`insights.expression` 返回 version/style/revision/available/examples，reply/explanation 同时返回确定性 variants，text 为已保存预设；默认 current 保留原有文案。表达配置与变体不加入任何音乐模型事实或提示。

认证 `fishfm/expression-style` → Core `expression-style`，只接收 style 和 expectedRevision（表达版本，与 Core revision 无关）。事务内冲突拒绝为 expression_conflict，无效值为 invalid_expression，未知持久化版本为 unsupported_expression；同值不增版本，恢复默认保留递增 revision。响应仅返回 expression，不返回或应用播放快照。客户端独立保存、草稿和版本去旧不占用播放 busy；无新工具、模型请求或上下文注入。三类状态所有权、文字优先级、格式取舍及验证见 [U20](spikes/U20-expression-style-prototype.md)。

## 9. 单账号与 QQ 接入

`snapshot.musicAccount` 返回 `{provider,revision}`，未登录时 provider 为 null。认证 `fishfm/playback-source` 保留派生读取，返回 `playbackSource:{version:1,revision,provider}`，生产实例写入返回 `source_follows_account`。旧 `playback_source_v1` 用来确定首次迁移的首选平台。

Core 在同一实例上只接受一个扫码尝试或已连接账号。开始扫码返回临时 `attemptId`，轮询必须携带该值。已连接账号时新扫码返回 `music_account_connected`，另一次扫码进行中返回 `music_login_pending`，过时账号 revision 返回 `music_account_changed`。退出结束当前播放并结算进度，取消旧账号的网络和模型任务，迟到结果按账号 revision 拒绝，真实用量照常入账。

账号数据切换使用一个 SQLite 事务，在活动表与 `music_account_archive` 之间按平台和账号 ID 移动曲库、导入、反馈、历史和账号派生设置。旧库有账号引用的平台数据随该引用归档，缺少归属的数据保存为 legacy。当前账号验证通过时，平台状态以 `legacyRecoveryAvailable` 表示其平台有可恢复资料。`fishfm/recover-legacy-music` 显式携带 `provider` 和 `accountRevision`，Core 在同一事务内将该平台的旧曲库、反馈和历史归入当前账号。已有曲库与反馈冲突时保留当前值，播放与会话统计合并。旧模型与推荐派生缓存重新生成。旧双账号记录按保存的来源优先保留一个有效登录，其他凭据执行退出清理。预算、设备设置、公开曲目元数据和 Agent 长期偏好属于实例。推荐缓存归属使用平台与稳定账号 ID，QQ 正在验证时挂起使用，原账号验证成功后可复用有效池。

QQ 曲目归一化优先 `mid / songmid`，`singer` 填充艺人，`interval` 转成毫秒。QQ 歌词以 MID 匿名读取，由已有歌词服务处理 LRC 原文和解码后的译文。近期播放能力明确不可用，默认种子顺序为 `liked → playlist`，喜欢／歌单详情分批读取到请求数量或实际结束。QQ 推荐来源为 `qq_daily / qq_personal_fm / qq_similar`，与通用 `platform_recommendation` 一同按曲目平台验证。相似推荐接口使用数字歌曲 ID，MID 种子先查歌曲详情，曲目键与取链仍使用 MID。平台明确返回无匹配结果时，该推荐源视为空。

QQ `qqmusic_session` token 和稳定的 `fishfm/qq-runtime` 密钥存入现有加密存储，SQLite 仅存 `fishfm/qq` 凭据引用。macOS 按数据目录区分 Keychain 项，旧未分区凭据需要重新扫码。当前公开无端口入口使用 sealed 模式，按小时检查续期，旋转 token 先保存后采用。刷新自己持有网络取消控制，播放等待者取消时其他等待者可继续使用同一刷新。账号退出／替换及 Core 停用结束对应任务。重启 QQ 资料验证异步执行，等待验证的账号显示 checking，HTTP 200 空资料映射 expired。

取链资源缓存与 in-flight 请求同时核对平台曲目键及账号上下文。退出账号时资源和当前实例一起清理，已发生的播放进度先结算到原账号。QQ 优先请求 320 kbps，没有完整链接或明确音源不可用时再请求一次 128 kbps；Worker 入口设置 `QQ_PLAYBACK_HINTS_ENABLED=0` 以避免无用英文提示触发的额外单曲详情请求。`preview=true`（QQ）与 `freeTrialInfo` 非空（网易云）的试听链接均拒绝进入整曲播放。平台发现候选进入缓存和模型筛选前，以及登录恢复／曲库导入／旧数据恢复后（后台不阻塞、最多 1 批 20 首、退号／切号／关闭立即取消，前台兜底预检复用同一在途任务），可通过可选 `checkPlayability(tracks, {signal})` 按每批最多 20 首（单次最多 60 首、128 kbps）批量校验当前账号完整可播性。该接口只返回已确认可播及不可播的曲目键，`skipped: true` 表示适配器没有预检能力，已执行但没有明确结果时返回 `checked: 0, skipped: false`。QQ Adapter 内部可保留最多 40 首、至多 2 分钟且绑定账号上下文的内存 128 kbps 备选 handle，仅在随后 `resolve` 的 320 kbps 未获得完整链接时一次性消费（消费后即删以保证故障恢复重新向平台取链，退出／销毁／换号立即清空）。确认不可播的曲目写入当前账号的 `track_availability`（24 小时）并移出候选。低产出轮次的轮换与预检结果不完整时的退避规则见第 4 节。登录失效直接返回，限流与网络错误保留已经确认的分类。422 按角色解释，429 保留安全退避信息，网络或上游失败保留账号状态。媒体下载继续使用 Playback 的匿名请求、独立临时文件与取消控制。

QQ 重启验证遇到临时网络失败时保留加密会话，并显示 error／canRestore。现有 `fishfm/login-poll` 可携带 `restore:true` 重试资料验证，对应 Core login 的 restore 步骤。确认凭据失效才转 expired，用户可在账号行重试验证。
