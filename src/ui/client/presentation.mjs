// A retained tab may first render this profile long after the controller received it.
export function recommendationTiming(view, receivedAt, localNow) {
  const gate = view?.recommendationAvailability;
  const serverAtReceipt = gate?.serverNow ?? view?.generatedAt ?? receivedAt;
  const serverNow = serverAtReceipt + Math.max(0, localNow - receivedAt);
  const deadline = gate?.reason === 'summary_retry_limit' ? gate.resetAt
    : gate?.reason === 'summary_cooldown' ? gate.retryAt : null;
  return { serverNow, wakeAt: deadline > serverNow ? receivedAt + (deadline - serverAtReceipt) : null };
}

export function recommendationActionState(availability,now){
 let reason=availability?.reason;
 const seconds=Math.max(0,Math.ceil(((availability?.retryAt??now)-now)/1000));
 if(reason==='summary_cooldown'&&seconds===0)reason=null;
 if(reason==='summary_retry_limit'&&now>=availability.resetAt)reason=null;
 const messages={summary_cooldown:'刚挑过一批，稍后可再换；已有歌曲仍可点播。',
  summary_busy:'模型任务正在进行，完成后可再挑歌。',
  summary_retry_limit:'今天的挑歌次数已用完，明天可再换；已有歌曲仍可点播。',
  budget_exhausted:'模型预算不足，可在推荐设置中调整；已有歌曲仍可点播。'};
 return{reason,disabled:Boolean(reason),message:messages[reason]??'',
  label:reason==='summary_cooldown'?'稍后再试':reason==='summary_busy'?'模型处理中':reason==='summary_retry_limit'?'明天再换':reason==='budget_exhausted'?'预算不足':null};
}

export function recommendationFeedback(error){
 const messages={summary_cooldown:'刚挑过一批，稍后可再换；现有歌单仍可播放。',
  summary_busy:'已有模型任务正在进行，稍后再试。',
  summary_retry_limit:'今天的挑歌次数已用完，明天可再换。',
  budget_exhausted:'模型预算不足，请在推荐设置中调整后再试。',
  no_candidates:'当前平台暂时没有合适的候选，可补充参考歌曲或稍后重试。'};
 return{expected:Boolean(messages[error?.code]),message:messages[error?.code]||error?.message||'这次挑歌没有完成，请稍后重试。',code:error?.code||'model_failed'};
}

// 播放进度平滑显示：状态每 ~2.2 秒轮询一次，直接渲染会在界面上"跳格"。
// 以最近一次服务端进度为锚点，播放中按本地时钟插值推进；暂停、切歌或
// 收到新快照时重新锚定。首次渲染与无锚点时返回服务端原值。
export function interpolatedPosition({ anchor, playInstanceId, positionMs, durationMs, now, active }) {
  if (!active || !anchor || anchor.id !== playInstanceId) return positionMs;
  const advanced = anchor.ms + Math.max(0, now - anchor.at);
  return Number.isFinite(durationMs) && durationMs > 0 ? Math.min(advanced, durationMs) : advanced;
}

export function playbackPresentation(snapshot, connected) {
  if (!connected) return { label: snapshot ? '连接中断 · 保留上次状态' : '正在连接电台', art: 'whale-idle', active: false };
  if (snapshot?.status === 'resolving' || snapshot?.status === 'selecting') return { label: '正在准备音乐', art: 'whale-dj', active: false };
  // 缺少候选不是播放失败：手动下一首没找到新歌时原曲仍在出声，状态必须照实显示。
  if (snapshot?.lastError && snapshot.lastError.code !== 'no_candidates') return { label: '播放未成功', art: 'whale-idle', active: false };
  if (snapshot?.paused) return { label: '已暂停 · 不会自动恢复', art: 'whale-idle', active: false };
  if (snapshot?.status === 'playing') return { label: snapshot.settings?.humanPlayback ? '正在播放' : '静音播放', art: 'whale-listening', active: true };
  return { label: '电台待命', art: 'whale-idle', active: false };
}

