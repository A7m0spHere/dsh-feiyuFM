import {playbackSourceView} from './playback-source.mjs';
import {createHash} from 'node:crypto';
import {trackId} from './contracts.mjs';

export const SUPPLY_POLICY=Object.freeze({lowWater:12,target:24,refreshMs:60_000,retryMs:60_000,reviewTtlMs:6*60*60_000,reviewCapacity:400});
export const REVIEW_KEY='discovery_reviews_v1';

// Refresh timestamps and batch IDs do not change a song's review. Explicit
// feedback, references, exploration preferences and model changes do.
const lastReview = new WeakMap();
export function reviewContext(store, snapshot = store?.getCoreState(), source = playbackSourceView(store)) {
  const facts = {
    feedback: store?.getSetting('feedback_revision_v1', 0),
    reset: store?.getSetting('preference_reset_v1', null)?.id,
    source,
    references: undefined, // Reserve the original JSON key order for existing review hashes.
    route: store?.getSetting('recommendation_route_v1', null),
    discovery: snapshot?.settings?.discovery,
    rate: snapshot?.settings?.discoveryRate,
  };
  const revision = store?.referenceRevision?.();
  const key = revision == null ? null : JSON.stringify([revision, facts]);
  const cached = lastReview.get(store);
  if (cached && cached.key === key) return cached.digest;
  facts.references = store?.listEnvironment({ provider: source.provider, limit: 100000 }).map(row => row.track_key);
  const digest = createHash('sha256').update(JSON.stringify(facts)).digest('hex');
  // A rollback can reuse this revision for different tracks. Never publish
  // an uncommitted digest; a matching committed one remains safe to read.
  if (key !== null && !store.db.isTransaction) lastReview.set(store, { key, digest });
  return digest;
}
export function reviewedKeys(store,owner,now,context=reviewContext(store)){
 const saved=store?.getSetting(REVIEW_KEY,null);
 return new Set(saved?.owner===owner&&saved.context===context&&Array.isArray(saved.entries)
  ?saved.entries.filter(e=>typeof e.key==='string'&&e.expiresAt>now).map(e=>e.key):[]);
}
// Called inside the successful completion transaction, including an empty pick.
// Failed, cancelled, stale and rolled-back calls never mark candidates reviewed.
export function recordCandidateReviews(store,facts,now){
 if(!facts?.candidateOwner||!facts.reviewContext)return;
 const saved=store.getSetting(REVIEW_KEY,null);
 const entries=new Map(saved?.owner===facts.candidateOwner&&saved.context===facts.reviewContext&&Array.isArray(saved.entries)
  ?saved.entries.filter(e=>e.expiresAt>now).map(e=>[e.key,e]):[]);
 for(const track of facts.localCandidates??[]){
  const expiresAt=Math.min(track.discovery?.expiresAt??now+SUPPLY_POLICY.reviewTtlMs,now+SUPPLY_POLICY.reviewTtlMs);
  if(expiresAt>now)entries.set(trackId(track),{key:trackId(track),reviewedAt:now,expiresAt});
 }
 store.setSetting(REVIEW_KEY,{version:1,owner:facts.candidateOwner,context:facts.reviewContext,
  entries:[...entries.values()].sort((a,b)=>a.reviewedAt-b.reviewedAt).slice(-SUPPLY_POLICY.reviewCapacity)});
}
