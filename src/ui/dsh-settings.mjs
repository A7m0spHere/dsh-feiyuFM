// DSH 0.2.0-rc.1 Connection contract; no new HTTP listener or model tools.
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { artworkCapabilities } from './artwork-assets.mjs';
import { assertCommand, normalizeTrack, PROVIDERS } from '../contracts.mjs';
import { NETEASE_QR_LOGIN_URL } from '../providers/endpoints/netease.mjs';
import { prepareRecommendations } from '../persona-scheduler.mjs';
import { OUTPUT_RANGE } from '../persona.mjs';
import {validateExpressionInput} from '../expression.mjs';
import {validateFeedbackQuery,validateFeedbackClear} from '../feedback.mjs';
import { validateNetworkProxy } from '../network.mjs';

const ALLOWED = new Set(['pause', 'resume', 'next', 'previous', 'seek', 'setListening', 'setHumanPlayback', 'setVolume',
  'setDiscovery', 'setDiscoveryRate', 'setMode', 'stopForToday', 'chooseSelf', 'requestTrack', 'setTrackFeedback', 'resetTaste', 'resetLibrary', 'undoTasteReset','setRecommendationMode']);
const QUICK_LOGIN_PROVIDER = 'netease';
const STATE_ENDPOINT = 'fishfm/state';
const PROFILE_ENDPOINT = 'fishfm/profile';
const LIBRARY_ENDPOINT = 'fishfm/library';
const LYRICS_ENDPOINT = 'fishfm/lyrics';
const EXPRESSION_ENDPOINT = 'fishfm/expression-style';
const NETWORK_PROXY_ENDPOINT = 'fishfm/network-proxy';
const PLAYBACK_SOURCE_ENDPOINT = 'fishfm/playback-source';
const FEEDBACK_ENDPOINTS = new Set(['fishfm/feedback-list','fishfm/feedback-clear']);
const PERSONA_ENDPOINTS=new Set(['fishfm/persona-summary','fishfm/persona-recommendations','fishfm/persona-budget','fishfm/persona-output','fishfm/persona-automatic']);
const PLATFORM_ENDPOINTS = new Set(['fishfm/login-start', 'fishfm/login-poll', 'fishfm/import', 'fishfm/logout', 'fishfm/discovery-refresh','fishfm/playlists','fishfm/recover-legacy-music']);
const SAFE_STAGES = new Set(['login_qr_key', 'login_qr_check', 'login_status', 'user_record', 'likelist', 'user_playlist', 'playlist_detail', 'song_detail',
  'accountInfo', 'recentTracks', 'likedTracks', 'playlists', 'playlistTracks', 'songDetails']);

function safeText(value, limit = 280) {
  return String(value ?? '')
    .replace(/\b(?:MUSIC_U|MUSIC_A|__csrf|NMTID|MUSIC_R_T|MUSIC_A_T|qqmusic_session|qm_keyst)=([^;\s]+)/gi, '[已隐藏凭据]')
    .replace(/\b(?:cookie|token|signature|sign)\s*[:=]\s*[^\s,;]+/gi, '[已隐藏凭据]')
    .slice(0, limit);
}

function safeImportDetails(details) {
  if (!details || typeof details !== 'object') return {};
  const result = {};
  for (const key of ['cleanupPending', 'sessionDisabled']) if (typeof details[key] === 'boolean') result[key] = details[key];
  if (SAFE_STAGES.has(details.stage)) result.stage = details.stage;
  if (Number.isInteger(details.httpStatus)) result.httpStatus = details.httpStatus;
  if (Number.isInteger(details.platformCode)) result.platformCode = details.platformCode;
  for(const key of ['serverNow','retryAt','retryAfterMs','resetAt','remainingAttempts','dailyAttempts']){
    if(Number.isSafeInteger(details[key])&&details[key]>=0)result[key]=details[key];
  }
  if (Array.isArray(details.attempts)) {
    result.attempts = details.attempts.slice(0, 3).map((row) => ({
      source: ['recent', 'liked', 'playlist'].includes(row?.source) ? row.source : 'unknown',
      count: Number.isInteger(row?.count) && row.count >= 0 ? row.count : 0,
      ok: row?.ok === true,
      code: /^[\w-]{1,40}$/.test(String(row?.code ?? '')) ? row.code : null,
      ...(SAFE_STAGES.has(row?.stage) ? { stage: row.stage } : {}),
      ...(Number.isInteger(row?.httpStatus) ? { httpStatus: row.httpStatus } : {}),
      ...(Number.isInteger(row?.platformCode) ? { platformCode: row.platformCode } : {}),
      stages: Array.isArray(row?.stages) ? row.stages.slice(0, 5).map((stage) => ({
        stage: SAFE_STAGES.has(stage?.stage) ? stage.stage : 'unknown',
        status: ['ok', 'skipped'].includes(stage?.status) ? stage.status : 'error',
        count: Number.isInteger(stage?.count) && stage.count >= 0 ? stage.count : null,
      })) : [],
      reason: safeText(row?.reason),
    }));
  }
  return result;
}

