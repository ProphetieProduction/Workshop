'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { fileURLToPath } = require('node:url');
const product = require('./product');
const userSettings = require('./user-settings');
const channels = require('./channels');

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9a-z.-]+))?$/i.exec(String(v || '').trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.').map(p => (/^\d+$/.test(p) ? Number(p) : p)) : []
  };
}

function compareVersions(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return String(a).localeCompare(String(b));
  for (const k of ['major', 'minor', 'patch']) {
    if (pa[k] !== pb[k]) return pa[k] - pb[k];
  }
  if (!pa.pre.length && pb.pre.length) return 1;
  if (pa.pre.length && !pb.pre.length) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    if (i >= pa.pre.length) return -1;
    if (i >= pb.pre.length) return 1;
    const x = pa.pre[i], y = pb.pre[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

function epochOfVersion(v, explicitEpoch) {
  if (Number.isInteger(explicitEpoch) && explicitEpoch >= 1) return explicitEpoch;
  // Legacy 1.0.0-beta.N numbering (epoch 1) is superseded by the unified 0.1.0+ numbering (epoch 2).
  if (/^v?1\.0\.0-beta\.\d+$/i.test(String(v || "").trim())) return 1;
  return product.epoch || 2;
}

function isNewerVersion(latest, current, { latestEpoch, currentEpoch } = {}) {
  const le = epochOfVersion(latest, latestEpoch);
  const ce = epochOfVersion(current, currentEpoch);
  if (le !== ce) return le > ce;
  return compareVersions(latest, current) > 0;
}

function verifySignature(manifestBytes, sigBase64, publicKeyBase64) {
  if (!publicKeyBase64) return false;
  const raw = Buffer.from(publicKeyBase64, "base64");
  if (raw.length !== 32) throw new Error("Invalid Ed25519 public key pin");
  const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const key = crypto.createPublicKey({ key: Buffer.concat([spkiPrefix, raw]), format: "der", type: "spki" });
  const sig = Buffer.from(String(sigBase64 || "").trim(), "base64");
  return sig.length === 64 && crypto.verify(null, Buffer.from(manifestBytes), key, sig);
}
function manifestUrl(env = process.env, channel) {
  const saved = userSettings.load(env);
  if (env.PROPHECY_UPDATE_URL) return env.PROPHECY_UPDATE_URL;
  if (saved.updateUrl) return saved.updateUrl;
  const ch = channel || channels.activeChannel({ env });
  const urls = channels.feedUrls(ch);
  return urls[0] || product.defaultUpdateManifestUrl;
}

async function fetchJson(url) {
  if (url.startsWith('file://')) {
    return JSON.parse(fs.readFileSync(fileURLToPath(url), 'utf8'));
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'follow' });
  if (!response.ok) throw new Error('Update server returned HTTP ' + response.status);
  return await response.json();
}

function validateManifest(data) {
  if (!data || typeof data !== 'object') throw new Error('Invalid update manifest.');
  if (typeof data.version !== 'string' || !parseVersion(data.version)) throw new Error('Invalid manifest version.');
  if (!data.package || typeof data.package.url !== 'string' || !/^[a-f0-9]{64}$/i.test(data.package.sha256 || '')) {
    throw new Error('Update manifest is missing package URL or SHA-256 checksum.');
  }
  return data;
}

function isSignedFeed(url) {
  return /^https:\/\/prophetieproduction\.com\/api\/v1\/updates\/(public|studio)\.json$/.test(url);
}

async function fetchBytes(url, max) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error('Update server returned HTTP ' + response.status);
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length > max) throw new Error('Update feed too large.');
  return buf;
}

