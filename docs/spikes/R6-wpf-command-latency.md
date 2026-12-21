# R6 Windows 暂停与预加载切歌延迟

2026-12-21，Windows、Node 24.22.1。对照宿主取自 `96e47fc`，两组均使用同一份 PlaybackService 和本地静音 WAV。两个 PowerShell 环境的暂停应答中位数均降至 4 ms 以内，已预加载的切歌从发出命令到确认时间线推进缩短约 106 ms。

## 本机结果

单位为毫秒。每格依次为 P50 / P95，分别取 20 次测量中升序第 10、19 个样本。

| 宿主 | 指标 | 固定休眠 | 管道唤醒 |
|---|---|---:|---:|
| pwsh | 暂停应答 | 109.3 / 206.6 | 3.1 / 4.2 |
| pwsh | 预加载切换应答 | 117.4 / 195.9 | 11.8 / 17.7 |
| pwsh | 切换至 started | 323.9 / 407.5 | 218.4 / 233.0 |
| Windows PowerShell | 暂停应答 | 97.3 / 173.6 | 3.5 / 5.4 |
| Windows PowerShell | 预加载切换应答 | 119.9 / 198.4 | 12.3 / 16.6 |
| Windows PowerShell | 切换至 started | 327.5 / 402.8 | 219.8 / 233.6 |

固定休眠时，已到达的命令会等到下一轮。现在管道连接或整行命令就绪即可唤醒宿主，空闲等待仍有 200 ms 上限。WPF 仍需观察到时间线前进才发出 `started`，所以切换应答和进度确认之间仍相隔约一次采样。

## 复测方法与边界

在有可用音频设备、安装了两种 PowerShell 的 Windows 上运行[静音探针](../../scripts/probes/wpf-command-latency.mjs)。可将 `96e47fc` 的 `src/playback/host/wpf-media-host.ps1` 原文件路径作为末尾参数，按宿主先测基线再测当前源码。省略参数则只测当前源码。

```powershell
node scripts/probes/wpf-command-latency.mjs
node --test --test-timeout=30000 test/playback-wpf.test.mjs test/playback-warm.test.mjs test/playback.test.mjs test/playback-handoff.test.mjs test/playback-preload.test.mjs
$env:FISHFM_PLAYBACK_VOLUME = '0'
npm run smoke:playback
```

探针关闭额外预热，使用同一份 15 秒零振幅文件。每组先预热一次切换，再以不同间隔发出命令，覆盖原先 200 ms 等待窗口的不同位置。每次确认备用播放器命中、对应实例发出 `started`、暂停应答指向该实例并处于暂停状态。临时音频在宿主关闭后释放。

计时从调用 PlaybackService 到方法返回或事件到达，两个切换指标共用起点。未测 DSH 界面、真实平台取链与下载、点击到实际出声、CPU 或 macOS。断线续播等功能验证范围见[开发状态](../PROJECT_PLAN.md)。