function libraryRequest(options = {}) {
  return { type: 'library', query: options?.query ?? '', offset: options?.offset ?? 0, limit: options?.limit ?? 12 };
}

async function readSettingsState(bridge, signal, libraryOptions, { profile = true, knownLibrary, libraryInFlight = false } = {}) {
  const checkLibrary = typeof knownLibrary === 'string' && knownLibrary.length > 0 && knownLibrary.length <= 160;
  const libraryController = new AbortController();
  const librarySignal = signal ? AbortSignal.any([signal, libraryController.signal]) : libraryController.signal;
  const read = (phase, message, key, requestSignal = signal) => initializationStage(bridge, phase, async () => {
    const value = await bridge.request(message, { signal: requestSignal, abortable: true });
    if (!value?.[key] || typeof value[key] !== 'object') throw Object.assign(new Error('状态应答不完整，请重试。'), { code: 'invalid_state' });
    return value;
  });
  const requests = [
    read('snapshot', checkLibrary || libraryInFlight ? { type: 'snapshot', includeLibraryRevision: true } : { type: 'snapshot' }, 'snapshot'),
    read('platforms', { type: 'platforms' }, 'platforms'),
  ];
  let library;
  // Observe an already-ready library, but never wait for it to expose login.
  // A deferred read is cancelled locally; the client uses fishfm/library with
  // its own lifetime so state polling cannot cancel or restart that query.
  if (!checkLibrary && !libraryInFlight) void read('library', libraryRequest(libraryOptions), 'library', librarySignal).then(
    value => { library = { status: 'fulfilled', value }; },
    reason => { library = { status: 'rejected', reason }; });
  // The first console frame only needs playback data. The profile (insights and
  // persona) is served by fishfm/profile when a tab that shows it becomes visible.
  if (profile) requests.push(bridge.request({type:'insights'},{signal,abortable:true}),
    bridge.request({type:'persona'},{signal,abortable:true}));
  try {
    const [state, platforms, insights, persona] = await Promise.allSettled(requests);
    await Promise.resolve(); // Collect library replies completed in the same microtask turn.
    // Playback state is required; a failed optional read must not erase it or
    // hide a working platform login. Full profile reads retain their old errors.
    if (state.status === 'rejected') throw state.reason;
    if (profile) for (const result of [insights, persona]) if (result.status === 'rejected') throw result.reason;
    const partial = (result, key, label) => result.status === 'fulfilled' ? { [key]: result.value[key] }
      : { [key === 'platforms' ? 'platformError' : 'libraryError']: `${label}读取失败，请重试。 (${initializationCode(result.reason)})` };
    const accountRevision = state.value.snapshot?.musicAccount?.revision;
    const currentProfile = profile && [insights, persona].every(result => result.value?.accountRevision === accountRevision);
    // Never block playback on a changed page. Request it independently, as
    // for a deferred first read. Missing support after a restart is a miss.
    const needsLibrary = !libraryInFlight && (!checkLibrary || state.value.libraryRevision !== knownLibrary);
    // Publish only the UI projection, never credentials or media handles.
    return { snapshot: state.value.snapshot, ...partial(platforms, 'platforms', '平台连接状态'),
      // Check the version even during a search. The client can reject an
      // older in-flight page without starting a second query on every poll.
      ...(libraryInFlight || (checkLibrary && needsLibrary) ? { libraryRevision: state.value.libraryRevision ?? null } : {}),
      ...(library ? partial(library, 'library', '曲库') : needsLibrary ? { libraryPending: true } : {}),
      ...(currentProfile ? { insights:insights.value?.insights,persona:persona.value?.persona } : {}),
      features: { discoveryRefresh: true,importSources:true,insights:true, artwork: artworkCapabilities } };
  } finally { libraryController.abort(); }
}

