#!/usr/bin/env node
// Acceptance audit: does every claim have evidence that still exists?
//
// The acceptance table claims a status per item, and those claims are only worth
// anything if the evidence behind them is real. Tests get renamed and deleted;
// evidence files get moved. This script holds the mapping from each acceptance
// item to its evidence and checks that every referenced file and named test is
// actually present, so a claim cannot quietly outlive its proof.
//
//   node scripts/audit-acceptance.mjs [--json]
//
// It checks presence and naming, not correctness: a passing test name is not a
// guarantee the behaviour is right, which is why each row also records what is
// still unverified in the plan.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const asJson = process.argv.includes('--json');

/**
 * What each acceptance item rests on. `status` mirrors the completion table in
 * docs/PROJECT_PLAN.md, and `unverified` is the honest remainder.
 */
const EVIDENCE = [
  {
    id: 'A01', claim: '两个平台分别完成登录、搜索和真实播放，切换账号时隔离播放和个人记录',
    status: 'not-passed',
    files: [
      'docs/spikes/P2-netease.md', 'docs/spikes/P4-P5-platforms.md',
      'test/providers.test.mjs', 'test/providers-qq.test.mjs', 'test/qq-source.test.mjs', 'docs/spikes/N8-qq-provider-implementation.md', 'test/login-flow.test.mjs',
      'test/playback.test.mjs', 'test/music-account.test.mjs',
      'test/netease-qr.test.mjs', 'docs/spikes/U6-qr-login-repair.md', 'docs/spikes/P3-real-loop.md', 'docs/releases/0.2.0.md',
    ],
    tests: [
      { file: 'test/providers.test.mjs', name: 'the NetEase adapter passes the shared provider contract' },
      { file: 'test/providers-qq.test.mjs', name: 'the QQ adapter passes the same shared contract checks as NetEase' },
      { file: 'test/music-account.test.mjs', name: 'one Core accepts one QR and keeps library, likes and history separate across same-platform account switches' },
    ],
    unverified: '网易云 P3 通过。QQ 0.2.0 实机已验扫码、导入、整曲播放和重启恢复，真实端搜索与同平台不同账号的个人记录隔离待现场验证',
  },
  {
    id: 'A02', claim: '可导入目标数量；数量不足、收藏/歌单降级和空结果均如实展示',
    status: 'offline-passed',
    files: ['docs/spikes/T1-environment.md', 'docs/spikes/P3-real-loop.md', 'docs/spikes/N4-environment-profile.md', 'test/taste.test.mjs', 'test/core-host.test.mjs', 'docs/releases/0.2.0.md'],
    tests: [
      { file: 'test/taste.test.mjs', name: 'an import records its real source, the requested and the imported counts' },
    ],
    unverified: '网易云三种来源与 QQ 导入已实测，QQ 多来源和自动降级的完整失败、空结果及权限轨迹待验',
  },
  {
    id: 'A03', claim: '两个开关四种组合、四个模式、暂停保持和到期约束符合第 3 节',
    status: 'offline-passed',
    files: ['test/core.test.mjs', 'test/ui-panel.test.mjs', 'docs/spikes/U2-panel.md'],
    tests: [
      { file: 'test/core.test.mjs', name: 'mode and switch combinations preserve explicit mute and pause' },
      { file: 'test/ui-panel.test.mjs', name: 'the four switch combinations are all named, and the mode is derived, not stored twice' },
    ],
    unverified: 'N23 实包四开关组合、四模式与暂停优先已验；到期约束完整现场覆盖仍缺',
  },
  {
    id: 'A04', claim: '用户点歌/下一首优先；禁播、暂停不会被自动事件覆盖',
    status: 'offline-passed',
    files: ['test/core.test.mjs', 'test/selection.test.mjs', 'docs/spikes/T2-selection.md', 'test/faults.test.mjs', 'docs/spikes/N21-playback-interruption-recovery.md', 'test/playability-filter.test.mjs',
      'test/playback-handoff.test.mjs', 'docs/spikes/R5-media-handoff.md'],
    tests: [
      { file: 'test/playback-handoff.test.mjs', name: 'pause during the old host stop releases both the old file and the claimed download' },
      { file: 'test/playback-handoff.test.mjs', name: 'next claims the replacement download after a seek changes the standby target' },
      { file: 'test/core.test.mjs', name: 'a late mute failure cannot stop a track after a newer sound command succeeded' },
      { file: 'test/core.test.mjs', name: 'late resolve cannot replace a newer user track or undo pause' },
      { file: 'test/faults.test.mjs', name: 'pause cancels an interruption recovery and a late resolve cannot resume audio' },
      { file: 'test/faults.test.mjs', name: 'a new user track supersedes an interruption recovery' },
      { file: 'test/playability-filter.test.mjs', name: 'a failed fallback refresh keeps the original track audible and its paused state in sync with the player' },
      { file: 'test/playability-filter.test.mjs', name: 'a failed fallback refresh cancels an in-flight resolve instead of letting it start after the error' },
      { file: 'test/playability-filter.test.mjs', name: 'a failed fallback refresh without a playing track settles paused and error without starting audio' },
    ],
    unverified: '真实慢请求与真实命令冲突未验；回退刷新失败后的状态同步只离线回归',
  },
  {
    id: 'A05', claim: '平台候选与 LLM 筛选边界、探索关闭、空候选和最近 50 次实际开始的硬性防重复有效；概率分流为旧兼容',
    status: 'offline-passed',
    files: ['test/selection.test.mjs', 'docs/spikes/T2-selection.md', 'test/discovery-cache.test.mjs', 'test/discovery-provider.test.mjs', 'docs/spikes/N2-netease-discovery.md', 'docs/spikes/N3-discovery-cache.md', 'test/recommendation-pipeline.test.mjs', 'docs/spikes/N22-platform-first-recommendations.md', 'test/repeat-policy.test.mjs', 'test/approved-pool.test.mjs', 'docs/spikes/N25-recent-playback-and-approved-pool.md', 'docs/spikes/assets/N25-repeat-policy-results.json', 'docs/spikes/N26-hard-repeat-window.md', 'docs/spikes/assets/N26-hard-repeat-window-results.json', 'test/playability-filter.test.mjs'],
    tests: [
      { file: 'test/recommendation-performance.test.mjs', name: 'pool hysteresis survives ticks between snapshots, including an expiring ban' },
      { file: 'test/recommendation-pipeline.test.mjs', name: 'reaching the refill target before idle autoplay consumes a song stops further model requests' },
      { file: 'test/recommendation-pipeline.test.mjs', name: 'a damaged filter can be replaced through the scheduler without losing the manual pause' },
      { file: 'test/transport.test.mjs', name: 'a host-owned store supports filter status when the provider facade has no store' },
      { file: 'test/review-context.test.mjs', name: 'rolled-back references cannot poison a later transaction with the same change count' },
      { file: 'test/selection.test.mjs', name: 'discovery rate 0 always stays familiar; 100 always tries discovery' }
      , { file: 'test/selection.test.mjs', name: 'an empty discovery pool falls back to familiar and records that no exploration happened' }
      , { file: 'test/selection.test.mjs', name: 'repeat penalty grows with the number of recent plays' },
      { file: 'test/recommendation-pipeline.test.mjs', name: 'reference songs flow through NetEase recall, LLM picks and local playback without generated-title lookup' },
      { file: 'test/recommendation-pipeline.test.mjs', name: 'a model cannot introduce a song that NetEase did not return' },
      { file: 'test/repeat-policy.test.mjs', name: '100 candidates over 200 actual starts never repeat inside the last 50 instances' },
      { file: 'test/approved-pool.test.mjs', name: 'only 100 valid approvals are retained and oldest approvals are evicted' },
      { file: 'test/repeat-policy.test.mjs', name: 'all 50 started tracks stay blocked until a new actual start moves the oldest out' },
      { file: 'test/recommendation-pipeline.test.mjs', name: 'filtered autoplay waits at the hard window and resumes only after a fresh approved batch' },
      { file: 'test/playability-filter.test.mjs', name: 'no model + exhausted input library: manual next plays a pre-checked platform discovery track while filtered autoplay still refuses to fall back' },
      { file: 'test/playability-filter.test.mjs', name: 'an empty discovery cache triggers exactly one bounded refresh on manual next and then plays a playable discovery track' },
      { file: 'test/playability-filter.test.mjs', name: 'pausing during the fallback discovery refresh cancels it immediately and keeps the user pause' },
      { file: 'test/playability-filter.test.mjs', name: 'low playability rotates at most three distinct seed sets without exceeding the batch cap' },
    ],
    unverified: 'N26 已验硬窗口与隔离原生播放，0.2.0 已验 QQ 受限曲跳过及一次模型选曲。双平台自动补曲供给与长期推荐体验待验',
  },
  {
    id: 'A06', claim: '用户环境与 Agent 偏好分离，重启后保留；Session 不覆盖长期偏好',
    status: 'offline-passed',
    files: ['test/taste.test.mjs', 'test/sessions.test.mjs', 'test/migration.test.mjs', 'docs/spikes/T1-environment.md', 'docs/spikes/N24-dsh-background-acceptance.md', 'docs/spikes/assets/N24-dsh-background-results.json'],
    tests: [
      { file: 'test/sessions.test.mjs', name: 'a transient session precipitates less, and its influence is capped' }
      , { file: 'test/taste.test.mjs', name: 'a restart keeps the same personality instead of reshuffling it' },
    ],
    unverified: 'N1 与 N24 已验成长来源/重启和真实短会话减权；平台组合及长期差异未验',
  },
  {
    id: 'A07', claim: 'DSH 主面板（含电台设置标签页）与 shell.overlay 悬浮窗共用 Core；显示状态同步，隐藏/页面切换不停止播放',
    status: 'partial',
    files: ['test/ui-bridge.test.mjs', 'test/ui-ipc.test.mjs', 'test/ui-panel.test.mjs', 'test/dsh-client.test.mjs', 'test/dsh-settings.test.mjs', 'test/client-assets.test.mjs', 'docs/spikes/U3-dsh-settings.md', 'docs/spikes/U4-quick-login.md', 'docs/spikes/U5-official-desktop.md', 'docs/spikes/U7-phl-ui-motion.md', 'test/ui-presentation.test.mjs', 'docs/spikes/U28-ui-refresh.md', 'scripts/probes/ui-refresh.mjs'],
    tests: [
      { file: 'test/dsh-client.test.mjs', name: 'client contributes native sidebar and main seats; controls send Core commands' },
      { file: 'test/dsh-client.test.mjs', name: 'record hover and expansion share transport, modes and a direct link to settings' },
      { file: 'test/dsh-client.test.mjs', name: 'an expired import refreshes the account card and exposes the re-login state' },
      { file: 'test/dsh-client.test.mjs', name: 'record visibility and free placement survive a renderer remount' },
      { file: 'test/dsh-client.test.mjs', name: 'resetting a legacy position never resurrects the old edge or changes visibility' },
      { file: 'test/dsh-client.test.mjs', name: 'hidden overlays do not keep polling and visibility restores the active subscription once' },
      { file: 'test/dsh-client.test.mjs', name: 'steady polls keep the accepted page until another writer changes metadata or library membership' },
      { file: 'test/dsh-client.test.mjs', name: 'an invalidated library cannot start a removed song while reloading or after failure' },
      { file: 'test/dsh-client.test.mjs', name: 'resubscribing waits for validation before starting from a library cleared while hidden' },
      { file: 'test/dsh-client.test.mjs', name: 'resubscribing reuses a stable page and never blocks pause during validation' },
      { file: 'test/dsh-client.test.mjs', name: 'a poll during a slow search invalidates a cleared library before the old page arrives' },
      { file: 'test/ui-presentation.test.mjs', name: 'a hidden tab counts time since profile receipt toward legacy picking limits despite clock skew' },
      { file: 'test/dsh-client.test.mjs', name: 'switching accounts resets feedback filters and ignores a late clear failure' },
      { file: 'test/dsh-client.test.mjs', name: 'the approved pool mounts only visible picks and resets expansion on account change' },
      { file: 'test/dsh-settings.test.mjs', name: 'minimal polls revalidate the library without delaying playback or duplicating an independent read' },
      { file: 'test/dsh-client.test.mjs', name: 'record drag distinguishes taps, suppresses the release click and discards cancelled movement' },
      { file: 'test/ui-presentation.test.mjs', name: 'record and controls fit the safe surface on resize, at corners and in narrow windows' },
      { file: 'test/dsh-settings.test.mjs', name: 'settings RPC persists changes through Core restart and preserves pause' },
      { file: 'test/ui-presentation.test.mjs', name: 'a missing next candidate is shown as a shortage, never as a pause or playback failure' },
    ],
    unverified: 'U7 深色/窄窗口/键盘/动效浏览器验证与真实 DSH 搜索已验；完整真实宿主键盘与长期播放覆盖仍待验',
  },
  {
    id: 'A08', claim: '多 Session 不抢占播放；插件退出停止音乐，DSH 正常工作',
    status: 'partial',
    files: ['test/playback-macos.test.mjs', 'docs/spikes/MACOS_PORT.md', 'test/sessions.test.mjs', 'test/dsh-adapter.test.mjs', 'test/plugin-bundle.test.mjs', 'docs/spikes/A08-sessions.md', 'test/runtime-evidence.test.mjs', 'docs/spikes/N24-dsh-background-acceptance.md', 'docs/spikes/assets/N24-dsh-background-results.json'],
    tests: [
      { file: 'test/sessions.test.mjs', name: 'two concurrent sessions do not let the inactive one start music' },
      { file: 'test/dsh-adapter.test.mjs', name: 'stopping the bridge stops the core process, which is what unload does' },
      { file: 'test/runtime-evidence.test.mjs', name: 'a successful close persists its final state and is immediately read as closed' },
    ],
    unverified: 'N24 隔离 Web 已验真实并发、session.id、停用清理与重启；macOS 隔离 Web 已验停用与重启，日常 Desktop 多会话与真实平台组合未验',
  },
  {
    id: 'A09', claim: '逐曲零模型请求；计划内低频调用受各自门控和共享预算约束并入账，不持续注入音乐状态',
    status: 'partial',
    files: ['src/runtime/recorder.mjs', 'scripts/soak.mjs', 'test/recorder.test.mjs', 'docs/spikes/R2-soak.md', 'docs/spikes/R2-two-hour-playback-20261030.md', 'src/runtime/evidence.mjs', 'scripts/observe-runtime.mjs', 'docs/spikes/N0-runtime-evidence.md', 'scripts/verify-dsh-integration.mjs', 'docs/spikes/N24-dsh-background-acceptance.md', 'docs/spikes/assets/N24-dsh-background-results.json'],
    tests: [
      { file: 'test/recorder.test.mjs', name: 'the recorder counts requests by kind and proves a zero model count' },
      { file: 'test/dsh-adapter.test.mjs', name: 'translates only the allowlisted session events' },
    ],
    unverified: 'N24 已验隔离真实启停对照、逐曲零请求及显式总结归因；默认 filtered 平台补批/自动调用组合与供应商内部重试未覆盖；两小时播放已由用户完成，本次请求计数未知',
  },
  {
    id: 'A10', claim: '静音、暂停、播放失败、进程重启不会伪增听歌次数或偏好',
    status: 'offline-passed',
    files: ['test/faults.test.mjs', 'test/growth.test.mjs', 'test/core.test.mjs', 'docs/spikes/R1-faults.md', 'test/autonomous-accounting.test.mjs', 'docs/spikes/N1-autonomous-accounting.md', 'docs/spikes/N24-dsh-background-acceptance.md', 'docs/spikes/assets/N24-dsh-background-results.json'],
    tests: [
      { file: 'test/faults.test.mjs', name: 'a login that expired mid-session stops music honestly instead of pretending' },
      { file: 'test/faults.test.mjs', name: 'a failed recovery load records the already heard segment exactly once' },
      { file: 'test/growth.test.mjs', name: 'a pause, a failure, a short listen and a user pick change nothing' },
    ],
    unverified: '真实进程重启的长时间行为未验',
  },
];