// Signed feed: verify the detached Ed25519 signature over the exact bytes with the pinned key,
// before parsing. Never fall back to an unsigned feed.
async function fetchSignedManifest(url, channel) {
  const [bytes, sig] = await Promise.all([fetchBytes(url, 32768), fetchBytes(url + '.sig', 128)]);
  if (!verifySignature(bytes, sig.toString('utf8'), product.updatePin)) throw new Error('Invalid update signature.');
  const manifest = validateManifest(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  if (manifest.channel !== channel) throw new Error('Update feed is for another channel.');
  const p = manifest.package;
  if (p.url !== 'https://prophetieproduction.com/api/v1/updates/' + p.sha256.toLowerCase() + '.zip') throw new Error('Unexpected update package URL.');
  return manifest;
}

async function checkForUpdates({ currentVersion = product.version, currentEpoch, channel = channels.activeChannel(), url, env = process.env } = {}) {
  const candidates = url ? [url] : (env.PROPHECY_UPDATE_URL || userSettings.load(env).updateUrl ? [manifestUrl(env, channel)] : channels.feedUrls(channel));
  let manifest = null, lastErr = null, usedUrl = candidates[0];
  for (const candidate of candidates) {
    try {
      manifest = isSignedFeed(candidate) ? await fetchSignedManifest(candidate, channel) : validateManifest(await fetchJson(candidate));
      usedUrl = candidate;
      break;
    } catch (e) { lastErr = e; }
  }
  if (!manifest) throw lastErr || new Error('No update feed available for channel ' + channel);
  const updateAvailable = isNewerVersion(manifest.version, currentVersion, { latestEpoch: manifest.epoch, currentEpoch });
  return {
    channel,
    feedUrl: usedUrl,
    currentVersion,
    latestVersion: manifest.version,
    updateAvailable,
    notes: manifest.notes || (manifest.notesByLanguage && manifest.notesByLanguage.en) || '',
    releasedAt: manifest.releasedAt || '',
    manifest
  };
}
function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function downloadAndVerify(manifest, destDir) {
  validateManifest(manifest);
  fs.mkdirSync(destDir, { recursive: true });
  const zipPath = path.join(destDir, 'package-' + manifest.version.replace(/[^a-z0-9.-]/gi, '_') + '.zip');
  const pkgUrl = manifest.package.url;
  if (pkgUrl.startsWith('file://')) {
    fs.copyFileSync(fileURLToPath(pkgUrl), zipPath);
  } else {
    const response = await fetch(pkgUrl, { signal: AbortSignal.timeout(120000), redirect: 'follow' });
    if (!response.ok) throw new Error('Download failed with HTTP ' + response.status);
    const buf = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(zipPath, buf);
  }
  const actual = (await sha256File(zipPath)).toLowerCase();
  const expected = manifest.package.sha256.toLowerCase();
  if (actual !== expected) {
    try { fs.unlinkSync(zipPath); } catch {}
    throw new Error('Checksum mismatch: expected ' + expected.slice(0, 12) + ', got ' + actual.slice(0, 12));
  }
  return { zipPath, sha256: actual };
}

function extractZip(zipPath, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFileSync(fs.existsSync(psExe) ? psExe : 'powershell.exe', [
      '-NoProfile', '-Command',
      'Expand-Archive -LiteralPath $env:PE_ZIP -DestinationPath $env:PE_DEST -Force'
    ], {
      windowsHide: true,
      env: { ...process.env, PE_ZIP: zipPath, PE_DEST: destDir },
      timeout: 120000
    });
  } else {
    execFileSync('unzip', ['-q', zipPath, '-d', destDir], { timeout: 120000 });
  }
  // Support zip containing either app/... or Launcher/... directly
  const nested = path.join(destDir, 'app');
  const appDir = fs.existsSync(path.join(nested, 'Launcher', 'index.js')) ? nested : destDir;
  if (!fs.existsSync(path.join(appDir, 'Launcher', 'index.js'))) {
    throw new Error('Extracted update package is missing Launcher/index.js');
  }
  return appDir;
}