function initializationCode(error) {
  return /^[\w:.-]{1,100}$/.test(String(error?.code ?? '')) ? error.code : 'core_unavailable';
}

async function initializationStage(bridge, phase, operation) {
  const started = performance.now();
  const diagnostic = (status, code) => { try { bridge._log?.({ type: 'initialization', phase, status, code, durationMs: Math.round(performance.now() - started) }); } catch { /* diagnostics only */ } };
  diagnostic('started', null);
  try { const value = await operation(); diagnostic('ok', null); return value; }
  catch (error) { diagnostic('error', initializationCode(error)); throw error; }
}

export function createSettingsHandler(bridge,summaryService={current:null}) {
  return async (endpoint, payload, signal) => {
    try {
      const account = Number.isSafeInteger(payload?.accountRevision) ? { accountRevision: payload.accountRevision } : {};
      const attempt = typeof payload?.attemptId === 'string' && /^[a-f0-9-]{36}$/.test(payload.attemptId) ? { attemptId: payload.attemptId } : {};
      if (endpoint !== LYRICS_ENDPOINT && endpoint !== STATE_ENDPOINT && endpoint !== PROFILE_ENDPOINT && endpoint !== LIBRARY_ENDPOINT && endpoint !== EXPRESSION_ENDPOINT && endpoint !== NETWORK_PROXY_ENDPOINT && endpoint !== PLAYBACK_SOURCE_ENDPOINT && !FEEDBACK_ENDPOINTS.has(endpoint) && endpoint !== 'fishfm/command' && !PLATFORM_ENDPOINTS.has(endpoint)&&!PERSONA_ENDPOINTS.has(endpoint)) {
        throw Object.assign(new Error('Unknown FeiyuFM endpoint'), { code: 'not_found' });
      }
      if (endpoint === LYRICS_ENDPOINT) {
        const track = normalizeTrack({ provider: payload?.track?.provider, providerTrackId: payload?.track?.providerTrackId });
        await bridge.start();
        const value = await bridge.request({ type: 'lyrics', track }, { signal, abortable: true, timeoutMs: 16_000 });
        return { ok: true, value: { lyrics: value.lyrics } };
      }
      if (endpoint === STATE_ENDPOINT && payload?.playbackOnly === true) {
        await bridge.start();
        const value = await bridge.request({ type: 'snapshot' }, { signal, abortable: true });
        return { ok: true, value: { snapshot: value.snapshot } };
      }
      if (endpoint === STATE_ENDPOINT && payload?.minimal === true) {
        // Console first frame: snapshot/platforms/library only. No insights or
        // persona build, no model warm-up; those arrive through fishfm/profile.
        await initializationStage(bridge, 'core-start', () => bridge.start());
        const value = await readSettingsState(bridge, signal, payload?.library, {
          profile: false, knownLibrary: payload.knownLibrary, libraryInFlight: payload.libraryInFlight === true,
        });
        value.features.personaSummary = Boolean(summaryService.current);
        return { ok: true, value };
      }
      if (endpoint === PROFILE_ENDPOINT) {
        // On-demand profile read: one request per visible tab, refreshed only
        // when playback or taste actually invalidates it.
        await bridge.start();
        const [insights, persona] = await Promise.all([
          bridge.request({ type: 'insights' }, { signal, abortable: true }),
          bridge.request({ type: 'persona' }, { signal, abortable: true }),
        ]);
        if (insights?.accountRevision !== persona?.accountRevision) {
          throw Object.assign(new Error('音乐账号已变化，请刷新后重试。'), { code: 'music_account_changed' });
        }
        summaryService.current?.warm();
        return { ok: true, value: { insights: insights?.insights, persona: persona?.persona,
          ...(insights?.accountRevision !== undefined ? { accountRevision: insights.accountRevision } : {}),
          summaryModels: summaryService.current?.peekModels() ?? [],
          features: { discoveryRefresh: true, importSources: true, insights: true, artwork: artworkCapabilities,
            personaSummary: Boolean(summaryService.current) } } };
      }
      if (FEEDBACK_ENDPOINTS.has(endpoint)) {
        const clear=endpoint==='fishfm/feedback-clear';
        const view=validateFeedbackQuery(clear?payload?.view??{}:payload??{});
        const mutation=clear?{track:{provider:payload?.track?.provider,providerTrackId:payload?.track?.providerTrackId},
          commandId:payload?.commandId,expectedRevision:payload?.expectedRevision,...account}:null;
        if(clear)validateFeedbackClear(mutation);
        await bridge.start();
        const result=await bridge.request(clear?{type:'feedback-clear',...mutation,view}:{type:'feedback-list',...view},
          clear?{}:{signal,abortable:true});
        return {ok:true,value:{feedbackPage:result.feedbackPage,...(clear?{feedback:result.feedback}:{}),
          ...(result.accountRevision !== undefined ? { accountRevision: result.accountRevision } : {})}};
      }
      if (endpoint === EXPRESSION_ENDPOINT) {
        validateExpressionInput(payload?.style,payload?.expectedRevision);
        await bridge.start();
        const result=await bridge.request({type:'expression-style',style:payload.style,expectedRevision:payload.expectedRevision});
        return {ok:true,value:{expression:result.expression}};
      }
      if (endpoint === PLAYBACK_SOURCE_ENDPOINT) {
        const message = { type: 'playback-source' };
        if (Object.hasOwn(payload ?? {}, 'provider')) {
          if (!PROVIDERS.includes(payload.provider) || !Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision < 0) {
            throw Object.assign(new Error('请选择有效平台并读取当前来源配置。'), { code: 'invalid_playback_source' });
          }
          Object.assign(message, { provider: payload.provider, expectedRevision: payload.expectedRevision });
        }
        await bridge.start();
        const result = await bridge.request(message, Object.hasOwn(message, 'provider') ? {} : { signal, abortable: true });
        if (Object.hasOwn(message, 'provider') && result.playbackSource.revision !== message.expectedRevision) {
          summaryService.current?.cancel?.('discovery-filter');
        }
        return { ok: true, value: { playbackSource: result.playbackSource } };
      }
      if (endpoint === NETWORK_PROXY_ENDPOINT) {
        const message = { type: 'network-proxy' };
        if (['mode', 'url', 'expectedRevision'].some(key => Object.hasOwn(payload ?? {}, key))) {
          message.value = validateNetworkProxy(payload);
          if (!Number.isSafeInteger(payload.expectedRevision) || payload.expectedRevision < 0) {
            throw Object.assign(new Error('请先读取已保存的网络设置。'), { code: 'invalid_network_proxy' });
          }
          message.expectedRevision = payload.expectedRevision;
        }
        await bridge.start();
        const result = await bridge.request(message, Object.hasOwn(message, 'value') ? {} : { signal, abortable: true });
        return { ok: true, value: { networkProxy: result.networkProxy } };
      }
      if (endpoint === LIBRARY_ENDPOINT) {
        await bridge.start();
        const result = await bridge.request(libraryRequest(payload), { signal, abortable: true });
        return { ok: true, value: { library: result.library } };
      }
      if(PERSONA_ENDPOINTS.has(endpoint)){
        let summaryResult=null;
        if(endpoint==='fishfm/persona-budget'&&(!Number.isSafeInteger(payload?.value)||payload.value<0||payload.value>100000))throw Object.assign(new Error('预算需为 0–100000 的整数。'),{code:'invalid_budget'});
        await bridge.start();
        if(endpoint==='fishfm/persona-budget'){
          await bridge.request({type:'persona-budget',value:payload.value});
        }else if(endpoint==='fishfm/persona-output'){
          if(!Number.isSafeInteger(payload?.value)||payload.value<OUTPUT_RANGE.min||payload.value>OUTPUT_RANGE.max)throw Object.assign(new Error('单次输出上限需在 64–4096 tokens 之间。'),{code:'invalid_output'});
          await bridge.request({type:'persona-output',value:payload.value});
        }else if(endpoint==='fishfm/persona-automatic'){
          if(typeof payload?.value!=='boolean')throw Object.assign(new Error('自动总结只能是开启或关闭。'),{code:'invalid_automatic'});
          await bridge.request({type:'persona-automatic',value:payload.value});
        }else{
          if(!summaryService.current)throw Object.assign(new Error('DSH 模型服务尚不可用。'),{code:'model_unavailable'});
          const persona=await bridge.request({type:'persona'},{signal,abortable:true});
          const maxOutput=persona?.persona?.policy?.maxOutputTokens;
          if(!Number.isSafeInteger(maxOutput)||maxOutput<OUTPUT_RANGE.min||maxOutput>OUTPUT_RANGE.max)throw Object.assign(new Error('总结输出上限未就绪。'),{code:'invalid_output'});
          summaryResult=endpoint==='fishfm/persona-recommendations'
            ?await prepareRecommendations({bridge,service:summaryService.current,route:{provider:payload?.provider,model:payload?.model},signal})
            :await summaryService.current.summarize({provider:payload?.provider,model:payload?.model},{signal,maxOutputTokens:maxOutput});
        }
        return{ok:true,value:{...await readSettingsState(bridge,signal,payload?.library),summaryResult}};
      }
      if (PLATFORM_ENDPOINTS.has(endpoint)) {
        const provider = payload?.provider ?? QUICK_LOGIN_PROVIDER;
        if (!PROVIDERS.includes(provider)) throw Object.assign(new Error('不支持该音乐平台。'), { code: 'platform_unavailable' });
        if (endpoint === 'fishfm/recover-legacy-music' && (!payload?.provider || account.accountRevision === undefined)) {
          throw Object.assign(new Error('恢复旧版资料需要当前音乐账号。'), { code: 'invalid_command' });
        }
        await bridge.start();
        if (endpoint === 'fishfm/recover-legacy-music') {
          const result = await bridge.request({ type: 'recover-legacy-music', provider, ...account }, { signal, abortable: true });
          return { ok: true, value: { ...await readSettingsState(bridge, signal, payload?.library), legacyRestored: result.restored } };
        }
        if(endpoint==='fishfm/playlists') {
          const listed=await bridge.request({type:'playlists',provider,...account},{signal,abortable:true,timeoutMs:40000});
          return {ok:true,value:{playlists:listed.playlists,...(await readSettingsState(bridge,signal,payload?.library))}};
        }
        if (endpoint === 'fishfm/discovery-refresh') {
          let seedTrack;
          if (payload?.seedTrack !== undefined && payload?.seedTrack !== null) {
            try { seedTrack = normalizeTrack(payload.seedTrack); }
            catch { throw Object.assign(new Error('用于发散找歌的曲目信息无效。'), { code: 'invalid_command' }); }
          }
          const refreshed = await bridge.request({ type: 'discovery', ...(seedTrack ? { seedTrack } : {}) }, { signal, abortable: true });
          const rejected = ['refresh-budget', 'discovery-disabled', 'login-required', 'seed-provider-mismatch', 'invalid-seed'].includes(refreshed.discovery?.reason);
          // 刷新后后台补跑一次 LLM 筛选；Core 侧的 due 判定与预算门控仍然生效，
          // 失败只影响本次筛选，绝不阻塞本响应（状态经轮询可见）。
          if (!rejected && typeof summaryService.discoveryFilterRun === 'function') {
            setTimeout(() => { try { void Promise.resolve(summaryService.discoveryFilterRun()).catch(() => {}); } catch { /* 筛选失败不影响刷新结果 */ } }, 0);
          }
          return { ok: true, value: { discovery: refreshed.discovery, ...(await readSettingsState(bridge, signal, payload?.library)) } };
        }
        if (endpoint === 'fishfm/login-start') {
          const started = await bridge.request({ type: 'login', step: 'begin', provider, ...account }, { signal, abortable: true });
          const ticket = started.login?.attemptId ? { attemptId: started.login.attemptId } : {};
          const key = started.login?.key;
          if (typeof key !== 'string' || !key) throw Object.assign(new Error('The platform did not return a QR login key'), { code: 'login_qr_unavailable' });
          if (provider === 'qq') {
            const image = started.login?.qrImage;
            if (typeof image !== 'string' || !/^data:image\/(?:png|jpeg);base64,/.test(image) || image.length > 512000) {
              throw Object.assign(new Error('QQ 音乐未返回可用的登录二维码。'), { code: 'login_qr_unavailable' });
            }
            return { ok: true, value: { login: { provider, status: 'waiting', qrImage: image, ...ticket }, ...(await readSettingsState(bridge, signal, payload?.library)) } };
          }
          const providedUrl = started.login?.qrUrl;
          const qrUrl = providedUrl || `${NETEASE_QR_LOGIN_URL}?codekey=${encodeURIComponent(key)}`;
          let parsedUrl;
          try { parsedUrl = new URL(qrUrl); } catch { throw Object.assign(new Error('The platform returned an invalid QR URL'), { code: 'login_qr_unavailable' }); }
          if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'music.163.com') {
            throw Object.assign(new Error('The platform returned an unsupported QR destination'), { code: 'login_qr_unavailable' });
          }
          const image = typeof started.login?.qrImage === 'string' && started.login.qrImage.startsWith('data:image/')
            ? started.login.qrImage
            : await QRCode.toDataURL(qrUrl, { width: 288, margin: 2, errorCorrectionLevel: 'M' });
          return { ok: true, value: { login: { provider, status: 'waiting', qrImage: image, ...ticket }, ...(await readSettingsState(bridge, signal, payload?.library)) } };
        }
        if (endpoint === 'fishfm/login-poll') {
          const polled = await bridge.request({ type: 'login', step: payload?.restore === true ? 'restore' : 'poll', provider, ...account, ...attempt }, { signal, abortable: true, timeoutMs: 40_000 });
          return { ok: true, value: { login: { provider, status: polled.status, qrExpired: polled.status === 'expired' && payload?.restore !== true,
            accountId: polled.login?.accountId ?? null, identityError: polled.login?.identityError ?? null, ...attempt },
          ...(await readSettingsState(bridge, signal, payload?.library)) } };
        }
        if (endpoint === 'fishfm/logout') {
          let disconnected;
          try {
            const result = await bridge.request({ type: 'logout', provider, ...account, ...attempt }, { signal, abortable: true });
            disconnected = result.accountDisconnected;
          } catch (error) {
            disconnected = error.code === 'credential_cleanup_failed';
            throw error;
          } finally {
            // Core independently fences model results by account revision.
            if (disconnected) for (const purpose of ['discovery-filter', 'persona-summary', 'model-recommendations']) summaryService.current?.cancel?.(purpose);
          }
          return { ok: true, value: { login: null, imported: null, ...(await readSettingsState(bridge, signal, payload?.library)) } };
        }
        const source=['recent','liked','playlist'].includes(payload.source)?payload.source:null;
        const playlistId=source==='playlist' && /^\d{1,20}$/.test(String(payload.playlistId??''))?String(payload.playlistId):null;
        if(source==='playlist'&&!playlistId)throw Object.assign(new Error('请选择有效歌单。'),{code:'invalid_command'});
        const imported = await bridge.request({ type: 'import-platform', provider, limit: 300,source,playlistId,...account },
          { signal, abortable: true, timeoutMs: 75_000 });
        if(typeof summaryService.discoveryFilterRun==='function')setTimeout(()=>{void Promise.resolve(summaryService.discoveryFilterRun()).catch(()=>{});},0);
        return { ok: true, value: { login: { provider, status: 'authorized' }, imported: imported.import,
          attempts: imported.attempts ?? [], snapshot: imported.snapshot, ...(await readSettingsState(bridge, signal, payload?.library)) } };
      }
      let command;
      if (endpoint === 'fishfm/command') {
        if (!payload || !ALLOWED.has(payload.type)) {
          throw Object.assign(new Error('Unsupported settings command'), { code: 'invalid_command' });
        }
        command = { type: payload.type, value: payload.value, commandId: randomUUID(), ...account };
        if (command.type === 'setVolume' && payload.previousVolume !== undefined) command.previousVolume = payload.previousVolume;
        if (typeof payload.traceId === 'string' && /^[\w:.-]{1,100}$/.test(payload.traceId)
          && ['pause','resume','next','previous','seek','requestTrack','stopForToday'].includes(command.type)) command.traceId = payload.traceId;
        if (command.type === 'seek') { command.positionMs = payload.positionMs; command.playInstanceId = payload.playInstanceId; }
        if (command.type === 'requestTrack') {
          try { const t=payload.track; command.track = normalizeTrack({provider:t?.provider,providerTrackId:t?.providerTrackId,
            title:t?.title,artist:t?.artist,durationMs:t?.durationMs}); }
          catch { throw Object.assign(new Error('A valid platform track is required'), { code: 'invalid_command' }); }
        }
        if(command.type==='setTrackFeedback') {
          try { command.track=normalizeTrack({provider:payload.track?.provider,providerTrackId:payload.track?.providerTrackId}); }
          catch { throw Object.assign(new Error('反馈需要有效的平台歌曲。'),{code:'invalid_command'}); }
          command.playInstanceId=payload.playInstanceId;
        }
        if (command.type === 'setDiscoveryRate' && !Number.isFinite(command.value)) {
          throw Object.assign(new Error('Exploration rate must be finite'), { code: 'invalid_command' });
        }
        assertCommand(command);
      }
      await bridge.start();
      if (command) {
        const value = await bridge.command(command, { signal });
        if(['setTrackFeedback','resetTaste','resetLibrary','undoTasteReset','setRecommendationMode'].includes(command.type)) {
          const [insights,persona]=await Promise.all([bridge.request({type:'insights'},{signal,abortable:true}),bridge.request({type:'persona'},{signal,abortable:true})]);
          const library=await bridge.request(libraryRequest(payload?.library),{signal,abortable:true});
          return {ok:true,value:{...value,insights:insights.insights,persona:persona.persona,library:library.library}};
        }
        return { ok: true, value };
      }
      const value=await readSettingsState(bridge,signal,payload?.library);
      value.summaryModels=summaryService.current?.peekModels()??[];
      summaryService.current?.warm();
      value.features.personaSummary=Boolean(summaryService.current);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: { code: error.code ?? 'core_unavailable',
        message: safeText(error.message || '音乐服务未能完成操作，请刷新后重试。', 420),
        retryable: Boolean(error.retryable), details: safeImportDetails(error.details) } };
    }
  };
}

