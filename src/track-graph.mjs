// 个人相似图：从"用户亲手组织过的数据"里推导歌与歌的相近程度。
// 边权来源（全部本地、零外部依赖）：
//   - 歌单共现：同一张用户歌单（environment_sources 的 playlist source_ref）里的歌，
//     是"用户亲自判定风格相近"的免费标注（ItemKNN / MPD 歌单续写方案的思路）；
//   - 艺人重合：结构化艺人 ID 集合的 Jaccard，缺 ID 时退回艺人名；
//   - 播放序列：最近播放里相邻两首（间隔 <30 分钟）反复共现，说明听感衔接。
// 曲库索引与近期播放独立更新，相似度和中心度按需计算。

export const TRACK_GRAPH_PARAMETERS = Object.freeze({
  /** 每共享一张歌单的边权。 */
  playlistWeight: 1,
  /** 艺人集合 Jaccard 的系数。 */
  artistWeight: 0.6,
  /** 每次序列共现的边权（单对上限 3 次）。 */
  sequenceWeight: 0.15,
  sequenceCap: 3,
  /** 相邻播放计入序列共现的最大间隔。 */
  sequenceGapMs: 30 * 60_000,
  /** 参与序列共现的最近播放条数。 */
  sequenceWindow: 400,
  /** 相似度封顶。 */
  maxSimilarity: 1,
});

/** 艺人键：结构化 ID 优先，缺 ID 退回艺人名（与选歌/画像共用同一约定）。 */
export function artistKeys(track) {
  return track.artists?.length ? track.artists.map(a=>`${track.provider}:${a.id}`)
    : track.artist ? [`${track.provider}:name:${track.artist}`] : [];
}

// 曲库只保存歌曲与分组的双向索引。先按旧版顺序遍历歌单、再遍历艺人，
// 这样并列邻居的顺序和模型关系事实保持一致。
function buildLibrary(store, parameters) {
  const playlists = new Map(), artists = new Map(), songs = new Map();
  function song(key) {
    if (!songs.has(key)) songs.set(key, { key, artists: [], groups: [] });
    return songs.get(key);
  }
  function add(index, name, entry) {
    if (!index.has(name)) index.set(name, new Set());
    index.get(name).add(entry);
  }
  for (const row of store.listEnvironmentSources()) {
    const entry = song(row.track_key);
    if (row.source === 'playlist' && row.source_ref) add(playlists, row.source_ref, entry);
  }
  let order = 0;
  for (const [key, track] of store.normalizedTracksForEnvironment(100000)) {
    const entry = song(key);
    entry.order = order++;
    entry.artists = artistKeys(track);
    for (const artist of entry.artists) add(artists, artist, entry);
  }
  for (const index of [playlists, artists]) {
    for (const members of index.values()) {
      if (members.size < 2) continue;
      const group = { members, artist: index === artists };
      for (const entry of members) entry.groups.push(group);
    }
  }

  // 保留旧版每个共同艺人各计一次 Jaccard 的规则。以原曲目顺序确定
  // 两侧，兼容旧元数据中同一个艺人 ID 出现多次的情况。
  function artistWeight(a, b) {
    if (a.order > b.order) [a, b] = [b, a];
    let shared = 0;
    for (const key of a.artists) if (b.artists.includes(key)) shared++;
    return parameters.artistWeight * (shared / (a.artists.length + b.artists.length - shared));
  }
  function similarity(a, b) {
    const left = songs.get(a), right = songs.get(b);
    if (!left || !right || left === right) return 0;
    let total = 0;
    for (const group of left.groups) {
      if (!group.members.has(right)) continue;
      const weight = group.artist ? artistWeight(left, right) : parameters.playlistWeight;
      if (weight > 0) total = Math.min(parameters.maxSimilarity, total + weight);
    }
    return total;
  }

  // 只有种子排序用到中心度。它按未封顶的边权累计，不能用 similarity 求和。
  // 同一组内的固定权重按起始度数复用累加结果，保留浮点加法的原顺序。
  function addUniform(members, weight) {
    if (members.size < 2 || weight <= 0) return;
    const sums = new Map();
    for (const entry of members) {
      const base = entry.degree ?? 0;
      if (Number.isSafeInteger(weight) && Number.isSafeInteger(base)) {
        entry.degree = base + (members.size - 1) * weight;
        continue;
      }
      if (!sums.has(base)) {
        let sum = base;
        for (let i = 1; i < members.size; i++) sum += weight;
        sums.set(base, sum);
      }
      entry.degree = sums.get(base);
    }
  }
  let maximum;
  function maxDegree() {
    if (maximum !== undefined) return maximum;
    for (const members of playlists.values()) addUniform(members, parameters.playlistWeight);
    for (const members of artists.values()) {
      if (members.size < 2) continue;
      const entries = [...members];
      const lineup = entries[0].artists;
      if (entries.every(({ artists }) => artists.length === lineup.length && artists.every((id, i) => id === lineup[i]))) {
        addUniform(members, parameters.artistWeight);
        continue;
      }
      // 合作曲的交集不一定相同。只累加度数，不存储成对的边。
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const a = entries[i], b = entries[j];
          const weight = artistWeight(a, b);
          if (weight <= 0) continue;
          a.degree = (a.degree ?? 0) + weight;
          b.degree = (b.degree ?? 0) + weight;
        }
      }
    }
    maximum = 0;
    for (const entry of songs.values()) maximum = Math.max(maximum, entry.degree ?? 0);
    return maximum;
  }
  return { songs, similarity, maxDegree };
}

