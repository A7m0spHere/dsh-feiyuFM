import { playbackPresentation, playbackControls, recordPlacement, playbackNotice, lyricAccountContext, companionNote } from './presentation.mjs';
import React from 'react';
import { h, modes, useOverlayState } from './shared.mjs';
import { Svg, usePresence, PlaybackArtwork, VolumeControl, useProgressClock } from './components.mjs';
import { PlaybackTimeline } from './timeline.mjs';
import { useTrackLyrics, RecordLyric } from './lyrics.mjs';

function RecordProgress({ progress, durationMs }) {
  const positionMs = React.useSyncExternalStore(progress.subscribe, progress.read);
  const ratio = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;
  return h('svg', { className: 'fm-record-progress', viewBox: '0 0 72 72', 'aria-hidden': true },
    h('circle', { cx: 36, cy: 36, r: 34.5, pathLength: 1, strokeDasharray: '1 1', strokeDashoffset: 1 - ratio }));
}

// The shell's overlay spans the native caption too. Measure our inset, absolutely
// positioned surface, never the slot's potentially zero-sized wrapper.
function useRecordPosition(controller, visible, position, collapse, setPreview) {
  const surface = React.useRef(null);
  const [frame, setFrame] = React.useState({ width: 0, height: 0 });
  const [moving, setMoving] = React.useState(null);
  const pointer = React.useRef(null), suppressClick = React.useRef(false);
  const basePlace = recordPlacement(frame, moving ?? position);

  React.useLayoutEffect(() => {
    if (!visible) return undefined;
    const element = surface.current;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      setFrame({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const cancel = () => { pointer.current = null; setMoving(null); };
    window.addEventListener('blur', cancel);
    return () => {
      observer.disconnect();
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, [visible]);

  function start(event) {
    if (pointer.current || event.isPrimary === false || event.button !== 0) return;
    suppressClick.current = false;
    if (event.target.closest('.fm-record-detail')) return;
    const target = event.target.closest('button') || event.currentTarget;
    try { target.setPointerCapture(event.pointerId); } catch { return; }
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
      left: basePlace.left, top: basePlace.top, threshold: event.pointerType === 'touch' ? 9 : 6 };
  }
  function move(event) {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.next) {
      if (Math.hypot(dx, dy) < drag.threshold) return;
      // A transport button may disappear as we drag. Capture on the stable
      // parent before collapsing it, and ignore the old target's lost capture.
      event.currentTarget.setPointerCapture(event.pointerId);
      suppressClick.current = true;
      collapse();
    }
    const { left, top } = recordPlacement(frame, { left: drag.left + dx, top: drag.top + dy });
    drag.next = { left, top };
    setMoving(drag.next);
  }
  function finish(event) {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (event.type === 'lostpointercapture' && event.currentTarget.hasPointerCapture(event.pointerId)) return;
    pointer.current = null;
    setMoving(null);
    if (event.type === 'pointerup' && drag.next) {
      controller.setWidgetPosition(drag.next);
      // A captured mouse still over the disc gets no new pointerenter on drop.
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      if (event.pointerType === 'mouse' && hit?.closest('.fm-record')) setPreview(true);
    }
  }
  function nudge(event) {
    const step = event.shiftKey ? 1 : 12;
    const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step],
      ArrowDown: [0, step], Home: [0, -frame.height], End: [0, frame.height] };
    if (!Object.hasOwn(keys, event.key) || pointer.current) return;
    event.preventDefault();
    const [dx, dy] = keys[event.key];
    controller.setWidgetPosition(recordPlacement(frame, { left: basePlace.left + dx, top: basePlace.top + dy }));
  }
  return { surface, frame, moving, nudge,
    handlers: { onPointerDown: start, onPointerMove: move, onPointerUp: finish, onPointerCancel: finish,
      onLostPointerCapture: finish, onClickCapture: event => {
        if (suppressClick.current && event.detail) { event.preventDefault(); event.stopPropagation(); }
      } } };
}

