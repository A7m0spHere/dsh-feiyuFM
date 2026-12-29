import test from 'node:test';
import assert from 'node:assert/strict';
import { filterLibrary, playbackPresentation, playbackControls, recordPlacement, discoveryPresentation, playbackNotice } from '../src/ui/client/presentation.mjs';

test('media open and download failures have specific playback notices', () => {
  assert.match(playbackNotice({ lastError: { code: 'media_failed' } }), /本机播放器/);
  assert.match(playbackNotice({ lastError: { code: 'media_download_failed' } }), /音频下载/);
  assert.equal(playbackNotice({ lastError: null }), null);
});

test('download timeouts and legacy preparation timeouts have accurate notices', () => {
  assert.equal(playbackNotice({ lastError: { code: 'media_open_timeout', details: { stage: 'download' } } }),
    '歌曲音频下载超时，可以重新点播或换一首。');
  assert.equal(playbackNotice({ lastError: { code: 'media_open_timeout' } }),
    '音频准备超时，可以重新点播或换一首。');
});
import {interpolatedPosition,recommendationActionState,recommendationFeedback,recommendationTiming} from '../src/ui/client/presentation.mjs';

test('a hidden tab counts time since profile receipt toward legacy picking limits despite clock skew', () => {
  const receivedAt = 10_000;
  const gate = { reason: 'summary_cooldown', serverNow: 310_000, retryAt: 310_850 };
  const view = { recommendationAvailability: gate };
  const pending = recommendationTiming(view, receivedAt, 10_600);
  assert.equal(pending.wakeAt, 10_850, 'only 250ms remain when the tab returns');
  assert.equal(recommendationActionState(gate, pending.serverNow).disabled, true);
  const expired = recommendationTiming(view, receivedAt, 11_450);
  assert.equal(expired.wakeAt, null);
  assert.equal(recommendationActionState(gate, expired.serverNow).disabled, false);

  const limit = { reason: 'summary_retry_limit', resetAt: 2_000 };
  const older = { generatedAt: 1_000, recommendationAvailability: limit };
  assert.equal(recommendationTiming(older, receivedAt, 10_600).wakeAt, 11_000);
  assert.equal(recommendationActionState(limit, recommendationTiming(older, receivedAt, 11_000).serverNow).disabled, false);
  assert.deepEqual(recommendationTiming({}, receivedAt, 10_600), { serverNow: 10_600, wakeAt: null });
});

test('a model gate expires at the server deadline while constraints remain separate from actual failures',()=>{
 const gate={reason:'summary_cooldown',retryAt:901000};
 assert.equal(recommendationActionState(gate,62000).label,'稍后再试','legacy hosts never show a countdown');
 assert.equal(recommendationActionState({reason:null,retryAt:null},62000).disabled,false,'manual picking has no waiting period');
 assert.equal(recommendationActionState(gate,900999).disabled,true);
 assert.equal(recommendationActionState(gate,901000).disabled,false);
 assert.equal(recommendationFeedback({code:'summary_cooldown'}).expected,true);
 assert.equal(recommendationFeedback({code:'provider_failure',message:'服务暂不可用'}).expected,false);
 assert.equal(recommendationFeedback({code:'provider_failure',message:'服务暂不可用'}).message,'服务暂不可用');
});

test('playback preparation, mute, pause and disconnection have distinct visual states', () => {
  const snapshot = { status: 'playing', paused: false, settings: { humanPlayback: true } };
  assert.equal(playbackPresentation(snapshot, true).label, '正在播放');
  assert.equal(playbackPresentation({ ...snapshot, settings: { humanPlayback: false } }, true).label, '静音播放');
  assert.equal(playbackPresentation({ ...snapshot, paused: true }, true).active, false);
  assert.equal(playbackPresentation({ ...snapshot, status: 'resolving' }, true).art, 'whale-dj');
  assert.equal(playbackPresentation(snapshot, false).active, false);
});

test('discovery display distinguishes target settings from available candidates and honest fallback', () => {
  const snapshot = { settings: { discovery: true, discoveryRate: 1 }, discovery: { state: 'empty', count: 0 } };
  assert.match(discoveryPresentation(snapshot), /先播常听的歌曲/);
  assert.match(discoveryPresentation({ ...snapshot, discovery: { state: 'ready', count: 34, sources: ['netease_daily'] } }), /34 首新歌/);
  assert.match(discoveryPresentation({ ...snapshot, discovery: { state: 'ready', count: 30, picked: 12, filtering: true } }), /正在试听挑选/);
  assert.match(discoveryPresentation({ ...snapshot, discovery: { state: 'ready', count: 30, picked: 12 } }), /挑了 12 首合口味/);
  assert.match(discoveryPresentation({ ...snapshot, discovery: { state: 'refreshing', refreshing: true, count: 3 } }), /正在找新歌/);
  assert.match(discoveryPresentation({ ...snapshot, discovery: { state: 'login_required', reason: 'login-required', count: 0 } }), /先在电台设置登录音乐账号/);
  assert.match(discoveryPresentation({ ...snapshot, settings: { discovery: true, discoveryRate: 0 } }), /探索已关闭/);
});