// 近期播放是独立的小型邻接表，按每对歌曲首次相邻的顺序插入。
function withHistory(store, library, parameters) {
  const sequence = new Map();
  const history = store.db.prepare('SELECT track_key,ended_at FROM listen_history ORDER BY ended_at DESC LIMIT ?')
    .all(parameters.sequenceWindow).reverse();
  function link(a, b) {
    if (!sequence.has(a)) sequence.set(a, new Map());
    const row = sequence.get(a);
    row.set(b, Math.min(parameters.sequenceCap, (row.get(b) ?? 0) + 1));
  }
  for (let i = 1; i < history.length; i++) {
    const gap = history[i].ended_at - history[i - 1].ended_at;
    const a = history[i - 1].track_key, b = history[i].track_key;
    if (gap < 0 || gap > parameters.sequenceGapMs || !a || !b || a === b) continue;
    link(a, b);
    link(b, a);
  }
  function similarity(a, b) {
    const base = library.similarity(a, b);
    const extra = (sequence.get(a)?.get(b) ?? 0) * parameters.sequenceWeight;
    return extra > 0 ? Math.min(parameters.maxSimilarity, base + extra) : base;
  }
  function neighbors(key) {
    const result = new Map();
    function include(other) {
      if (other === key || result.has(other)) return;
      const weight = similarity(key, other);
      if (weight > 0) result.set(other, weight);
    }
    for (const group of library.songs.get(key)?.groups ?? []) {
      if ((group.artist ? parameters.artistWeight : parameters.playlistWeight) <= 0) continue;
      for (const entry of group.members) include(entry.key);
    }
    for (const other of sequence.get(key)?.keys() ?? []) include(other);
    return result;
  }
  function degree(key) {
    library.maxDegree();
    let total = library.songs.get(key)?.degree ?? 0;
    for (const count of sequence.get(key)?.values() ?? []) {
      const weight = count * parameters.sequenceWeight;
      if (weight > 0) total += weight;
    }
    return total;
  }
  let maximum;
  return {
    similarity, neighbors, degree, size: library.songs.size,
    get maxDegree() {
      if (maximum === undefined) {
        maximum = library.maxDegree();
        for (const key of sequence.keys()) maximum = Math.max(maximum, degree(key));
      }
      return maximum;
    },
  };
}

export function buildTrackGraph(store, { parameters = TRACK_GRAPH_PARAMETERS } = {}) {
  if (!store) return { similarity: () => 0, degree: () => 0, neighbors: () => new Map(), maxDegree: 0, size: 0 };
  return withHistory(store, buildLibrary(store, parameters), parameters);
}

export function createTrackGraphCache({ store, parameters = TRACK_GRAPH_PARAMETERS } = {}) {
  let cached = null;
  return {
    get() {
      if (!store) return buildTrackGraph(null);
      const stamp = store.graphRevision();
      const sameLibrary = cached?.stamp.library === stamp.library;
      if (sameLibrary && cached.stamp.history === stamp.history) return cached.graph;
      const library = sameLibrary ? cached.library : buildLibrary(store, parameters);
      const graph = withHistory(store, library, parameters);
      // A rolled-back counter can be reused by an unrelated later write.
      if (!store.db.isTransaction) cached = { stamp, library, graph };
      return graph;
    },
    invalidate() { cached = null; },
    get built() { return cached !== null; },
  };
}

// 每个连接共享一份，选歌、画像与平台召回均按实际输入版本读取。
const caches = new WeakMap();
export function sharedTrackGraphCache(store) {
  if (!caches.has(store)) caches.set(store, createTrackGraphCache({ store }));
  return caches.get(store);
}
