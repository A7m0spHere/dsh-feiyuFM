# N28 后台推荐与曲库查询性能

2026-12-16，Windows，Node 24.22.1。基线为 `fde20d6`，对照 [N27 持续补歌](N27-continuous-recommendation-supply.md) 和验收项 A05、A09。所有数据来自内存 SQLite、合成曲库和本地模拟 Provider。

## 测量结果

| 参考曲目 | 候选 | 可选 | 后台检查 P50，毫秒 | 完整快照 P50，毫秒 | 推荐状态读取账号次数 |
|---:|---:|---:|---:|---:|---:|
| 267 | 50 | 28 | 0.919 → 0.261 | 2.777 → 1.064 | 69 → 1 |
| 1,000 | 100 | 10 | 7.261 → 0.391 | 4.267 → 1.113 | 119 → 1 |
| 10,000 | 100 | 10 | 53.542 → 0.486 | 14.648 → 1.962 | 119 → 1 |
| 10,000 | 100 | 24 | 9.671 → 0.246 | 13.393 → 1.836 | 119 → 1 |
| 1,000 | 200 | 10 | 9.295 → 0.764 | 6.285 → 1.937 | 219 → 1 |

万首低余量组的后台检查 P95 从 58.525 降至 0.935 毫秒。摘要命中时 P50 从 27.186 降至 0.077 毫秒。首次构建及输入变化后的重算仍需读取参考歌曲。表中账号次数统计 `discoveryStatus()` 读取 `music_account_v1` 的次数，完整 `snapshot()` 还要读取一次公开账号信息。

CPU 单独用 267 首、50 个候选、28 首可选的固定状态测量。短批次受 Windows 计时粒度影响，改用三组各 5,000 次连续心跳。Node 进程累计 CPU 时间的中位数从 1,079 降至 250 毫秒。未测日常 DSH 的 CPU 占比、平台网络、模型耗时或真实听感。

## 复现与行为核对

在两个版本中使用同一份[性能探针](../../scripts/probes/recommendation-performance.mjs)，基线在运行前加载 `fde20d6` 的对应生产模块。每个操作先统计一次账号读取次数，再预热 6 次，测 50 次，排序后取第 25 和第 48 个样本。CPU 批次另测，排除建库和选歌。对照数据见[原始指标](assets/N28-recommendation-performance.json)，每个指标的两个数组依次为基线和优化后，包含账号读取次数、P50 与 P95。

```sh
node scripts/probes/recommendation-performance.mjs --cpu
node scripts/probes/recommendation-performance.mjs --steady
node --test test/recommendation-performance.test.mjs test/review-context.test.mjs test/recommendation-pipeline.test.mjs
```

五组的完整发现状态、待筛选候选顺序、固定随机种子的八次选歌 ID 和已评上下文组成的指纹逐组一致。额外回归覆盖临时禁播到期、换号与 QQ 验证、旧库缺少来源、筛选记录损坏、外部数据库提交、回滚和失败退避边界。最近 50 次限制和逐曲模型调用由原有连续跳歌回归独立核对。合成结果仅说明这些场景的行为保持一致，推荐质量仍需独立评价。