/** Check maintained project docs; do not walk dependencies or local runtime data. */
function documentationFiles(directory) {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', '.git', '.tmp', 'dist', 'build', 'coverage'].includes(entry.name)) return [];
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? documentationFiles(path) : entry.name.endsWith('.md') ? [path] : [];
  });
}
const DOC_LINKS_FROM = ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md',
  ...['docs', 'scripts', 'prototypes', 'spikes', 'assets/readme'].flatMap(documentationFiles)];

const testNames = new Map();
for (const file of readdirSync(join(root, 'test'))) {
  if (!file.endsWith('.test.mjs')) continue;
  const relative = `test/${file}`;
  const body = readFileSync(join(root, relative), 'utf8');
  const names = new Set();
  // Matches both test('name', …) and test("name", …).
  for (const match of body.matchAll(/^test\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm)) {
    names.add(match[2].replace(/\\'/g, "'").replace(/\\"/g, '"'));
  }
  testNames.set(relative, names);
}

const problems = [];
const rows = [];

for (const item of EVIDENCE) {
  const missingFiles = item.files.filter((file) => !existsSync(join(root, file)));
  const missingTests = [];
  for (const reference of item.tests) {
    const names = testNames.get(reference.file);
    if (!names) {
      missingTests.push(`${reference.file} (no such test file)`);
      continue;
    }
    // Allow a prefix match so a test can gain detail in its title without the
    // audit failing for a wording change.
    const found = [...names].some((name) => name === reference.name || name.startsWith(reference.name));
    if (!found) missingTests.push(`${reference.file} :: ${reference.name}`);
  }

  const ok = missingFiles.length === 0 && missingTests.length === 0;
  rows.push({ id: item.id, status: item.status, ok, missingFiles, missingTests, unverified: item.unverified });
  if (!ok) {
    problems.push({ id: item.id, missingFiles, missingTests });
  }
}

