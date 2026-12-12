import React from 'react';
import { h } from './shared.mjs';
import { interpolatedPosition } from './presentation.mjs';
export function Svg({ type }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (type === 'headphones') return h('svg', common, h('path', { d: 'M4 13v-1a8 8 0 0 1 16 0v1' }), h('path', { d: 'M4 13h3v7H5a1 1 0 0 1-1-1v-6Zm16 0h-3v7h2a1 1 0 0 0 1-1v-6Z' }));
  if (type === 'more') return h('svg', common, h('circle', { cx: 5, cy: 12, r: 1, fill: 'currentColor' }), h('circle', { cx: 12, cy: 12, r: 1, fill: 'currentColor' }), h('circle', { cx: 19, cy: 12, r: 1, fill: 'currentColor' }));
  if (type === 'play') return h('svg', common, h('path', { d: 'm8 5 11 7-11 7V5Z', fill: 'currentColor', stroke: 'none' }));
  if (type === 'pause') return h('svg', common, h('path', { d: 'M8 5v14M16 5v14', strokeWidth: 2.7 }));
  if (type === 'next') return h('svg', common, h('path', { d: 'M6 5v14l10-7L6 5Z', fill: 'currentColor', stroke: 'none' }), h('path', { d: 'M19 5v14' }));
  if (type === 'prev') return h('svg', common, h('path', { d: 'M18 5v14L8 12l10-7Z', fill: 'currentColor', stroke: 'none' }), h('path', { d: 'M5 5v14' }));
  if (type === 'close') return h('svg', common, h('path', { d: 'm6 6 12 12M18 6 6 18' }));
  if (type === 'settings') return h('svg', common, h('path', { d: 'M4 6h6m4 0h6M4 12h2m4 0h10M4 18h10m4 0h2' }),
    h('circle', { cx: 12, cy: 6, r: 2 }), h('circle', { cx: 8, cy: 12, r: 2 }), h('circle', { cx: 16, cy: 18, r: 2 }));
  if (type === 'sound' || type === 'muted') return h('svg', common, h('path', { d: 'M11 5 5 9H2v6h3l6 4V5Z' }),
    h('path', { d: type === 'muted' ? 'm16 9 5 6m0-6-5 6' : 'M15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14' }));
  if (type === 'grip') return h('svg', common, h('circle', { cx: 8, cy: 6, r: 1, fill: 'currentColor' }), h('circle', { cx: 16, cy: 6, r: 1, fill: 'currentColor' }), h('circle', { cx: 8, cy: 12, r: 1, fill: 'currentColor' }), h('circle', { cx: 16, cy: 12, r: 1, fill: 'currentColor' }), h('circle', { cx: 8, cy: 18, r: 1, fill: 'currentColor' }), h('circle', { cx: 16, cy: 18, r: 1, fill: 'currentColor' }));
  return h('svg', common, h('path', { d: 'M5 12h14M12 5l7 7-7 7' }));
}

export function StatusMark({ active }) {
  return active ? h('span', { className: 'fm-wave', 'aria-hidden': true }, h('i'), h('i'), h('i'))
    : h('i', { className: 'fm-dot', 'data-off': true, 'aria-hidden': true });
}

export function VolumeControl({ controller, state }) {
  const settings = state.snapshot?.settings ?? {};
  const savedVolume = Number.isFinite(settings.volume) && settings.volume > 0 && settings.volume <= 1 ? settings.volume : 0.35;
  const level = state.volumePending ?? (settings.humanPlayback ? savedVolume : 0);
  const percentage = Math.round(level * 100);
  const previousVolume = React.useRef(savedVolume);
  const volumeId = React.useId();
  React.useEffect(() => {
    if (state.volumePending == null) previousVolume.current = savedVolume;
  }, [savedVolume, state.volumePending]);
  const update = value => {
    if (value > 0) previousVolume.current = value;
    void controller.command('setVolume', value);
  };
  const disabled = !state.connected || !state.snapshot;
  const error = state.volumeError || state.snapshot?.volumeError?.message;
  return h('div', { className: 'fm-volume', role: 'group', 'aria-label': '音量控制' },
    h('button', { type: 'button', className: 'fm-button fm-volume-mute', disabled,
      'aria-label': level === 0 ? '恢复音量' : '静音', 'aria-pressed': level === 0,
      onClick: () => update(level === 0 ? previousVolume.current : 0) }, h(Svg, { type: level === 0 ? 'muted' : 'sound' })),
    h('input', { id: volumeId, type: 'range', className: 'fm-volume-slider', min: 0, max: 100, step: 1,
      value: percentage, disabled, 'aria-label': '音量', 'aria-valuetext': level === 0 ? '已静音' : `${percentage}%`,
      style: { '--fm-volume-level': `${percentage}%` }, onChange: event => update(Number(event.target.value) / 100) }),
    h('output', { htmlFor: volumeId, className: 'fm-volume-value', 'aria-live': 'off' }, `${percentage}%`),
    error && h('span', { className: 'fm-volume-error', role: 'status' }, error));
}