export function canSeekPlayback(snapshot, connected, transportPending) {
  const current = snapshot?.current;
  const duration = current?.track?.durationMs;
  return Boolean(connected && snapshot?.playbackCapabilities?.seek && current?.playInstanceId && !current.finished
    && Number.isSafeInteger(duration) && duration > 0
    && ['playing', 'paused'].includes(snapshot.status) && (!transportPending || transportPending === 'seek'));
}

// Pending acknowledges a request, never claims that audio has started.
export function playbackControls(state) {
  const snapshot = state.snapshot, pending = state.transportPending;
  const current = snapshot?.current;
  const preparing = !snapshot?.paused && ['resolving', 'selecting'].includes(snapshot?.status);
  const canPause = (pending && !['pause', 'stopForToday'].includes(pending) && !(pending === 'seek' && snapshot?.paused))
    || (current && !snapshot.paused) || preparing;
  const hasMusic = current || (state.libraryReady !== false && state.library?.total) || snapshot?.queue?.length
    || state.persona?.recommendationPipeline?.playbackPool?.available
    || state.persona?.recommendationPipeline?.tracks?.length || state.persona?.recommendations?.verified?.length;
  return {
    action: canPause ? 'pause' : current ? 'resume' : 'start',
    label: pending === 'pause' ? '暂停中…' : pending === 'stopForToday' ? '停止中…'
      : canPause ? '暂停' : current ? '继续播放' : '开始听歌',
    icon: canPause ? 'pause' : 'play',
    playDisabled: !state.connected || pending === 'pause' || pending === 'stopForToday'
      || (!canPause && (state.busy || !hasMusic)),
    // 没有更早的可播记录时由 Core 的 navigation.previous 明确告知，按钮据此禁用。
    previousDisabled: !state.connected || (state.busy && pending !== 'seek') || (Boolean(pending) && pending !== 'seek') || !snapshot?.navigation?.previous,
    previousLabel: pending === 'previous' ? '返回中…' : '上一首',
    nextDisabled: !state.connected || (state.busy && pending !== 'seek') || (Boolean(pending) && pending !== 'seek') || !hasMusic,
    nextLabel: pending === 'next' ? '切换中…' : '下一首',
    message: ({ pause: '正在暂停…', resume: '正在继续播放…', next: '正在切换下一首…', previous: '正在返回上一首…',
      seek: '正在跳转…', requestTrack: '正在准备歌曲…', stopForToday: '正在停止…' })[pending] ?? '',
  };
}

export function playbackNotice(snapshot) {
  if (!snapshot?.lastError) return null;
  if (snapshot.lastError.code === 'no_candidates') {
    return snapshot.status === 'playing'
      ? '暂时没有更多可播的新歌；正在播放的这首会继续。可以补充曲库或稍后再试。'
      : '暂时没有更多可播的新歌。可以在电台设置选择筛选模型、补充可播歌曲，或稍后重试。'
  }
  if (snapshot.status === 'resolving' && snapshot.current?.recoveryAttempts > 0) {
    return '播放中断，正在尝试从上次位置恢复这首歌…';
  }
  if (snapshot.lastError.code === 'media_stalled') return '播放长时间卡住，自动恢复未成功。可以重新点播或换一首。';
  if (snapshot.lastError.code === 'playback_host_lost') return '播放服务中断，自动恢复未成功。可以重新点播。';
  if (snapshot.lastError.code === 'media_open_timeout') {
    return snapshot.lastError.details?.stage === 'download'
      ? '歌曲音频下载超时，可以重新点播或换一首。'
      : '音频准备超时，可以重新点播或换一首。';
  }
  if (snapshot.lastError.code === 'media_unavailable' && snapshot.playbackSource?.provider === 'qq') {
    return 'QQ 音乐没有返回这首歌的完整播放地址。可以换一首点播，或在 QQ 音乐里核对这首歌能否完整播放。';
  }
  if (snapshot.lastError.code === 'media_download_failed') return '歌曲音频下载未成功，可以重新点播或换一首。';
  if (snapshot.lastError.code === 'media_failed') return '音频未能在本机播放器中打开，可以重新点播或换一首。';
  return '播放尚未成功，请核对平台连接和曲目权限。';
}

