import React from 'react';
import { h, minutes } from './shared.mjs';
import { canSeekPlayback, lyricStreamPlan, LYRIC_VIEWPORT_INSET_PX } from './presentation.mjs';

const skipLyricClock = () => () => {};

export function lyricLineIndex(lines, positionMs) {
  let low = 0, high = lines.length;
  while (low < high) { const mid = (low + high) >>> 1; if (lines[mid].startMs <= positionMs) low = mid + 1; else high = mid; }
  return low - 1;
}

export function usePageVisible() {
  const [pageVisible, setPageVisible] = React.useState(() => typeof document === 'undefined' ? true : !document.hidden);
  React.useEffect(() => {
    const change = () => setPageVisible(!document.hidden);
    document.addEventListener?.('visibilitychange', change);
    return () => document.removeEventListener?.('visibilitychange', change);
  }, []);
  return pageVisible;
}

export function useTrackLyrics({ controller, track, accountContext = '', connected, active, retry = 0 }) {
  const key = track ? `${track.provider}:${track.providerTrackId}|${accountContext}` : '';
  const [loaded, setLoaded] = React.useState(null);
  const pageVisible = usePageVisible();
  React.useEffect(() => {
    if (!key || !active || !pageVisible || !connected) return undefined;
    let cancelled = false;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 17_000);
    setLoaded(value => value?.key === key && value.data ? value : { key, status: 'loading' });
    controller.readLyrics(track, request.signal).then(data => {
      if (!cancelled && !request.signal.aborted) setLoaded({ key, data });
    }).catch(error => {
      if (cancelled) return;
      setLoaded(value => {
        // Returning to the tab revalidates the song. A temporary outage must
        // not erase readable lyrics for this exact track and account.
        if (error?.code === 'lyrics_service_unavailable' && value?.key === key
          && ['synced', 'unsynced'].includes(value.data?.status)) return value;
        return { key, status: 'error', message: error?.message || '歌词读取失败，请重试。' };
      });
    }).finally(() => clearTimeout(timeout));
    return () => { cancelled = true; clearTimeout(timeout); request.abort(); };
  }, [key, connected, active, pageVisible, retry, controller]);
  const value = loaded?.key === key ? loaded : null;
  return { key, value, data: value?.data ?? null, pageVisible };
}