export function PlaybackArtwork({ art, active, motion, effects, available, alt = '' }) {
  const base = '/fishfm/assets/';
  const dancing = effects && available && active;
  const still = dancing ? 'whale-pot-still.png' : `${art}.png`;
  return h('picture', null,
    h('source', { media: '(prefers-reduced-motion: reduce)', srcSet: base + still }),
    h('img', { src: base + (dancing && (motion || 'full') === 'full' ? 'whale-pot-dance.gif' : still), alt }));
}

// 面板内共用播放时钟。进度条订阅毫秒值，歌词只订阅行号，
// 避免每 200ms 重新构造整个面板、设置卡片和歌单。
export function useProgressClock(current, active) {
  const id = current?.playInstanceId;
  const positionMs = current?.positionMs ?? 0;
  const durationMs = current?.track?.durationMs;
  const clock = React.useMemo(() => {
    const listeners = new Set();
    let position = positionMs;
    return {
      read: () => position,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      update(value) {
        if (value === position) return;
        position = value;
        for (const notify of listeners) notify();
      },
    };
  }, [id, positionMs, active]);
  React.useEffect(() => {
    if (!active || !id) return undefined;
    const anchor = { id, at: Date.now(), ms: positionMs };
    const tick = () => clock.update(interpolatedPosition({
      anchor, playInstanceId: id, positionMs, durationMs, now: Date.now(), active,
    }));
    let timer;
    const sync = () => {
      clearInterval(timer);
      if (!document.hidden) {
        tick();
        timer = setInterval(tick, 200);
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      clearInterval(timer);
    };
  }, [clock, active, id, positionMs, durationMs]);
  return clock;
}

export function usePresence(open, level) {
  const [retained, setRetained] = React.useState(open);
  React.useEffect(() => {
    if (open) { setRetained(true); return undefined; }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced || level === 'off' ? 0 : level === 'reduced' ? 88 : 160;
    // CSS starts on the next frame. Give its animationend event ownership;
    // the extra margin is a fallback for interrupted/disabled animations.
    const timer = setTimeout(() => setRetained(false), duration ? duration + 80 : 0);
    return () => clearTimeout(timer);
  }, [open, level]);
  return { mounted: open || retained, phase: open ? 'enter' : 'exit',
    onAnimationEnd: event => { if (!open && event.target === event.currentTarget) setRetained(false); } };
}

// Adapted from dsh-api-dashboard v1.4.5 client/client.js:92-135 under MIT.
// Pointer-driven downward swipe closes the quick-control drawer; Escape and
// the close button remain available to keyboard users.
export function SwipeHandle({ onClose }) {
  const st = React.useRef({ y0: 0, dy: 0, t0: 0, drawer: null, dragging: false });
  const setT = (el, dy, anim) => {
    if (!el) return;
    el.style.transition = anim ? 'transform var(--fm-base) var(--fm-ease)' : 'none';
    el.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
  };
  const down = (e) => {
    const s = st.current;
    s.y0 = e.clientY; s.dy = 0; s.t0 = Date.now(); s.dragging = true;
    s.drawer = e.currentTarget.closest('.fm-float-drawer');
    if (s.drawer) s.drawer.style.transition = 'none';
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* PointerCapture is optional */ }
  };
  const move = (e) => {
    const s = st.current;
    if (!s.dragging) return;
    s.dy = Math.max(0, e.clientY - s.y0);
    setT(s.drawer, s.dy, false);
  };
  const end = () => {
    const s = st.current;
    if (!s.dragging) return;
    s.dragging = false;
    const elapsed = Math.max(1, Date.now() - s.t0);
    const fast = s.dy > 24 && s.dy / elapsed > .55;
    if (s.dy > 72 || fast) {
      // The shared presence transition owns exit and its reduced-motion timing.
      if (s.drawer) { s.drawer.style.transition = ''; s.drawer.style.transform = ''; }
      onClose();
    } else setT(s.drawer, 0, true);
  };
  return h('button', { type: 'button', className: 'fm-handle', 'aria-label': '向下滑动或按下收起快捷控制', title: '向下滑动收起',
    onPointerDown: down, onPointerMove: move, onPointerUp: end, onPointerCancel: end,
    onClick: (e) => { if (e.detail === 0) onClose(); } }, h('span', { className: 'fm-handle-bar' }));
}
