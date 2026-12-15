# 交付与使用说明

更新：2026-12-12，版本 **0.2.0**（npm `latest` 与 [GitHub Release v0.2.0](https://github.com/A7m0spHere/dsh-feiyuFM/releases/tag/v0.2.0) 已公开），范围为 Windows／网易云音乐与 QQ 音乐（单账号二选一隔离）。包含 QQ 音乐接入与 SQLite v12 账号归档、受限／VIP 曲目批量可播预检与自动跳过、无模型平台发现回退、常驻音量横条、顺滑可拖动进度条、模块化拖拽电台设置、应用层代理与双层下载超时。macOS 适配随包提供，真机验收未完成。发布状态与范围见 [0.2.0 记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/releases/0.2.0.md)，完整产品验收及长期体验缺口仍在 [开发状态](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/PROJECT_PLAN.md) 保留。

升级须从系统托盘完整退出并重开 DSH；保留 `$DSH_HOME/fishfm/` 下原有音乐数据库、偏好与凭据。macOS 保持实验性。

## 支持范围

| 项目 | 当前范围 |
| --- | --- |
| 系统 | Windows，真实播放依赖 WPF `MediaPlayer` 与命名管道；macOS 实验性适配使用 AVFoundation、Unix socket 和 Keychain，源码版已通过 Apple Silicon 静音媒体与隔离宿主验收，真实平台登录与听音待验 |
| Node.js | `>=24.14.0 <25`；使用内置 `node:sqlite` |
| DSH | 0.2.0 已在官方 DSH `0.2.2-rc.1` 隔离 Web profile 验证升级、迁移、RPC 与生命周期，并在 Windows 日常 DSH Desktop 验证网易云播放、切换 QQ 账号、导入与整曲播放；其他版本需验证 |
| 网易云 | 扫码、账号校验、导入、点播、歌词跳转、进度条、音量条与自主续播已有真实验证；会员、版权与 30 秒试听限制由平台决定 |
| QQ 音乐 | `0.2.0` 正式版提供 QQ 扫码、导入、歌词、推荐与批量可播预检，单账号隔离自动跟随当前账号，并在日常 DSH Desktop 与隔离 DSH 完成实测（不绕过平台 VIP／版权限制）；依赖第三方接口包 `@yakult-green-tea/qq-music-api@3.3.7`，受上游非商业声明约束，仅限个人学习与非商业使用（详见 [版权声明](../THIRD_PARTY_NOTICES.md)） |
| UI | DSH 主内容区页面（从侧栏「肥鱼电台」进入）与 `shell.overlay` 悬浮条；当前源码含顶部四个标签页与背景频谱，设置只在主面板的「电台设置」标签页；不提供独立桌面窗口或托盘 |
| 模型 | 可选，复用 DSH 已配置的模型；歌单生成、总结和候选筛选共用预算与账本 |

## 安装

FeiyuFM 以 npm 包分发，通过 DSH 安装到当前 profile。在侧栏「插件 → 添加插件」的「包名或地址」中输入 `dsh-feiyufm@0.2.0`，安装完成后点击「立即启用」；跟随正式版更新用 `dsh-feiyufm@latest`。下载失败可切换「安装源 → npm 官方源」，或从 [GitHub Release v0.2.0](https://github.com/A7m0spHere/dsh-feiyuFM/releases/tag/v0.2.0) 下载 `dsh-feiyufm-0.2.0.tgz` 离线安装。DSH 会安装 bundle、读取 patch 并登记插件，无需手改 profile；单独 `npm install` 不会完成这一步。机制见 [DSH 官方安装说明](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish)。

已安装 DSH CLI 的用户可通过 `dsh plugin --profile web add dsh-feiyufm@0.2.0 --registry https://registry.npmjs.org/` 安装到 Web profile；`web` 要对应实际启动的 profile，安装后重启该实例。桌面版使用上述应用内入口。

也可通过 GitHub 源码安装：在「包名或地址」输入 `https://github.com/A7m0spHere/dsh-feiyuFM`，从 `main` 安装；需要固定验收代码时可使用 `github:A7m0spHere/dsh-feiyuFM#<完整提交号>`。记录 profile 锁文件实际解析的提交号。GitHub 源码安装会解析普通运行依赖；npm `0.2.0` 包含完整运行依赖树与双平台、可播预检、进度条／音量条及代理等全部功能。安装后从托盘完整退出并重开，按 [人工验收卡](spikes/P0-07-desktop-checklist.md) 验证，保留现有数据与凭据。

Windows 的隔离宿主验证使用 DSH `0.2.1-rc.5`；桌面宿主自带兼容 Node 24 时无需单独安装 Node。macOS 实验性适配要求 Xcode Command Line Tools 提供 `/usr/bin/swiftc`，首次启动原生后端时会编译 Helper 到 DSH 私有数据目录。这次源码适配未发布到 npm，详见[移植记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/spikes/MACOS_PORT.md)。

在 macOS 桌面 profile 中从源码接入：

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-feiyuFM
```

将 `desktop` 和仓库绝对路径替换为本机实际 profile 与工作目录。安装后需从托盘完整退出并重启 DSH，后端改动才会载入。

已有 workspace 安装请经插件管理器更换来源，不在同一 profile 同时启用两份 FeiyuFM。仓库开发步骤在 [贡献指南](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/CONTRIBUTING.md)。npm 发行包包含运行依赖树、源码与各自许可，安装不需重新解析这些依赖。

从旧测试包 `dsh-feiyufm-core` 升级时，先在插件管理器移除旧来源，再添加 `dsh-feiyufm@0.2.0`（或 `dsh-feiyufm@latest`）。内部 RPC 标识和 `$DSH_HOME/fishfm/` 数据目录保持兼容，已有曲库、偏好与凭据引用继续使用；不要同时启用两个包来源。

## 首次听歌

1. 打开侧栏「肥鱼电台」，进入「电台设置」的「输入与连接」。选择网易云或 QQ 音乐，扫码并在手机确认后导入参考歌曲。导入后可以直接点播，不需要配置模型。
2. 要让大肥鱼自主挑歌，在「模型与推荐」里选择 DSH 已配置的模型。当前账号的平台提供候选，模型按批筛选，自动续播只取入选歌曲。「正在听」下方展示可选歌曲，也可以手动补充歌单。
3. 播放控制常驻底部。切换页面或隐藏悬浮条会继续播放，停用插件会停止播放和后台服务。静听保留自主听歌并关闭声音，暂停会冻结进度。「今天停止」禁止当天自主听歌，可通过「恢复自主听歌」解除。

角色图下方有一枚无文字的小开关，默认位于左侧。素材随包提供。

自动续播、普通下一首和推荐队列会避开最近 50 次实际开始的歌曲。整个待播池可播余量降至 12 首时开始补充，达到 24 首时停止。逐曲播放不请求模型。总结、歌单与筛选共享每日 token 预算，初始值为 100000。筛选没有固定每日次数或成功冷却，仍受预算、平台节流和后台失败退避影响。

## 更新

DSH 的插件页暂不支持自动更新。先在插件管理器卸载旧版 FeiyuFM，再添加新版固定版本（如 `dsh-feiyufm@0.2.0`）或 `dsh-feiyufm@latest`，安装完成后点击「立即启用」。随后正常退出 DSH（含托盘）再启动；卸载或重启期间音乐会中断。

数据库与凭据位于 DSH 数据目录，不在 npm 包目录。不要手动删除数据库来完成升级；使用同一 profile 保留原数据，升级后核对歌曲、偏好与暂停状态。

## 数据与凭据

| 内容 | 位置与处理 |
| --- | --- |
| SQLite | `$DSH_HOME/fishfm/music.sqlite`，本机通常为 `~/.dsh/fishfm/music.sqlite`；调试入口可用 `--db` 指定 |
| 账号会话 | Windows：数据目录内 `credentials/*.dpapi`，使用 DPAPI CurrentUser 加密；macOS 源码版：用户 Keychain generic-password 项，单账号开发分支按数据目录区分，旧未分区凭据需重新扫码；SQLite 只存引用 |
| 本地记录 | 输入音乐、偏好、反馈、收听历史、成长、约束与模型 token 账本 |
| 模型事实包 | 有界的歌名、艺人、反馈、关系等；歌单生成不发平台 ID，候选筛选含曲目键；不发 Cookie 或凭据 |

凭据绑定当前 Windows 用户或 macOS 登录 Keychain，不随 Git 同步，也不能依靠复制密文跨设备登录。登出始终停用内存会话；只有持久化凭据删除成功后才提示已删除。删除失败时显示清理未完成，保留停用的引用并提供“重试清理凭据”，重启不会复用残留凭据。偏好重置与输入曲库清空是两个可恢复入口，不用于登出；删除数据库是完整清除本地数据，请先确认是否需要备份。

仓库不保存 Cookie、运行数据库或音频。测试 WAV 由脚本现场生成。

## 常见问题

- **已保存会话却不能导入：** 会话可能过期，查看错误阶段并重新登录；加密文件存在不代表账号有效。
- **有歌名却不能播放：** 网易云和 QQ 音乐都可能返回当前账号无法完整播放的歌曲。查看具体错误，确认会员权限、版权限制或播放地址是否过期。
- **没有声音：** 先查看声音开关、静听模式和暂停状态，再检查系统音量及输出设备。日常 / 专注模式会恢复声音。
- **网易云连接一直“读取中”或提示运行依赖缺失：** 0.1.0 的 GitHub 源码安装可能缺少网易云运行依赖。通过 DSH 插件管理器将同一 profile 的来源更换为 npm `dsh-feiyufm@0.2.0`（或 `dsh-feiyufm@latest`），确保只启用一份，再从托盘完整退出并重开 DSH；保留 `$DSH_HOME/fishfm` 下的数据与凭据，不要清库。0.1.1 及以后版本会显示读取失败及重试入口；已发布的 0.1.0 不包含该提示修复。
- **没有候选：** 先检查输入曲库和挑歌模型。如果可播歌曲都在最近 50 次播放记录内，自动续播会等待补充。此时可以手动补充歌单或点播曲库歌曲。
- **不能补充歌单：** 当前任务、预算或平台节流可能限制请求；余量不足时后台也会自动补充，等待期间仍可点播、暂停或换曲。
- **源码改动没有生效：** UI 修改后运行 `npm run build:client` 或 `npm run build`，再刷新界面。官方桌面版会缓存后端模块；后端或资源路由更新需从托盘完整退出 DSH 再启动，只关窗口、刷新页面或停用再启用插件不足以清除缓存。已发布 npm 安装不会自动取得尚未发布的源码改动。
- **悬浮条显示错误：** 可从抽屉内重试或重新核对；只有 Core 不可达才标为断连。

## 播放排障与验证范围

默认关闭额外媒体预热持有者，避免与实际歌曲打开竞争。可用 `FISHFM_PLAYBACK_WARM_HOLDERS=0..8` 指定固定数量，0 关闭；播放地址预取和下一首媒体预加载仍按各自规则运行，实际延迟受平台和系统环境影响。

Windows 播放公网音频时，播放服务先下载完整临时文件，再交给 WPF。0.2.0 允许握手或无字节进展等待 12 秒，活跃下载总时限 25 秒，文件上限 64 MiB。下载中可以暂停或切歌。旧版遇到 WPF pack URI 错误时，先确认已升级到 0.1.2 或更高版本并重启 DSH，详见 [修复报告](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/spikes/ISSUE-19-wpf-public-media.md)。

需要只读提取旧错误时，使用 Node 24.14+ 运行 `node scripts/read-last-error.mjs <实际 music.sqlite 路径>`，仅回复其脱敏 JSON；缺失的故障进程运行时继续保留 unknown，无需上传数据库、完整日志或媒体 URL。

各版本的验证环境、安装结果和已知限制见[发行记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/releases/README.md)。当前源码和仍待验证的场景见[开发状态](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/PROJECT_PLAN.md)。

## 许可

软件、平台音乐、角色图像与依赖的版权范围、署名、使用条件及 LGPL 库替换说明统一见 [版权声明](../THIRD_PARTY_NOTICES.md)。其中 QQ 音乐适配依赖第三方接口包 `@yakult-green-tea/qq-music-api@3.3.7`，其上游 README 声明仅限学习与非商业用途；肥鱼电台作为非商业开源社区插件分发并完整保留上游许可声明，请勿用于商业用途。
