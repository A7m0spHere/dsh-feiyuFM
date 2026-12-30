// Compiles the small native helper once and keeps it in DSH's private data
// directory. The helper source ships with the plugin; generated binaries and
// Keychain records never live in the repository or npm package cache.
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawnSync } from 'node:child_process';

const SOURCE = fileURLToPath(new URL('../playback/host/fishfm-macos-host.swift', import.meta.url));

function dshHome(env = process.env) {
  let value = env.DSH_HOME?.trim() || join(homedir(), '.dsh');
  if (value === '~') value = homedir();
  else if (/^~[\\/]/.test(value)) value = join(homedir(), value.slice(2));
  return resolve(value);
}

function prepareHelper({
  env = process.env,
  platform = process.platform,
  source = SOURCE,
  cacheDirectory = join(dshHome(env), 'fishfm', 'hosts'),
  swiftc = env.FISHFM_SWIFTC || '/usr/bin/swiftc',
} = {}) {
  if (platform !== 'darwin') throw new Error(`The FeiyuFM native helper is macOS-only (got ${platform})`);
  const sourceBytes = readFileSync(source);
  const digest = createHash('sha256').update(sourceBytes).update(process.arch).digest('hex').slice(0, 20);
  mkdirSync(cacheDirectory, { recursive: true, mode: 0o700 });
  chmodSync(cacheDirectory, 0o700);
  const binary = join(cacheDirectory, `fishfm-macos-${process.arch}-${digest}`);
  if (existsSync(binary)) return { binary };

  const temporary = `${binary}.${process.pid}.${randomUUID()}.tmp`;
  const args = [
    '-swift-version', '5', '-parse-as-library', '-O', source, '-o', temporary,
  ];
  return { binary, temporary, swiftc, args };
}

const compileOptions = { encoding: 'utf8', timeout: 120_000, maxBuffer: 2 * 1024 * 1024 };

function finishBuild({ binary, temporary }, result) {
  if (result.error || result.status !== 0) {
    try { unlinkSync(temporary); } catch { /* no temporary output was created */ }
    const detail = (result.stderr || result.error?.message || `swiftc exited ${result.status}`).trim().split('\n').slice(-5).join('\n');
    throw new Error(`Could not build the FeiyuFM macOS helper. Install Xcode Command Line Tools and retry. ${detail}`);
  }
  try {
    chmodSync(temporary, 0o700);
    renameSync(temporary, binary);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* preserve the original filesystem error */ }
    throw error;
  }
  return binary;
}

// Keychain calls have a synchronous contract. Playback must keep the Core
// responsive to pause and shutdown while swiftc builds a cold cache.
export function ensureMacHelper({ compile = spawnSync, ...options } = {}) {
  const build = prepareHelper(options);
  if (!build.temporary) return build.binary;
  return finishBuild(build, compile(build.swiftc, build.args, compileOptions));
}

export async function preparePlaybackHelper({ env, signal, timeout } = {}) {
  signal?.throwIfAborted();
  const build = prepareHelper({ env });
  if (!build.temporary) return build.binary;
  const result = await new Promise(resolve => {
    execFile(build.swiftc, build.args, { ...compileOptions, env, signal, timeout: timeout ?? compileOptions.timeout },
      (error, _stdout, stderr) => resolve({ error, stderr, status: error ? 1 : 0 }));
  });
  return finishBuild(build, result);
}

export function macHelperSourcePath() { return SOURCE; }