export function filterLibrary(tracks, query) {
  const needle = String(query ?? '').trim().toLocaleLowerCase();
  return (tracks ?? []).filter(track => !needle || `${track.title || ''} ${track.artist || ''} ${track.providerTrackId || ''}`.toLocaleLowerCase().includes(needle));
}

export function discoveryPresentation(snapshot) {
  const data = snapshot?.discovery;
  if (!snapshot?.settings?.discovery || snapshot.settings.discoveryRate === 0) return '探索已关闭：只从你常听和喜欢的歌里选。';
  if (!data) return '正在了解你的音乐库。';
  if (data.refreshing) return '正在找新歌…';
  if (data.filtering) return `找到 ${data.count ?? 0} 首候选新歌，大肥鱼正在试听挑选…`;
  if (data.picked > 0) return `大肥鱼从 ${data.count} 首候选里挑了 ${data.picked} 首合口味的。`;
  if (data.count > 0) return data.playlist ? `有 ${data.count} 首新歌可以播；大肥鱼稍后再挑一轮。` : `找到 ${data.count} 首新歌。`;
  if (data.reason === 'login-required' || data.state === 'login_required') {
    return '请先在电台设置登录音乐账号，再找新歌。';
  }
  if (data.state === 'idle') return '稍后会自动找新歌。';
  if (data.state === 'empty') return '暂时没找到合适的新歌；先播常听的歌曲。';
  return '新歌推荐暂时不可用；先播常听的歌曲。';
}

// All coordinates are relative to the usable overlay, after native window insets.
export const RECORD_SIZE = 72;
export function recordPlacement({ width, height }, position, expanded = false) {
  const size = Math.max(0, Math.min(RECORD_SIZE, width, height));
  const maxX = width - size, maxY = height - size;
  const clamp = (value, limit) => Math.max(0, Math.min(limit, value));
  // v1 kept only edge and top. Preserve that initial side without docking future moves.
  const left = clamp(Number.isFinite(position?.left) ? position.left : position?.edge === 'left' ? 8 : maxX - 8, maxX);
  const top = clamp(Number.isFinite(position?.top) ? position.top : maxY - 8, maxY);
  const right = left <= maxX / 2, above = top > maxY / 2;
  const room = right ? width - left : left + size;
  const vertical = above ? top : maxY - top;
  // A short window can fit more of the controls beside the record. In a
  // narrow, tall window put them above/below it instead, leaving the disc put.
  const beside = expanded && vertical + size < 244 && room - size >= 232;
  const stacked = room < 232 && (vertical >= 244 || (room < 190 && vertical >= 128));
  const panelWidth = Math.min(expanded ? 294 : 244, stacked ? width : beside ? room - size : room);
  const offset = stacked ? clamp(left + (size - panelWidth) / 2, width - panelWidth) - left
    : right ? (beside ? size : 0) : (beside ? 0 : size) - panelWidth;
  const maxHeight = beside ? Math.min(260, height) : vertical + (stacked ? 0 : size);
  const inset = beside ? (above ? height - top - size : top) : 0;
  const anchor = stacked ? size : -Math.min(inset, Math.max(0, maxHeight - size - vertical));
  return { left, top, size, right, above, stacked, beside, panelWidth, offset, maxHeight, anchor };
}

export const LYRIC_VIEWPORT_INSET_PX = 10;
const LYRIC_FEATHER_PX = 24;