export function registerSettingsApi(ctx, bridge,summaryService) {
  const handler = createSettingsHandler(bridge,summaryService);
  // rc.2 reserves the shared /api interceptor for the host Gateway. Exact
  // Fetch routes coexist with it and use the same authenticated carrier in
  // both the Electron renderer and a Web profile.
  if (typeof ctx.connection.fetch?.register === 'function') {
    ctx.effect(() => {
      const disposers = [STATE_ENDPOINT, PROFILE_ENDPOINT, LIBRARY_ENDPOINT, LYRICS_ENDPOINT, EXPRESSION_ENDPOINT, NETWORK_PROXY_ENDPOINT, PLAYBACK_SOURCE_ENDPOINT, ...FEEDBACK_ENDPOINTS, 'fishfm/command', ...PLATFORM_ENDPOINTS,...PERSONA_ENDPOINTS].map(endpoint =>
        ctx.connection.fetch.register({
          path: `/api/${endpoint}`, methods: ['POST'], requestBody: 'buffered',
          async fetch(request) {
            if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
              return new Response('Expected application/json', { status: 415 });
            }
            let message;
            try { message = await request.json(); }
            catch { return new Response('Invalid JSON', { status: 400 }); }
            const valid = message?.type === 'client-request' && typeof message.rpcId === 'string' && message.method === endpoint;
            const result = valid ? await handler(endpoint, message.payload, request.signal)
              : { ok: false, error: { code: 'gateway/bad-request', message: 'Invalid FeiyuFM RPC envelope' } };
            return Response.json({ type: 'server-response', rpcId: typeof message?.rpcId === 'string' ? message.rpcId : 'invalid-request', result });
          },
        }));
      return () => disposers.forEach(dispose => dispose());
    }, 'fishfm: authenticated settings routes');
  } else {
    ctx.effect(() => ctx.connection.rpc.intercept('/api',
      endpoint => endpoint === LYRICS_ENDPOINT || endpoint === STATE_ENDPOINT || endpoint === PROFILE_ENDPOINT || endpoint === LIBRARY_ENDPOINT || endpoint === EXPRESSION_ENDPOINT || endpoint === NETWORK_PROXY_ENDPOINT || endpoint === PLAYBACK_SOURCE_ENDPOINT || FEEDBACK_ENDPOINTS.has(endpoint) || endpoint === 'fishfm/command' || PLATFORM_ENDPOINTS.has(endpoint)||PERSONA_ENDPOINTS.has(endpoint), handler));
  }
}
