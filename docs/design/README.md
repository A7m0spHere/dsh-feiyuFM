# 设计提案与实施差异

首列链接固定在整理前的 Git 版本。当前行为查[产品规格](../MVP.md)，取舍与修订依据查[决策摘要](../DECISIONS.md)。

| 原提案 | 采纳与修订 | 实施依据 |
|---|---|---|
| [自主听歌与成长](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/AUTONOMOUS_MUSIC_ROADMAP.md) | 把平台来源、播放进度和成长分开验证。旧的连续计时门槛已取消。 | [N1 记账](../spikes/N1-autonomous-accounting.md)、[N24 宿主对照](../spikes/N24-dsh-background-acceptance.md) |
| [人格和用量](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/FEAT_TRANSPARENT_PERSONA.md) | 用本地事实解释选曲，模型用量移入设置，逐曲不请求模型。 | [N9](../spikes/N9-transparent-persona.md)、[N22](../spikes/N22-platform-first-recommendations.md) |
| [平台候选筛选](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/FEAT_LLM_DISCOVERY_FILTER.md) | 早期只提高入选曲排名，后来改为自动播放只取入选曲。补批以整个待播池为准。 | [N15](../spikes/N15-llm-discovery-filter.md)、[N22](../spikes/N22-platform-first-recommendations.md)、[N27](../spikes/N27-continuous-recommendation-supply.md) |
| [画像与相似图](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/FEAT_P0_PROFILE_CACHE_TRACK_GRAPH.md) | 按变化使缓存失效。歌单共现、艺人和播放关系可作为推荐依据。 | [N16](../spikes/N16-p0-cache-track-graph.md)、[N18](../spikes/N18-p2-progress-and-relations.md) |
| [控制台歌词](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/FEAT_CONSOLE_LYRICS.md) | 默认只显示原文，可开翻译和音译。首版即支持点击跳转，取代默认双语、暂缓定位的初稿。 | [U26](../spikes/U26-console-lyrics.md) |
| [QQ 音乐](https://github.com/A7m0spHere/dsh-feiyuFM/blob/57c95559639c75cc533cd35531fe11c9091249c1/docs/design/FEAT_QQ_PROVIDER.md) | 保留无监听 Worker。双登录方案于 11 月 18 日改为单账号，自动来源随账号切换。 | [N8](../spikes/N8-qq-provider-implementation.md)、[账号契约](../CORE_CONTRACT.md#9-单账号与-qq-接入) |
