<h1 align="center">
  <img src="./assets/readme/hero.png" width="100%" alt="肥鱼电台 FeiyuFM · 戴着耳机的鲸鱼娘在打碟。给正在工作的 DeepSeek 一副耳机。">
</h1>

<p align="center">
  <strong>DeepSeek Harness（DSH）社区音乐插件</strong><br>
  连上网易云音乐或 QQ 音乐，自己点歌，或让大肥鱼帮你挑。切回对话，音乐继续。
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> · <a href="#电台怎样选歌">选歌原理</a> · <a href="https://github.com/A7m0spHere/dsh-feiyuFM/releases/latest">下载正式版</a> · <a href="https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/DELIVERY.md">使用手册</a>
</p>

<img src="./assets/readme/panel-v020.jpg" width="100%" alt="Windows 实机中的肥鱼电台。左边显示当前歌曲和选歌理由，右边是同步歌词，下方可点播候选歌曲、拖动进度和调整音量。">

<p align="center">
  <sub>Windows 实机 · v0.2.0　｜　<a href="./assets/readme/panel-dark.png">深色示例</a> · <a href="./assets/readme/panel-narrow.png">窄屏示例</a></sub>
</p>

## 快速开始

在 Windows 版 DSH 中打开 **插件 → 添加插件**，把包名粘贴到「包名或地址」，安装后点 **立即启用**。

```text
dsh-feiyufm@latest
```

1. **连接账号**　从侧栏打开「肥鱼电台 → 电台设置 → 输入与连接」，在「音乐平台」选择网易云或 QQ 音乐，扫码登录。
2. **导入歌曲**　选择「我喜欢」或「指定歌单」，点击「导入我的音乐」。网易云还支持导入近期播放。
3. **播放第一首**　展开「输入曲库」，点一首歌就能听。**点播无需配置模型。**

**想让大肥鱼接着挑歌？** 在「电台设置 → 模型与推荐」选好 DSH 模型，回「正在听」点「找一批歌」或「补充歌单」。

<details>
<summary><strong>离线安装、命令行与源码版</strong></summary>

