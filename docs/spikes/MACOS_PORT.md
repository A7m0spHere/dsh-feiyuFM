# macOS 适配与验收

## 2026-12-15 — Apple Silicon 原生播放

环境为 macOS 27.2 arm64、Swift 6.4.2、Node 24.16.0、DeepSeek Harness 0.3.0-rc.2（Electron Node 24.22.3）。基于 `ad55cb2` 构建本地包，保留仓库版本号 0.2.0，SHA-256 为 `8e48b382a9e84d9c8de3c30b2484472ddb08b5b0d0c9f79c99f898a730b4e1c0`。公开发行内容不变。

### 故障与复测

- 单独调用原生 load，传入 muted=true 时旧宿主快照仍为 false。旧 Core 在播放前另发静音命令。新宿主在起播前应用输出状态，支持自动起播、静音备用播放器与匹配文件交换。暂停或取消会释放备用资源。
- 旧宿主每个进度回调都额外发送重连快照，约 9.5 秒播放只计入 4594 ms，有效时间未达到 8000 ms。修复后，源码与实包对应片段分别计入 9314 ms 和 9990 ms，均仅产生一次符合条件的静听成长。保持原有阈值，定位与断线仍不补计。
- 缺失文件在 macOS 上立即返回错误。旧验收脚本随后发送 resume，会启动另一首并清掉错误。现在直接检查点播结果，确认缺失文件不产生正向成长。
- 全量回归两次暴露宿主退出与 socket 关闭的竞态。子进程先退出时，监督器主动清理连接会吞掉唯一的断线通知。现在先解绑旧进程，若连接尚未报告断开则补发一次。新增强制该顺序的回归，修复前失败，修复后三项进程恢复测试连续八轮通过。另在播放期间终止真实 Swift Helper，确认替换进程沿用原收听实例和进度。

### 覆盖范围

| 环境 | 证据 |
|---|---|
| [原生回归](../../test/playback-macos.test.mjs)与[跳转](../../test/playback-seek.test.mjs) | 回环 HTTP 暂存、静音起播、有效进度、暂停调音量、前后与零点跳转、预加载取消与交换、清理媒体、所有者退出与 socket 回收 |
| [原生冒烟](../../scripts/playback-smoke.mjs) | 合成 WAV、零输出音量、暂停续播、客户端断开后重连同一进程、自然曲终、坏文件以及关闭 |
| [钥匙串](../../scripts/verify-macos-credentials.mjs) | 随机合成项跨 Helper 进程读写、不同目录隔离、更新、删除与缺失确认。未读取旧版未分区凭据 |
| [隔离 DSH](../../scripts/verify-dsh-integration.mjs) | 源码与实包分别离线安装，验证认证 RPC、两个 Session、后台播放、停用时 Core／启动器／Swift 退出、重新启用与保留暂停。实包另验两组合成入选曲、防重复与耗尽等待。未调用模型 |
| 日常 Desktop | 使用同一实包，已核对安装文件、Core 实际启动、侧栏、正在听与设置页、迁移后数据库完整性和原有曲库／历史数量。正常退出后 Core 与适配器均落盘关闭状态，最终安装目录 106 个运行文件与源码逐字节一致，重启后保留暂停。旧版未分区登录需在「输入与连接」退出并重新扫码原账号 |

### 复现

在仓库根使用 Node 24 和已安装的 Xcode Command Line Tools。下列命令仅使用隔离目录，运行目录应保密，不提交含本机路径、令牌或测试库的原始报告。

```sh
mkdir -p .tmp
out="$(mktemp -d "$PWD/.tmp/mac-check.XXXXXX")"
export DSH_HOME="$out/home"
app="/Applications/DeepSeek Harness.app/Contents"
npm ci --ignore-scripts --no-audit --no-fund
npm test
FISHFM_PLAYBACK_VOLUME=0 npm run smoke:playback
node scripts/verify-macos-credentials.mjs
npm run pack:release -- --pack-destination "$out"
node scripts/verify-dsh-integration.mjs \
  --runtime-node "$app/MacOS/DeepSeek Harness" \
  --runtime-root "$app/Resources/app.asar/dsh" \
  --package "$out/dsh-feiyufm-0.2.0.tgz" --repeat-policy --out "$out/isolated"
```