export function FloatingPlayer({ controller, layout, usePanelInfo }) {
  const activePanelId = typeof usePanelInfo === 'function' ? usePanelInfo(info => info.activePanelId) : null;
  const state = useOverlayState(controller, activePanelId, 'widgetVisible');
  const visible = state.widgetVisible && activePanelId !== 'fishfm';
  const [expanded, setExpanded] = React.useState(false);
  const [preview, setPreview] = React.useState(false);
  const [noteOpen, setNoteOpen] = React.useState(false);
  const root = React.useRef(null), trigger = React.useRef(null), lastExpanded = React.useRef(false);
  function collapse() { setExpanded(false); setPreview(false); setNoteOpen(false); }
  const { surface, frame, moving, nudge, handlers } = useRecordPosition(controller, visible, state.widgetPosition, collapse, setPreview);
  const shown = !moving && (preview || expanded);
  if (shown) lastExpanded.current = expanded;
  const presence = usePresence(shown, state.motion);
  const drawerExpanded = shown ? expanded : lastExpanded.current;
  const place = recordPlacement(frame, moving ?? state.widgetPosition, drawerExpanded);
  const snapshot = state.snapshot, current = snapshot?.current;
  const presentation = playbackPresentation(snapshot, state.connected);
  const transport = playbackControls(state);
  const progress = useProgressClock(current, visible && presentation.active && !snapshot?.seekPending);
  const recordLyrics = useTrackLyrics({ controller, track: current?.track, accountContext: lyricAccountContext(state),
    connected: state.connected, active: visible && expanded });
  const settings = snapshot?.settings || {};
  const mode = !settings.listening ? (settings.humanPlayback ? 'manual' : 'off') : !settings.humanPlayback ? 'silent' : settings.strategy === 'focus' ? 'focus' : 'normal';
  const song = current?.track?.title || '肥鱼电台';
  const artist = current?.track?.artist;
  const status = transport.message || (!current && state.connected && snapshot?.status === 'idle' ? '当前没有播放曲目' : presentation.label);
  const note = companionNote(snapshot, state.insights, state.expression?.style ?? 'current');
  const activeProvider = snapshot?.musicAccount?.provider ?? snapshot?.playbackSource?.provider ?? null;
  const canSeed = Boolean(state.connected && current?.track && settings.discovery !== false && !state.platformBusy
    && (!activeProvider || current.track.provider === activeProvider));
  const seedHint = !state.connected ? '连接恢复后可找相似歌'
    : settings.discovery === false ? '已关闭新歌探索'
      : activeProvider && current?.track && current.track.provider !== activeProvider ? '仅支持按当前账号平台发散'
        : `以《${song}》为种子，找一批相似歌曲`;
  React.useEffect(() => { setNoteOpen(false); }, [current?.playInstanceId]);
  function close() {
    trigger.current?.focus({ preventScroll: true });
    collapse();
  }
  function openSettings() {
    collapse();
    controller.requestSettings(true);
    layout.selectPanel('fishfm');
  }
  React.useEffect(() => {
    if (!visible) { collapse(); return undefined; }
    if (!shown) return undefined;
    const outside = event => { if (!root.current?.contains(event.target)) collapse(); };
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (root.current?.contains(document.activeElement)) { event.preventDefault(); close(); }
      else collapse();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [visible, shown]);
  if (!visible) return null;

  const automaticSource = snapshot?.musicAccount?.provider ?? snapshot?.playbackSource?.provider ?? 'netease';
  const errorAction = (() => {
    if (state.errorCode !== 'no_candidates') return { label: state.connected ? '刷新状态' : '重新连接', onClick: controller.refresh };
    const llm = state.insights?.recommendationMode === 'llm';
    if (!llm && state.persona && !state.persona.recommendationRoute?.model) return { label: '打开电台设置', onClick: openSettings };
    return { label: llm ? '重新核对歌单' : '重新找歌', onClick: () => controller.platformAction('discovery', automaticSource) };
  })();
  const { size, left, top, right, above, stacked, beside, panelWidth, offset, maxHeight, anchor } = place;
  const originY = stacked ? (above ? '100%' : '0%')
    : beside ? (above ? `calc(100% - ${size / 2 + Math.max(0, -anchor)}px)` : `${size / 2 + Math.max(0, -anchor)}px`)
    : above ? `calc(100% - ${size / 2}px)` : `${size / 2}px`;
  const panelStyle = { width: panelWidth, maxHeight, left: offset, [above ? 'bottom' : 'top']: anchor,
    '--fm-origin-x': `${size / 2 - offset}px`, '--fm-origin-y': originY };
  const button = (icon, label, disabled, pending, action) => h('button', {
    type: 'button', className: 'fm-float-icon', 'aria-label': label, title: label,
    disabled, 'aria-busy': state.transportPending === pending, onClick: action,
  }, h(Svg, { type: icon, key: icon }));

  return h('div', { className: 'fm-record-surface', ref: surface },
    h('div', { className: 'fm-float', ref: root, style: { left, top, width: size, height: size, visibility: size ? 'visible' : 'hidden' },
      'data-motion': state.motion || 'full', 'data-dragging': Boolean(moving), 'data-expanded': expanded,
      'data-side': stacked || beside ? 'separate' : right ? 'right' : 'left', 'data-above': above,
      ...handlers,
      onPointerEnter: event => { if (event.pointerType !== 'touch' && !moving && !event.buttons) setPreview(true); },
      onPointerLeave: () => { if (!root.current?.querySelector(':focus-visible')) setPreview(false); },
      onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) setPreview(false); },
    },
    h('button', { type: 'button', ref: trigger, className: 'fm-record', 'aria-expanded': expanded,
      'aria-controls': 'fishfm-quick-controls', 'aria-label': `${song} · ${artist ? artist + ' · ' : ''}${status}，${expanded ? '收起' : '展开'}快捷控制，方向键移动`,
      'data-playing': presentation.active, 'data-alert': Boolean(state.error || snapshot?.lastError),
      onFocus: event => { if (event.target.matches(':focus-visible')) setPreview(true); },
      onKeyDown: nudge, onClick: () => expanded ? close() : setExpanded(true) },
      h('span', { className: 'fm-record-turn', 'aria-hidden': true },
        h('span', { className: 'fm-record-pressing' },
          h('span', { className: 'fm-record-label' },
            h(PlaybackArtwork, { art: presentation.art, active: presentation.active, motion: state.motion,
              effects: state.playbackEffects, available: state.features?.artwork?.gif })))),
      h(RecordProgress, { progress, durationMs: current?.track?.durationMs })),
    presence.mounted && !moving && h('div', { id: 'fishfm-quick-controls', className: 'fm-float-drawer', style: panelStyle,
      'data-phase': presence.phase, 'data-expanded': drawerExpanded, onAnimationEnd: presence.onAnimationEnd, 'aria-hidden': !shown,
      ref: element => { if (element) element.inert = !shown; },
      role: expanded ? 'dialog' : 'group', 'aria-label': '音乐快捷控制' },
      h('div', { className: 'fm-record-head' },
        h('div', { className: 'fm-record-song', title: [song, artist, status].filter(Boolean).join(' · ') },
          h('strong', null, song), artist && h('span', null, artist)),
        h('div', { className: 'fm-float-actions' },
          button('prev', '播放上一首', transport.previousDisabled, 'previous', () => controller.command('previous')),
          button(transport.icon, transport.label, transport.playDisabled, 'pause',
            () => transport.action === 'pause' ? controller.command('pause') : controller.playOrPause()),
          button('next', '播放下一首', transport.nextDisabled, 'next', () => controller.command('next')))),
      drawerExpanded && h('div', { className: 'fm-record-detail' },
        h('div', { className: 'fm-record-section' },
          current && h('div', { className: 'fm-record-companion', 'data-open': noteOpen },
            note && h('button', { type: 'button', className: 'fm-record-whisper', 'aria-expanded': noteOpen,
              title: `${note.label}：${note.text}`, onClick: () => setNoteOpen(open => !open) },
              h('span', { className: 'fm-record-whisper-mark', 'aria-hidden': true }, h(Svg, { type: 'sparkle' })),
              h('span', { className: 'fm-record-whisper-text' }, note.text)),
            h('button', { type: 'button', className: 'fm-record-seed-btn', disabled: !canSeed,
              'aria-busy': Boolean(state.seedDiscoveryBusy), 'aria-label': `以 ${song} 为种子找相似歌`, title: seedHint,
              onClick: () => controller.platformAction('discovery', current.track.provider, { seedTrack: current.track }) },
              h(Svg, { type: 'sparkle' }), h('span', null, state.seedDiscoveryBusy ? '找歌中' : '相似'))),
          current && state.seedDiscoveryNotice && h('div', { className: 'fm-record-seed-status', role: 'status' }, state.seedDiscoveryNotice),
          current && h(RecordLyric, { data: recordLyrics.data, progress, active: visible && expanded,
            playing: presentation.active, motion: state.motion || 'full',
            durationMs: current.track?.durationMs, trackKey: recordLyrics.key }),
          current ? h(PlaybackTimeline, { key: current.playInstanceId, controller, state, progress, playbackLabel: status })
            : h('div', { className: 'fm-record-empty' }, status),
          state.error && h('div', { className: 'fm-notice', 'data-error': true, role: 'alert' }, state.error, ' ',
            h('button', { className: 'fm-button', type: 'button', disabled: state.busy, onClick: errorAction.onClick }, errorAction.label)),
          snapshot?.lastError && h('div', { className: 'fm-notice', role: 'status' }, playbackNotice(snapshot))),
        h(VolumeControl, { controller, state }),
        h('div', { className: 'fm-record-modes', role: 'group', 'aria-label': mode === 'manual' ? '听歌方式，当前仅手动点播' : '听歌方式' },
          modes.map(([id, name, desc]) => h('button', { type: 'button', key: id, title: desc, disabled: !state.connected || state.busy,
            'aria-pressed': mode === id, onClick: () => controller.command('setMode', id) }, name))),
        h('div', { className: 'fm-record-foot' },
          h('button', { type: 'button', onClick: openSettings }, '电台设置'),
          h('button', { type: 'button', onClick: () => { collapse(); controller.setWidgetVisible(false); } }, '隐藏悬浮窗'),
          h('button', { type: 'button', 'aria-label': '收起快捷控制', onClick: close }, '收起'))))));
}