从 [GitHub Releases](https://github.com/A7m0spHere/dsh-feiyuFM/releases/latest) 下载正式版的 `.tgz` 附件，在「包名或地址」填入本地文件路径。正式包已包含运行依赖。需要固定版本时，先核对 [npm 已发布版本](https://www.npmjs.com/package/dsh-feiyufm?activeTab=versions)，再把 `latest` 换成目标版本号。

使用 DSH CLI 时，把 `web` 换成实际使用的 profile 名称，安装后重启对应实例。

```sh
dsh plugin --profile web add dsh-feiyufm@latest --registry https://registry.npmjs.org/
```

已有离线包时使用以下命令，替换为实际路径。以下示例使用 0.2.3 本地包。

```sh
dsh plugin --profile web add /path/to/dsh-feiyufm-0.2.3.tgz --offline
```

要体验 `main` 上的改动，在「包名或地址」填写仓库地址。源码安装需要联网解析依赖。

```text
https://github.com/A7m0spHere/dsh-feiyuFM
```

</details>

<details>
<summary><strong>从旧版升级，保留曲库和偏好</strong></summary>

请沿用同一 DSH profile，**保留 `$DSH_HOME/fishfm/` 目录**。在插件管理器中更换旧来源，包括早期测试包 `dsh-feiyufm-core`，避免同时启用两份电台。

升级后，从系统托盘完整退出并重新打开 DSH。若旧版资料尚未关联账号，先确认登录的是目标账号，再到「电台设置 → 输入与连接」点击「恢复旧版资料到当前账号」。会话过期时需要重新扫码。

[查看升级与排障说明](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/DELIVERY.md)

</details>

## 0.2.3 有哪些变化

- **按单曲找歌**　在「正在听」或「输入曲库」里点「找相似」，让当前音乐平台围绕这首歌找候选。
- **边聊边看歌词**　展开唱片悬浮窗即可看到当前句。主面板上的「大肥鱼说」也更简洁，想了解选歌依据时再展开。
- **降低内存占用**　平台接口和图片按需加载，下载、预加载和长歌词缓存减少内存滞留。macOS 播放时少一个常驻进程。

以上功能适用于 0.2.3。公开下载以正式发行渠道为准，源码与公开包的区别见 [0.2.3 发行记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/releases/0.2.3.md)。

## 电台怎样选歌

<img src="./assets/readme/selection.svg" width="100%" alt="你的歌单提供参考，当前音乐平台寻找可完整播放的候选，DSH 模型按批挑歌，电台在本机安排播放顺序。">

大肥鱼会参考你导入的歌，让当前平台找相似歌曲。电台先检查哪些歌能用你的账号完整播放，再让模型从中挑一批。默认情况下，**自动续播只播入选歌曲**。下一首由本机决定，无需逐首询问模型。

- **想听点新的**　自动续播和普通「下一首」避开最近 50 次播放过的歌曲。想重听时，直接点歌或按「上一首」。
- **想调整口味**　点「喜欢」或「少推荐」影响后续选歌。反馈可在「偏好与反馈」里撤销，不会改动音乐平台的收藏。
- **没有入选歌曲**　主动点击「开始听歌」或「下一首」时，电台还能从输入曲库和平台已预检的候选里找歌。能否播放取决于账号权限，只有试听片段的歌会跳过。

<details>
<summary><strong>模型用量、推荐实验与工作原理</strong></summary>

可播的入选歌曲剩余 12 首时，电台尝试在后台补歌，补到 24 首停止。候选筛选、歌单生成和总结共用每日预算，初始为 100,000 tokens，可在「模型与推荐」里调整。模型会收到限量的歌曲、艺人和反馈信息，筛选时还会收到曲目键。登录凭据、音源地址和歌词全文不会发给模型。

在一次单人盲测中，开启模型筛选与排序加分后，平均喜好评分从 3.01 升到 3.21（满分 5 分）。30 个配对样本的平均差为 0.20 分，未达到预设的 0.30 分门槛。详见[盲测报告](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/research/ABLATION_V2_20261111.md)。

界面与播放服务分开运行。Core 管理播放状态和队列，Provider 连接音乐平台，Playback 负责本机音频。关闭面板后仍能听歌，停用插件会停止播放。

[架构图](./assets/readme/architecture.svg) · [模块与数据流](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/ARCHITECTURE.md) · [接口与存储](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/CORE_CONTRACT.md)

</details>

## 边工作，边听歌

- **切回对话**　悬停在唱片上暂停或切歌，点击唱片可调进度、音量和听歌方式。拖到哪里就停在哪里。「电台设置 → 悬浮窗」可隐藏唱片或重置位置，隐藏后音乐照常播放。
- **重听一句**　点带时间的歌词就能跳转。暂停时拖动进度条，松手后仍保持暂停。
- **暂时静音**　「静听」只关声音，进度继续走。想停在原处就点「暂停」。
- **今天停止**　暂停并关闭当天的自主听歌。想提前恢复，点「恢复自主听歌」。
- **切换账号**　先退出，再扫码。每次连接一个账号，曲库、历史和反馈按账号分开。

<details>
<summary><strong>没声音、连不上或频繁跳歌？</strong></summary>

- **没声音**　检查底栏音量、暂停状态和系统输出设备。若处于「静听」或「关闭」，切回「日常」再试。
- **下载超时**　打开「电台设置 → 网络连接」，检查直连或代理配置。
- **曲库里有歌却播不了**　确认当前账号能否在平台上完整播放这首歌。平台可能只提供试听，或要求重新登录。

[更多常见问题](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/DELIVERY.md#常见问题) · [反馈问题](https://github.com/A7m0spHere/dsh-feiyuFM/issues)

</details>

## 版本与数据

- **Windows**　播放依赖 WPF。从旧版升级后，请从系统托盘完整退出并重开 DSH。
- **macOS**　安装包包含[实验性适配](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/spikes/MACOS_PORT.md)，需要 Xcode Command Line Tools。真实平台登录与听音仍待验证。
- **运行环境**　需要 Node.js `>=24.14.0 <25`，DSH 已内置兼容版本时无需另装。
- **本地数据**　曲库、偏好、播放历史和模型用量保存在 `$DSH_HOME/fishfm/music.sqlite`。登录会话由 Windows DPAPI 或 macOS 钥匙串保护，数据库只存凭据引用。

## 贡献与许可

[参与开发](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/CONTRIBUTING.md) · [文档索引](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/README.md) · [开发进度](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/docs/PROJECT_PLAN.md) · [更新记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/CHANGELOG.md)

鲸鱼娘由 **上善无形** 原创，**@ZipZipPipe** 二次设计。FeiyuFM 使用 AI 改编角色状态图，头图采用其中的 DJ 形象，相关衍生图遵循 CC BY-NC-SA 4.0。

原创代码、文档和首页原创 SVG 采用 [MIT + No Capture License（MITNC-1.1）](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/LICENSE)（源代码可用许可，非 OSI 开源许可）。该许可不向第 2 条基于行为界定的排除对象授权，并保留文本与数据挖掘权利；再分发时请保留版权声明、完整许可文本与 SPDX 标识。

QQ 音乐适配所用的 `@yakult-green-tea/qq-music-api@3.3.7` 仅供个人学习与非商业使用。平台音乐、歌词与第三方素材各有授权范围，详见[版权与第三方声明](https://github.com/A7m0spHere/dsh-feiyuFM/blob/main/THIRD_PARTY_NOTICES.md)。