隔离验收使用合成曲目和静音音频。真实平台授权、平台整曲播放、人工听感和其他架构的兼容性需要分别验证。最新状态见[开发计划](../PROJECT_PLAN.md)。

## 2026-10-09 — 初次源码移植（历史记录）

日期：2026-10-09。此记录描述当前 `main` 的 macOS 源码适配和本机集成边界；已发布 `0.1.0-beta.2` 仍只支持 Windows，不据此宣称 npm beta 支持 macOS。

### 本机环境

| 项目 | 检查结果 |
|---|---|
| 系统/架构 | macOS Darwin 27，arm64 |
| DSH | 官方桌面 `0.2.0-rc.2`，profile `desktop` |
| DSH Node | `24.18.1` Electron-as-node；当前桌面 profile 使用 bundled Node 24 |
| Swift | `/usr/bin/swiftc` 6.3.3 |

### 实现

- 保留 Windows WPF/命名管道和 DPAPI 路径；macOS 播放通过 Swift `AVPlayer` Helper 实现，使用协议 v1 和短路径 `/tmp/ffm-<pipe-name>.sock` 的 AF_UNIX socket。
- Helper 由插件附带的 Swift 源码按需编译，缓存至 `$DSH_HOME/fishfm/hosts`，目录及可执行文件权限为当前用户。Core PID 退出后 Helper 停止播放并清理 socket。
- macOS 网易云会话写入用户 Keychain generic-password 项，`WhenUnlockedThisDeviceOnly`；数据库只保留凭据引用。凭据内容经 stdin/stdout JSON 与 Helper 传递，不放在进程参数中。
- npm 平台声明、shrinkwrap 与包清单包含 `darwin` 和 Swift 源码。没有发布新 npm 版本。

### 当时验证

- `swiftc -swift-version 5 -parse-as-library -typecheck src/playback/host/fishfm-macos-host.swift`：通过。
- 完整编译命令 `/usr/bin/swiftc -swift-version 5 -parse-as-library -O src/playback/host/fishfm-macos-host.swift -o /tmp/fishfm-macos-host-check`：通过，退出码 0。
- 用 DSH Electron-as-node `24.18.1` 执行 `npm ci --ignore-scripts --no-audit --no-fund`：287 个依赖安装完成。
- DSH CLI 已把工作副本添加为 `desktop` profile 的本地 `link:` 依赖和 bundle；应用完整退出/重开后，主界面侧栏显示「肥鱼电台」，悬浮条显示「肥鱼电台 · 待命」。profile `node_modules/dsh-feiyufm-core` 指向此仓库。
- DSH Node 24 语法检查覆盖 131 个模块并通过。包清单验证通过：4877 个文件，压缩体积 35.13 MB，包含平台声明、Swift Helper 与运行依赖。
- 当前 Helper 已预编译到 `$DSH_HOME/fishfm/hosts/` 的源哈希缓存，目录和可执行文件权限均为 `700`。
- 真实网易云登录/Keychain 写读删、平台音频播放/暂停/曲终、Core/Helper 退出生命周期仍须在本机 DSH 中逐项验收。构建通过不代表这些运行行为已通过。

### 当时的安装方式与支持边界

通过 DSH CLI 将当前源码目录添加到本机 profile：

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-feiyuFM
```

桌面宿主缓存后端模块；安装后要从托盘完整退出再启动 DSH 才能载入修改。原生后端首次启动要求 Xcode Command Line Tools 提供 `/usr/bin/swiftc`。没有 macOS npm 发布版，也未改变 Windows 的音频与凭据实现。当前移植的完整验收以此记录后续补充，长期运行和跨 macOS 版本兼容性仍未知。
