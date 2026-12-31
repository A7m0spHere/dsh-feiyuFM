import { promisify } from 'node:util';
import { serialize, deserialize } from 'node:v8';
import { deflateRaw, inflateRaw } from 'node:zlib';
import { Lrc } from 'lrc-kit';
import { MusicError, trackId, trackKey } from './contracts.mjs';

const MAX_TEXT = 256_000;
const MAX_LINES = 5000;

function parseTimed(text) {
  if (typeof text !== 'string') return [];
  if (text.length > MAX_TEXT) throw new MusicError('lyrics_too_large', '歌词内容过长，暂时无法显示。');
  const parsed = Lrc.parse(text);
  const offset = Number(parsed.info.offset ?? 0);
  const shift = Number.isFinite(offset) && Math.abs(offset) <= 300_000 ? offset : 0;
  if (parsed.lyrics.length > MAX_LINES) throw new MusicError('lyrics_too_large', '歌词行数过多，暂时无法显示。');
  const groups = new Map();
  for (const row of parsed.lyrics) {
    const startMs = Math.round(row.timestamp * 1000 - shift);
    if (!Number.isSafeInteger(startMs) || startMs < -300_000 || startMs > 86_400_000) continue;
    const at = Math.max(0, startMs);
    const value = row.content.trim().slice(0, 2000);
    const existing = groups.get(at);
    if (existing === undefined) groups.set(at, value);
    else if (value && !existing.split('\n').includes(value)) groups.set(at, existing ? `${existing}\n${value}` : value);
  }
  return [...groups].map(([startMs, text]) => ({ startMs, text })).sort((a, b) => a.startMs - b.startMs);
}

function aligned(rows, at) {
  let low = 0, high = rows.length;
  while (low < high) { const mid = (low + high) >>> 1; if (rows[mid].startMs < at) low = mid + 1; else high = mid; }
  const nearest = [rows[low - 1], rows[low]].filter(Boolean).sort((a, b) => Math.abs(a.startMs - at) - Math.abs(b.startMs - at))[0];
  return nearest && Math.abs(nearest.startMs - at) <= 250 ? nearest.text : '';
}

/** Platform text stays outside playback snapshots, storage and model input. */
export function normalizeNetEaseLyrics(body, track) {
  const base = { track: trackKey(track), source: 'netease', format: 'lrc', lines: [], text: '' };
  const raw = typeof body?.lrc?.lyric === 'string' ? body.lrc.lyric : '';
  const lines = parseTimed(raw);
  if (body?.nolyric === true || body?.pureMusic === true
    || (lines.length === 1 && /^纯音乐[，,]?请欣赏[。.]?$/.test(lines[0].text.replace(/\s/g, '')))) {
    return { ...base, status: 'instrumental' };
  }
  if (!lines.some(line => line.text)) {
    const text = raw.replace(/^\[(?:ar|ti|al|by|offset|re|ve|length):[^\]]*\]\s*$/gmi, '').trim();
    return { ...base, status: text ? 'unsynced' : 'unavailable', format: text ? 'plain' : 'lrc', text };
  }
  const translated = parseTimed(body?.tlyric?.lyric);
  const romanized = parseTimed(body?.romalrc?.lyric);
  return { ...base, status: 'synced', lines: lines.map((line, index) => ({
    id: `${line.startMs}:${index}`, ...line,
    endMs: lines[index + 1]?.startMs ?? (track.durationMs > line.startMs ? track.durationMs : null),
    translation: aligned(translated, line.startMs), romanization: aligned(romanized, line.startMs),
  })) };
}

export function normalizeQQMusicLyrics(body, track) {
  const data = body?.response ?? body?.data ?? body;
  let translation = data?.trans;
  // The QQ SDK decodes the original LRC but forwards the translation as base64.
  if (body?.response && typeof translation === 'string' && translation) {
    if (translation.length > Math.ceil(MAX_TEXT * 4 * 4 / 3)) {
      throw new MusicError('lyrics_too_large', '歌词内容过长，暂时无法显示。');
    }
    translation = Buffer.from(translation, 'base64').toString('utf8');
  }
  const normalized = normalizeNetEaseLyrics({ lrc: { lyric: data?.lyric }, tlyric: { lyric: translation } }, track);
  return { ...normalized, source: 'qq' };
}