export function lyricAccountContext(state) {
  const track = state?.snapshot?.current?.track;
  const account = state?.snapshot?.musicAccount;
  const platformAccount = track?.provider ? state?.platforms?.[track.provider]?.account : null;
  return `${account?.revision ?? ''}:${platformAccount?.status ?? ''}:${platformAccount?.accountId ?? ''}`;
}

export function lyricStreamPlan({ textWidth, viewportWidth, lineWindowMs, remainingMs } = {}) {
  const width = Math.max(0, Number(textWidth) || 0);
  const viewport = Math.max(0, Number(viewportWidth) || 0);
  const overflow = viewport > 0 && width > viewport + 1 ? Math.ceil(width - viewport) : 0;
  const windowMs = Number.isFinite(lineWindowMs) && lineWindowMs > 0 ? lineWindowMs : 4500;
  const budgetMs = Number.isFinite(remainingMs) && remainingMs > 0 ? Math.min(windowMs, remainingMs) : windowMs;
  if (overflow <= 0) {
    const naturalMs = Math.round(((width || 120) + LYRIC_FEATHER_PX * 2) / 0.22);
    const capMs = Math.max(520, Math.min(1800, Math.round(budgetMs * 0.68)));
    return { overflow: 0, streamMs: Math.max(420, Math.min(capMs, naturalMs)), pushDelayMs: 0, pushMs: 0 };
  }
  const travel = width + LYRIC_FEATHER_PX * 2;
  const naturalMs = Math.round(travel / 0.115);
  const capMs = Math.max(1200, Math.min(9000, Math.round(budgetMs * 0.84)));
  const streamMs = Math.max(900, Math.min(capMs, naturalMs));
  const hitRatio = Math.min(0.82, Math.max(0.18, (viewport + LYRIC_FEATHER_PX) / travel));
  const pushDelayMs = Math.round(streamMs * hitRatio);
  return { overflow, streamMs, pushDelayMs, pushMs: Math.max(240, streamMs - pushDelayMs) };
}

const SOURCE_WHISPERS = {
  llm_recommendation: '大肥鱼精选歌单',
  netease_similar: '与你常听的歌相似',
  netease_daily: '网易云每日推荐',
  netease_personal_fm: '网易云私人 FM',
  qq_similar: '与你常听的歌相似',
  qq_daily: 'QQ 每日推荐',
  qq_personal_fm: 'QQ 私人 FM',
  platform_recommendation: '平台相似推荐',
};

export function companionNote(snapshot, insights, expressionStyle = 'current') {
  const current = snapshot?.current;
  if (!current?.track) return null;
  const replyCurrent = !insights?.reply?.decisionId || insights.reply.decisionId === current.decisionId;
  if (replyCurrent && expressionStyle !== 'current') {
    const styled = insights?.reply?.variants?.[expressionStyle] || insights?.explanation?.variants?.[expressionStyle] || '';
    const firstLine = String(styled).split(/\r?\n/)[0].trim();
    if (firstLine) return { text: firstLine, kind: 'reason', label: '选歌理由' };
  }
  const llmReason = typeof current.origin?.llmReason === 'string' ? current.origin.llmReason.trim() : '';
  if (llmReason && !snapshot?.paused && !snapshot?.lastError) return { text: llmReason, kind: 'reason', label: '选歌理由' };
  if (replyCurrent) {
    const raw = insights?.reply?.variants?.[expressionStyle] || insights?.reply?.text
      || insights?.explanation?.variants?.[expressionStyle] || insights?.explanation?.text || '';
    const firstLine = String(raw).split(/\r?\n/)[0].trim();
    if (firstLine) return { text: firstLine, kind: 'reason', label: '选歌理由' };
  }
  if (llmReason) return { text: llmReason, kind: 'reason', label: '选歌理由' };
  const sourceText = SOURCE_WHISPERS[current.origin?.source]
    ?? (current.selectedBy === 'user' ? '你点播的歌' : '从常听曲库挑选');
  return { text: sourceText, kind: 'source', label: '推荐来源' };
}