test('library search handles title, artist and platform id without changing input order', () => {
  const tracks = [{ providerTrackId: '42', title: 'Rain', artist: '夜航' }, { providerTrackId: '43', title: 'Morning', artist: '沿途' }];
  assert.deepEqual(filterLibrary(tracks, ' RAIN '), [tracks[0]]);
  assert.deepEqual(filterLibrary(tracks, '夜航'), [tracks[0]]);
  assert.deepEqual(filterLibrary(tracks, '43'), [tracks[1]]);
  assert.deepEqual(filterLibrary(tracks, 'nothing'), []);
  assert.deepEqual(filterLibrary(tracks, ''), tracks);
  assert.deepEqual(filterLibrary([{ providerTrackId: '44' }], 'undefined'), []);
});

test('record and controls fit the safe surface on resize, at corners and in narrow windows', () => {
  for (const [width, height] of [[840, 620], [340, 480], [270, 420], [740, 216]]) {
    for (const left of [-200, 0, 90, width / 2 - 36, width + 500]) {
      for (const top of [-20, 40, height / 2, height + 50]) {
        for (const expanded of [true, false]) {
          const p = recordPlacement({ width, height }, { left, top }, expanded);
          assert.ok(p.left >= 0 && p.left + p.size <= width);
          assert.ok(p.top >= 0 && p.top + p.size <= height);
          const x = p.left + p.offset;
          const y = p.top + (p.above ? p.size - p.maxHeight - p.anchor : p.anchor);
          assert.ok(x >= 0 && x + p.panelWidth <= width);
          assert.ok(y >= 0 && y + p.maxHeight <= height);
          assert.ok(p.maxHeight >= 128 && p.panelWidth >= 190);
        }
      }
    }
  }
  const frame = { width: 820, height: 650 };
  const p = recordPlacement(frame, { left: 307, top: 257 }, true);
  assert.equal(p.left, 307);
  assert.equal(p.top, 257);
  assert.equal(recordPlacement(frame, { edge: 'left', top: 200 }).left, 8);
  assert.equal(recordPlacement(frame, { edge: 'right', top: 200 }).left, 740);
  assert.equal(recordPlacement(frame, { top: Infinity, left: NaN }).top, 570);
});

test('progress interpolates from the last server anchor while playing and never overruns the track', () => {
  const anchor = { id: 'inst-1', at: 1_000_000, ms: 40_000 };
  const base = { anchor, playInstanceId: 'inst-1', positionMs: 40_000, durationMs: 200_000, now: 1_003_000, active: true };
  assert.equal(interpolatedPosition(base), 43_000, '播放中按本地时钟推进，界面不再每 2.2 秒跳格');
  assert.equal(interpolatedPosition({ ...base, active: false }), 40_000, '暂停时回到服务端锚点，不虚增进度');
  assert.equal(interpolatedPosition({ ...base, playInstanceId: 'inst-2' }), 40_000, '切歌后不沿用上一首的锚点');
  assert.equal(interpolatedPosition({ ...base, now: 1_900_000 }), 200_000, '插值不会超过曲目时长');
  assert.equal(interpolatedPosition({ ...base, anchor: null }), 40_000, '没有锚点时返回服务端原值');
  assert.equal(interpolatedPosition({ ...base, durationMs: null, now: 1_005_000 }), 45_000, '时长未知时按本地时钟推进且不设上限');
});

test('previous control is enabled only when Core reports earlier playable history', () => {
  const base = {
    connected: true, busy: false, transportPending: null,
    snapshot: { paused: false, status: 'playing', current: { playInstanceId: 'i2', track: { title: 'B' } }, navigation: { previous: true } },
  };
  assert.equal(playbackControls(base).previousDisabled, false);
  assert.equal(playbackControls({ ...base, snapshot: { ...base.snapshot, navigation: { previous: false } } }).previousDisabled, true,
    '没有更早的可播歌曲时禁用，而不是让用户点了才报错');
  assert.equal(playbackControls({ ...base, snapshot: { ...base.snapshot, navigation: undefined } }).previousDisabled, true,
    '旧版 Core 没有导航信息时保守禁用');
  assert.equal(playbackControls({ ...base, connected: false }).previousDisabled, true);
  assert.equal(playbackControls({ ...base, busy: true }).previousDisabled, true);
  const pending = playbackControls({ ...base, transportPending: 'previous' });
  assert.equal(pending.previousDisabled, true);
  assert.equal(pending.previousLabel, '返回中…');
  assert.equal(pending.message, '正在返回上一首…');
  assert.equal(playbackControls(base).previousLabel, '上一首');
  assert.equal(playbackControls({ ...base, snapshot: { ...base.snapshot, navigation: { previous: true } }, transportPending: 'next' }).message, '正在切换下一首…',
    '上一首与下一首共用同一套 pending 文案');
});
test('a missing next candidate is shown as a shortage, never as a pause or playback failure', () => {
  const playing = { status: 'playing', paused: false, settings: { humanPlayback: true }, lastError: { code: 'no_candidates' } };
  assert.equal(playbackPresentation(playing, true).label, '正在播放');
  assert.equal(playbackPresentation(playing, true).active, true);
  assert.match(playbackNotice(playing), /正在播放的这首会继续/);
  const idle = { status: 'error', paused: true, lastError: { code: 'no_candidates' } };
  assert.equal(playbackPresentation(idle, true).label, '已暂停 · 不会自动恢复');
  assert.match(playbackNotice(idle), /选择筛选模型/);
  assert.equal(playbackPresentation({ status: 'error', paused: true, lastError: { code: 'media_failed' } }, true).label, '播放未成功');
  assert.match(playbackNotice({ lastError: { code: 'no_candidates' }, status: 'error' }), /补充可播歌曲/);
});