const compress = promisify(deflateRaw);
const expand = promisify(inflateRaw);

// Only locally serialized values enter this in-memory cache. Do not let
// a small compressed result pin the compressor's entire output slab.
async function packLyrics(value) {
  if ((value.lines?.length ?? 0) < 128 && (value.text?.length ?? 0) < 4096) return { value };
  try {
    const bytes = await compress(serialize(value), { level: 1 });
    const packed = Buffer.allocUnsafeSlow(bytes.length);
    bytes.copy(packed);
    return { packed };
  } catch { return { value }; } // Caching is advisory.
}

/** Bounded, account-generation-scoped cache. Failures never become missing lyrics. */
export function createLyricsService({ providerFor, now = () => Date.now(), maxEntries = 100, timeoutMs = 12_000 }) {
  const cache = new Map(), pending = new Map();
  const controllers = new Set();
  let closed = false, generation = 0;
  const clear = () => {
    generation++;
    cache.clear();
    pending.clear();
    controllers.forEach(controller => controller.abort());
  };
  return {
    async get(track) {
      if (closed) throw new MusicError('cancelled', '歌词服务已关闭。');
      const id = trackId(track);
      const adapter = providerFor(track.provider);
      if (typeof adapter?.lyrics !== 'function' || adapter.supportsLyrics?.() === false) return { track: trackKey(track), status: 'unsupported', lines: [], text: '' };
      const context = adapter.lyricsContext?.() ?? '';
      const requestGeneration = generation;
      const validate = () => {
        if (closed || requestGeneration !== generation || (adapter.lyricsContext?.() ?? '') !== context) {
          throw new MusicError('cancelled', '账号状态已变化，请重新读取歌词。');
        }
      };
      const at = now();
      for (const [k, item] of cache) {
        if (item.expiresAt <= at || (item.provider === track.provider && item.context !== context)) cache.delete(k);
      }
      const key = `${id}|${context}`;
      if (pending.has(key)) {
        const shared = await pending.get(key);
        validate();
        return structuredClone(shared);
      }
      const entry = cache.get(key);
      if (entry) {
        cache.delete(key);
        cache.set(key, entry);
        if (!entry.packed) return structuredClone(entry.value);
        // Share the expansion, never a mutable result. A cache hit does not
        // take one of the four provider slots or extend the original TTL.
        entry.expanding ??= expand(entry.packed).finally(() => { entry.expanding = null; });
        const raw = await entry.expanding;
        validate();
        return deserialize(raw);
      }
      if (pending.size >= 4) throw new MusicError('lyrics_busy', '正在读取歌词，请稍后重试。');
      const controller = new AbortController();
      controllers.add(controller);
      let timer;
      const task = Promise.race([
        Promise.resolve().then(() => adapter.lyrics(track, { signal: controller.signal })),
        new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new MusicError('cancelled', '歌词请求已取消。')), { once: true })),
        new Promise((_, reject) => { timer = setTimeout(() => { reject(new MusicError('lyrics_timeout', '歌词读取超时，请重试。')); controller.abort(); }, timeoutMs); }),
      ]).then(async value => {
        clearTimeout(timer);
        validate();
        const stored = await packLyrics(value);
        validate();
        cache.set(key, { ...stored, provider: track.provider, context, expiresAt: now() + (['unavailable', 'instrumental'].includes(value.status) ? 600_000 : 86_400_000) });
        while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
        return value;
      }).finally(() => {
        clearTimeout(timer);
        if (pending.get(key) === task) pending.delete(key);
        controllers.delete(controller);
      });
      pending.set(key, task);
      const result = await task;
      validate();
      return structuredClone(result);
    },
    clear,
    close() { closed = true; clear(); },
  };
}
