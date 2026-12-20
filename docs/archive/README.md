# 历史交接与独立实测

当前版本、验证缺口和下一步见[开发计划](../PROJECT_PLAN.md)。下列结果保留当时的环境与范围。

## 只在交接表中详细记录的实测

| 记录 | 观察与限制 |
|---|---|
| 进度条 | Chrome 模拟 RPC 覆盖两处进度条、390px、触摸与键盘。修复拖动时按 End 提前提交，复验松手只提交一次。165 项定向测试含真实 WPF 静音 WAV 前后跳转与暂停定位。 |
| 2026-11-11 音量 | 本机两种 PowerShell 宿主使用静音 WAV，核对音量值、预加载交换和暂停位置。模拟页面检查与宿主测试分开。 |
| 2026-11-28 免费 QQ 账号 | 导入、每日推荐、私人 FM 中分别有 2/19、2/20、1/5 首可获完整音源。静态字段 `pay_play=0` 仍可能无法播放。隔离副本使用真实 QQ Worker 和 Windows 静音 WPF，7 项通过。首播 24.36 → 7.95 秒，下一首 5.93 → 4.10 秒，《Ignite》定位 120 秒到达 120.6 秒。仅为该次样本，SQLite 未发现音源 URL。 |

取证细节见[原始记录](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/archive/development-through-2026-12-01.md)。公开包摘要、正式安装验证和日常 Desktop 反馈按[发行版本](../releases/README.md)查阅。

## 0.2.1 开发记录

[当时的验证明细](https://github.com/A7m0spHere/dsh-feiyuFM/blob/2dcc90139e2499eb2c2bbe605088c207730ed4dc/docs/PROJECT_PLAN.md#当前基线)保留播放、推荐和界面三阶段的测量、定向回归及复跑结果。[按日期排列的决策原文](https://github.com/A7m0spHere/dsh-feiyuFM/blob/2dcc90139e2499eb2c2bbe605088c207730ed4dc/docs/DECISIONS.md)保留历次选择及修订时间。离线查阅可用 `git show 2dcc901:docs/PROJECT_PLAN.md` 或 `git show 2dcc901:docs/DECISIONS.md`。

其中 Chrome 158、React 18、模拟 RPC 的预览覆盖浅深主题、320–1050px 按钮边界、键盘排序、焦点、动效和悬浮条。约一秒无请求时，主面板、歌单和隐藏悬浮条各由 6 次渲染降到 0 次，进度条仍更新 5 次，歌词换行 1 次。这个样本只反映模拟页面的渲染。

## 旧记录定位

| 原始文件 | 可追溯内容 |
|---|---|
| [10 月 7 日交接](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/archive/handoff-2026-10-07.md) | 旧协作文件中的部署和账号记录，基线 `0febfae` |
| [10 月 18 日决策原文](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/archive/decisions-through-2026-10-18.md) | 旧报告引用的第 0–46 节、D01–D13、技术调研和初版参数理由 |
| [10 月 18 日任务表](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/archive/development-through-2026-10-18.md) | 早期任务拆分、依赖和目录整理 |
| [截至 12 月 1 日的交接表](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/archive/development-through-2026-12-01.md) | 逐轮测试、发布、Issue 评估与研究进展 |

本表链接固定到提交 `57c9555`。本地可用 `git show 57c9555:docs/archive/<文件名>` 查阅原文。历史判断按各自日期阅读，尤其注意账号归属、补歌冷却和旧版预热策略的修订。