function readRollbackNotice(env = process.env) {
  const file = path.join(product.userDataDir(env), 'rollback.json');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function clearRollbackNotice(env = process.env) {
  const file = path.join(product.userDataDir(env), 'rollback.json');
  try { fs.unlinkSync(file); } catch {}
}

// Standalone swap-and-rollback worker script. Runs outside app/ so Windows never
// blocks renaming app/ -> previous/ due to a locked node.exe.
const SWAP_WORKER_SOURCE = `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function waitExit(pid, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end && isAlive(pid)) await sleep(150);
}

async function renameWithRetry(src, dst, retries = 30) {
  for (let i = 0; i < retries; i++) {
    try { fs.renameSync(src, dst); return; }
    catch (e) { if (i === retries - 1) throw e; await sleep(250); }
  }
}

async function healthCheck(port, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/installation', { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

function launchApp(appDir) {
  const bundledNode = path.join(appDir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  const exe = fs.existsSync(bundledNode) ? bundledNode : process.execPath;
  const entry = path.join(appDir, 'Launcher', 'index.js');
  const args = [entry, '--ui'];
  if (cfg.noOpen) args.push('--no-open');
  const env = { ...process.env };
  if (cfg.port) env.PROPHECY_LAUNCHER_PORT = String(cfg.port);
  if (cfg.userDataDir) env.PROPHECY_USER_DATA = cfg.userDataDir;
  const child = spawn(exe, args, {
    cwd: path.join(appDir, 'Launcher'),
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
    env
  });
  child.unref();
  return child;
}

(async () => {
  await waitExit(cfg.oldPid, 10000);
  const appDir = path.join(cfg.installDir, 'app');
  const prevDir = path.join(cfg.installDir, 'previous');
  const oldPrev = path.join(cfg.installDir, 'previous.old');
  const failedDir = path.join(cfg.installDir, 'failed-' + Date.now());

  if (fs.existsSync(oldPrev)) fs.rmSync(oldPrev, { recursive: true, force: true });
  if (fs.existsSync(prevDir)) await renameWithRetry(prevDir, oldPrev);
  if (fs.existsSync(appDir)) await renameWithRetry(appDir, prevDir);

  try {
    await renameWithRetry(cfg.stagedAppDir, appDir);
  } catch (e) {
    // Restore previous immediately if staging move fails
    if (!fs.existsSync(appDir) && fs.existsSync(prevDir)) await renameWithRetry(prevDir, appDir);
    throw e;
  }

  const child = launchApp(appDir);
  const healthy = await healthCheck(cfg.port, cfg.healthTimeoutMs || 15000);
  if (healthy) {
    if (fs.existsSync(oldPrev)) fs.rmSync(oldPrev, { recursive: true, force: true });
    if (cfg.stagingRoot && fs.existsSync(cfg.stagingRoot)) {
      fs.rmSync(cfg.stagingRoot, { recursive: true, force: true });
    }
    if (cfg.statusFile) {
      fs.writeFileSync(cfg.statusFile, JSON.stringify({ ok: true, version: cfg.targetVersion, at: new Date().toISOString() }, null, 2));
    }
    process.exit(0);
  }

  // New version did not start cleanly -> automatic rollback!
  try { process.kill(child.pid); } catch {}
  await waitExit(child.pid, 5000);
  if (fs.existsSync(appDir)) await renameWithRetry(appDir, failedDir);
  if (fs.existsSync(prevDir)) await renameWithRetry(prevDir, appDir);
  if (cfg.userDataDir) {
    fs.mkdirSync(cfg.userDataDir, { recursive: true });
    fs.writeFileSync(path.join(cfg.userDataDir, 'rollback.json'), JSON.stringify({
      rolledBackFrom: cfg.targetVersion,
      restoredVersion: cfg.previousVersion,
      at: new Date().toISOString(),
      reason: 'The new version did not respond within ' + ((cfg.healthTimeoutMs || 15000) / 1000) + ' seconds.'
    }, null, 2));
  }
  launchApp(appDir);
  await healthCheck(cfg.port, 10000);
  if (cfg.statusFile) {
    fs.writeFileSync(cfg.statusFile, JSON.stringify({ ok: false, rolledBack: true, restoredVersion: cfg.previousVersion, at: new Date().toISOString() }, null, 2));
  }
  process.exit(0);
})().catch(err => {
  if (cfg.statusFile) {
    try { fs.writeFileSync(cfg.statusFile, JSON.stringify({ ok: false, error: err.message }, null, 2)); } catch {}
  }
  process.exit(1);
});
`;

function spawnSwapWorker({ installDir, stagedAppDir, stagingRoot, targetVersion, previousVersion, oldPid, port, userDataDir, noOpen = false, healthTimeoutMs = 15000, statusFile }) {
  const workDir = path.join(userDataDir, 'updates');
  fs.mkdirSync(workDir, { recursive: true });
  const workerPath = path.join(workDir, 'swap-worker.js');
  const cfgPath = path.join(workDir, 'swap-config.json');
  fs.writeFileSync(workerPath, SWAP_WORKER_SOURCE, 'utf8');
  fs.writeFileSync(cfgPath, JSON.stringify({
    installDir, stagedAppDir, stagingRoot, targetVersion, previousVersion,
    oldPid, port, userDataDir, noOpen, healthTimeoutMs, statusFile
  }, null, 2), 'utf8');

  // Run worker using the staged node.exe (or a temp copy of current node.exe) so app/ is unlocked!
  const stagedNode = path.join(stagedAppDir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  let workerNode = fs.existsSync(stagedNode) ? stagedNode : process.execPath;
  if (workerNode.toLowerCase().startsWith(path.join(installDir, 'app').toLowerCase())) {
    const tempNode = path.join(workDir, process.platform === 'win32' ? 'node-worker.exe' : 'node-worker');
    fs.copyFileSync(workerNode, tempNode);
    workerNode = tempNode;
  }

  const child = spawn(workerNode, [workerPath, cfgPath], {
    cwd: workDir,
    detached: true,
    windowsHide: true,
    stdio: 'ignore'
  });
  child.unref();
  return child;
}

module.exports = {
  parseVersion,
  compareVersions,
  epochOfVersion,
  isNewerVersion,
  verifySignature,
  manifestUrl,
  checkForUpdates,
  downloadAndVerify,
  extractZip,
  sha256File,
  readRollbackNotice,
  clearRollbackNotice,
  spawnSwapWorker
};