// Every acceptance item in the product spec must appear in this audit, or the
// audit itself becomes the weak link.
const spec = readFileSync(join(root, 'docs', 'MVP.md'), 'utf8');
const declared = [...spec.matchAll(/^\| (A\d{2}) \|/gm)].map((match) => match[1]);
const audited = EVIDENCE.map((item) => item.id);
const undocumented = declared.filter((id) => !audited.includes(id));
const invented = audited.filter((id) => !declared.includes(id));

// Doc links must resolve, so the evidence is reachable from the docs.
const brokenLinks = [];
for (const document of DOC_LINKS_FROM) {
  const path = join(root, document);
  if (!existsSync(path)) { brokenLinks.push(`${document} (missing document)`); continue; }
  const body = readFileSync(path, 'utf8');
  const base = document.includes('/') ? document.slice(0, document.lastIndexOf('/')) : '';
  for (const match of body.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    const target = match[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // external or a custom scheme such as chatgpt-conversation://
    const resolved = resolve(root, base, target);
    if (!existsSync(resolved)) brokenLinks.push(`${document} -> ${target}`);
  }
}

if (asJson) {
  console.log(JSON.stringify({ rows, problems, undocumented, invented, brokenLinks, documentsChecked: DOC_LINKS_FROM.length }, null, 2));
} else {
  console.log('Acceptance audit — does every claim still have its evidence?');
  console.log('');
  for (const row of rows) {
    const label = { 'offline-passed': '离线通过', 'partial': '部分通过', 'not-passed': '未通过' }[row.status] ?? row.status;
    console.log(`${row.ok ? 'OK  ' : 'MISS'}  ${row.id}  ${label.padEnd(6)}  ${row.ok ? `${row.missingFiles.length + row.missingTests.length} problems` : ''}`);
    if (!row.ok) {
      for (const file of row.missingFiles) console.log(`        missing file: ${file}`);
      for (const test of row.missingTests) console.log(`        missing test: ${test}`);
    }
    console.log(`        still unverified: ${row.unverified}`);
  }
  console.log('');
  console.log(`acceptance items in the spec: ${declared.length}; audited: ${audited.length}`);
  if (undocumented.length) console.log(`  NOT audited: ${undocumented.join(', ')}`);
  if (invented.length) console.log(`  audited but not in the spec: ${invented.join(', ')}`);
  console.log(`documents checked: ${DOC_LINKS_FROM.length}; broken document links: ${brokenLinks.length}`);
  for (const link of brokenLinks) console.log(`  ${link}`);
  console.log('');
  const passed = rows.filter((row) => row.ok).length;
  console.log(`RESULT: ${passed}/${rows.length} acceptance items have all their evidence present`);
}

process.exit(problems.length === 0 && undocumented.length === 0 && invented.length === 0 && brokenLinks.length === 0 ? 0 : 1);
