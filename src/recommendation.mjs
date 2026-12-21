// Bounded, local seed choice. Platform relationships remain evidence, not genre guesses.
import {trackId} from './contracts.mjs';
import {environmentWeight} from './environment.mjs';
import {FEEDBACK_WEIGHT} from './feedback.mjs';
import {sharedTrackGraphCache,artistKeys} from './track-graph.mjs';
export {artistKeys};
export function selectRecommendationSeeds({store,provider='netease',limit=3,now=Date.now(),graph=null,offset=0}={}) {
  if(!store)return[];
  // 图中心度：边多的种子能从 simi_song 引回一整簇相关候选，而不是单曲的孤例。
  const graphInstance=graph??sharedTrackGraphCache(store).get();
  const centrality=key=>graphInstance.maxDegree>0?graphInstance.degree(key)/graphInstance.maxDegree:0;
  const banned=new Set(store.activeConstraints(now).filter(r=>r.kind==='ban_track').map(r=>r.track_key));
  const tracks = store.familiarTracks(provider, { limitPerProvider: true });
  const unavailable = store.unavailableKeys(now);
  const feedback = store.feedbackScores();
  const sources = store.environmentSourcesByTrack();
  const preferences = new Map(store.listPreferences({ targetType: 'track', limit: -1 })
    .map(row => [row.target_key, row.affinity]));
  const ranked = [];
  for (const track of tracks) {
    const key = trackId(track);
    const vote = feedback.get(key);
    if (banned.has(key) || vote === -1 || unavailable.has(key)) continue;
    const preference = preferences.get(key) ?? 0.5;
    const weight = environmentWeight(sources.get(key) ?? [], now);
    const score = preference * 0.8 + Math.min(1, weight / 1.65) * 0.2
      + (vote === 1 ? FEEDBACK_WEIGHT.liked : 0) + 0.15 * centrality(key);
    ranked.push({ track, key, score });
  }
  ranked.sort((a,b)=>b.score-a.score||(a.key<b.key?-1:1));
  const start=ranked.length?Math.max(0,Math.floor(offset))%ranked.length:0;
  const rotated=[...ranked.slice(start),...ranked.slice(0,start)];
  const chosen=[],used=new Set();
  for(const item of rotated) {
    const keys=artistKeys(item.track);if(keys.some(k=>used.has(k)))continue;
    chosen.push(item.track);keys.forEach(k=>used.add(k));if(chosen.length>=Math.min(3,limit))return chosen;
  }
  for(const item of rotated) {
    if(chosen.some(t=>trackId(t)===item.key))continue;
    if(chosen.filter(t=>artistKeys(t).some(k=>artistKeys(item.track).includes(k))).length>=2)continue;
    chosen.push(item.track);if(chosen.length>=Math.min(3,limit))break;
  }
  return chosen;
}