export function RecordLyric({ data, progress, active, playing, motion = 'full', durationMs, trackKey = '' }) {
  const lines = data?.status === 'synced' ? (data.lines ?? []) : [];
  const pageVisible = usePageVisible();
  const index = React.useSyncExternalStore(
    active && pageVisible && lines.length > 0 ? progress.subscribe : skipLyricClock,
    () => lines.length > 0 ? lyricLineIndex(lines, progress.read()) : -1,
  );
  const viewportRef = React.useRef(null);
  const trackRef = React.useRef(null);
  const textRef = React.useRef(null);
  const streamedKeyRef = React.useRef('');
  const line = index >= 0 ? lines[index] : null;
  const text = line?.text || '';
  const lineKey = line ? `${trackKey}:${index}:${line.id ?? line.startMs}` : '';
  if (playing && lineKey) streamedKeyRef.current = lineKey;
  const animate = Boolean(lineKey) && streamedKeyRef.current === lineKey;
  const nextStartMs = index >= 0 ? (lines[index + 1]?.startMs ?? durationMs ?? null) : null;
  const lineWindowMs = line && nextStartMs && nextStartMs > line.startMs ? nextStartMs - line.startMs : 4500;

  React.useLayoutEffect(() => {
    if (!line || !text) return undefined;
    const viewport = viewportRef.current;
    const trackEl = trackRef.current;
    const textEl = textRef.current;
    if (!viewport || !trackEl || !textEl) return undefined;
    const measure = () => {
      const innerWidth = Math.max(0, (viewport.clientWidth || 0) - LYRIC_VIEWPORT_INSET_PX * 2);
      const textWidth = textEl.scrollWidth || textEl.getBoundingClientRect?.().width || 0;
      const now = progress.read();
      const remainingMs = nextStartMs && nextStartMs > now ? nextStartMs - now : lineWindowMs;
      const plan = lyricStreamPlan({ textWidth, viewportWidth: innerWidth, lineWindowMs, remainingMs });
      const overflow = plan.overflow > 0;
      viewport.dataset.overflow = String(overflow);
      trackEl.dataset.overflow = String(overflow);
      trackEl.style.setProperty('--fm-lyric-shift', `${-plan.overflow}px`);
      trackEl.style.setProperty('--fm-lyric-push-delay', `${plan.pushDelayMs}ms`);
      trackEl.style.setProperty('--fm-lyric-push-ms', `${plan.pushMs}ms`);
      textEl.style.setProperty('--fm-lyric-stream-ms', `${plan.streamMs}ms`);
      trackEl.dataset.stream = 'run';
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [lineKey, text, lineWindowMs, nextStartMs, motion]);

  if (!line) return null;
  return h('div', { className: 'fm-record-lyric', 'data-playing': Boolean(playing), 'data-animate': animate, 'aria-live': 'off' },
    h('div', { className: 'fm-record-lyric-viewport', ref: viewportRef, title: text || '间奏' },
      text
        ? h('span', { key: lineKey, className: 'fm-record-lyric-track', ref: trackRef },
            h('span', { className: 'fm-record-lyric-text', ref: textRef }, text))
        : h('span', { key: lineKey, className: 'fm-record-lyric-interlude' }, '···')));
}

// Keep the lyric data, display options and scroll position in Lyrics. The
// button tree is disposable, and a poll between lines needs no new elements.
function LyricButtons({ lines, index, canSeek, durationMs, playInstanceId, translation, romanization, controller, follow }) {
  return lines.map((line, i) => h('button', {
    type: 'button', key: line.id, className: 'fm-lyric-line', 'data-lyric-index': i,
    'data-active': i === index, 'aria-current': i === index ? 'true' : undefined,
    disabled: !canSeek || line.startMs >= durationMs || !line.text,
    'aria-label': line.text ? `跳转到 ${minutes(line.startMs)} ${line.text}` : '间奏',
    onClick: () => { follow(true); void controller.command('seek', { positionMs: line.startMs, playInstanceId }); },
  }, h('span', { className: line.text ? 'fm-lyric-original' : 'fm-lyric-interlude' }, line.text || '···'),
  translation && line.translation && h('span', { className: 'fm-lyric-secondary' }, line.translation),
  romanization && line.romanization && h('span', { className: 'fm-lyric-secondary' }, line.romanization)));
}
const TimedLyricLines = React.memo?.(LyricButtons) ?? LyricButtons;

export function Lyrics({ controller, snapshot, connected, visible, progress, motion, transportPending, accountContext = '' }) {
  const track = snapshot?.current?.track;
  const [retry, setRetry] = React.useState(0);
  const [translation, setTranslation] = React.useState(false);
  const [romanization, setRomanization] = React.useState(false);
  const [following, setFollowing] = React.useState(true);
  const viewport = React.useRef(null);
  const { key, value, data, pageVisible } = useTrackLyrics({ controller, track, accountContext, connected, active: visible, retry });
  const wasShown = React.useRef(Boolean(visible && pageVisible));
  const reentered = React.useRef(false);
  const manualPosition = React.useRef(0);
  const browse = () => {
    manualPosition.current = viewport.current?.scrollTop ?? 0;
    setFollowing(false);
  };
  React.useEffect(() => { setFollowing(true); }, [key, snapshot?.current?.playInstanceId]);
  const lines = data?.lines ?? [];
  const index = React.useSyncExternalStore(visible && pageVisible ? progress.subscribe : skipLyricClock,
    () => visible && pageVisible ? lyricLineIndex(lines, progress.read()) : -1);
  React.useLayoutEffect(() => {
    const shown = Boolean(visible && pageVisible);
    if (!shown) { wasShown.current = false; reentered.current = true; return; }
    const justShown = !wasShown.current || reentered.current;
    wasShown.current = true;
    if (!following) {
      if (justShown && viewport.current) viewport.current.scrollTop = manualPosition.current;
      reentered.current = false;
      return;
    }
    if (index < 0) return;
    const root = viewport.current;
    const row = root?.querySelector(`[data-lyric-index="${index}"]`);
    if (!row) return;
    reentered.current = false;
    const reduced = motion === 'off' || motion === 'reduced' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    root.scrollTo?.({ top: Math.max(0, row.offsetTop - root.clientHeight * .34), behavior: reduced || justShown ? 'instant' : 'smooth' });
  }, [index, following, visible, pageVisible, translation, romanization, data, motion]);
  const canSeek = canSeekPlayback(snapshot, connected, transportPending);
  const option = (label, enabled, active, change) => h('button', { type: 'button', className: 'fm-lyric-option',
    disabled: !enabled, 'aria-pressed': active, onClick: () => change(!active) }, label);
  let content;
  if (!key) content = h('p', { className: 'fm-lyrics-empty' }, '播放歌曲后，歌词会显示在这里');
  else if (!connected && !data) content = h('p', { className: 'fm-lyrics-empty' }, '连接恢复后读取歌词');
  else if (!value || value.status === 'loading') content = h('p', { className: 'fm-lyrics-empty' }, '正在读取歌词…');
  else if (value.status === 'error') content = h('div', { className: 'fm-lyrics-empty' }, h('p', null, value.message),
    h('button', { type: 'button', className: 'fm-button', disabled: !connected, onClick: () => setRetry(count => count + 1) }, '重试'));
  else if (data?.status === 'synced') content = visible && h(TimedLyricLines, {
    lines, index, canSeek, durationMs: track.durationMs, playInstanceId: snapshot.current.playInstanceId,
    translation, romanization, controller, follow: setFollowing,
  });
  else if (data?.status === 'unsynced') content = h('div', { className: 'fm-lyrics-plain' },
    h('p', { className: 'fm-lyric-hint' }, '此歌词暂无时间信息'), h('p', null, data.text));
  else content = h('p', { className: 'fm-lyrics-empty' }, ({ instrumental: '纯音乐，请欣赏', unsupported: '此平台暂不支持歌词' })[data?.status] || '暂时没有这首歌的歌词');
  return h('section', { className: 'fm-lyrics', 'aria-label': '当前歌曲歌词' },
    h('div', { className: 'fm-lyrics-heading' }, h('span', null, '歌词'), h('div', { className: 'fm-lyric-options' },
      option('翻译', lines.some(line => line.translation), translation, setTranslation),
      option('音译', lines.some(line => line.romanization), romanization, setRomanization))),
    h('div', { className: 'fm-lyrics-scroll', ref: viewport, tabIndex: 0, 'aria-label': '歌词内容',
      onScroll: event => { if (visible && !following) manualPosition.current = event.currentTarget.scrollTop; },
      onWheel: browse, onTouchStart: browse,
      onPointerDown: event => { if (event.target === viewport.current) browse(); },
      onKeyDown: event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) browse(); } }, content),
    h('div', { className: 'fm-lyrics-footer' }, !following && lines.length > 0
      ? h('button', { type: 'button', className: 'fm-lyric-return', onClick: () => setFollowing(true) }, '回到当前句')
      : h('span', { className: 'fm-lyric-hint' }, data?.status === 'synced' && canSeek ? '点击歌词，跳到这一句' : '')));
}
