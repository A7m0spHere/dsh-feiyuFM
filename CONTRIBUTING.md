# 参与肥鱼电台

欢迎使用简体中文反馈问题、讨论功能或提交改进。产品行为以 [MVP](docs/MVP.md) 为准，实际验收进度见 [PROJECT_PLAN](docs/PROJECT_PLAN.md)；开发前请阅读根目录 [AGENTS.md](AGENTS.md)。

目录、生成物和本机资料的边界见 [仓库结构](docs/REPOSITORY.md)，维护命令见 [脚本索引](scripts/README.md)。

## 反馈问题

请在 [Issues](https://github.com/A7m0spHere/dsh-feiyuFM/issues) 提供操作系统及架构、Node.js 和 DSH 版本、插件提交号，以及复现步骤、预期结果和实际结果。播放问题请说明当时的自主听歌、声音、暂停状态和是否已登录。

截图与日志请先移除 Cookie、二维码、登录链接、凭据、账号信息和私人数据。问题模板不要求上传运行数据库。功能提议请描述使用场景与期望行为。

## 本地开发

使用 Node.js `>=24.14.0 <25`。Windows 原生播放需要 PowerShell 和 WPF，macOS 实验性适配需要 Xcode Command Line Tools 编译 Swift Helper。先用 `node -v` 确认版本，首次准备依赖时运行 `npm ci --ignore-scripts --no-audit --no-fund`。

| 改动范围 | 检查方式 |
|---|---|
| 仅文档 | `npm run audit:acceptance` 和 `git diff --check`。引用检查只确认文件、链接和测试名存在 |
| 运行代码 | `npm run check`、`npm test`、`npm run build`。构建包含 debug smoke |
| 客户端 | 编辑 `src/ui/client/`，先运行 `npm run build:client` 再做代码检查，提交生成的 `src/ui/dsh-client.js`。交互可用下方隔离预览核对 |
| 插件启停或恢复 | 增加 `npm run verify:lifecycle`。真实宿主通过[隔离 DSH 脚本](scripts/README.md)分别验证安装、启用、认证 RPC 和退出清理 |
| 打包范围或依赖 | 增加 `npm run verify:package`，按下方发行流程核对实包 |

本机 `npm test` 默认在 Windows 跑 WPF、在 macOS 跑 AVFoundation 静音媒体回归，需要可用的音频环境。[托管 CI](.github/workflows/core.yml) 仅在 Windows 运行，设置 `FISHFM_TEST_REAL_AUDIO=0` 跳过真实媒体用例，保留协议、控制与模拟后端测试。记录结果时注明平台和跳过项。

常规检查无需音乐账号。`npm run smoke:playback` 默认会播放合成测试音，静音运行可设置 `FISHFM_PLAYBACK_VOLUME=0`。`npm run login` 会发起真实扫码登录。

### 打包与发行

发行包使用 `npm run pack:release -- --pack-destination <目录>` 生成：仅临时发行树声明 `bundleDependencies`，GitHub 源码安装按普通 dependencies 解析。发布前运行 `npm test` 与 `npm run verify:package`，再发布已验证的 tgz；源码目录的直接 publish 会拒绝执行。打包本身不发布。

### 隔离 UI 预览

复用已有的 React 18 UMD，不需要连接真实 DSH 或音乐账号：

```sh
npm run preview:ui -- --react-root "C:/path/to/existing/node_modules" --port 4179
```

`--react-root` 目录下需有 `react/umd/react.development.js` 和 `react-dom/umd/react-dom.development.js`。打开输出的本地地址即可查看主题、布局和模拟交互。预览中的统计和模型结果是固定示例，不能当作生产证据。

## 提交改动

维护者遵循 [AGENTS.md](AGENTS.md) 的 `main` 串行接续与中文提交规则；外部贡献者从 fork 的功能分支提交 PR。

请说明解决的问题、最终行为和验证范围。修改产品行为时同步相关验收条目；改变既有决策时更新 [DECISIONS](docs/DECISIONS.md)。跑与改动相称的检查，真实宿主未验的部分如实记录，不把离线通过写成现场通过。

新增第三方代码或素材前，请记录来源、版本、文件范围与许可。原创贡献按本仓库 [MIT License](LICENSE) 提供；第三方内容遵循 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md)。凭据、音频和运行数据库不得入库。
