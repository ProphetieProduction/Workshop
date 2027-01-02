'use strict';
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const product = require('./product');

function settingsPath(env = process.env) {
  return path.join(product.userDataDir(env), 'settings.json');
}

function load(env = process.env) {
  const file = settingsPath(env);
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {}
  return {};
}

function save(patch, env = process.env) {
  const file = settingsPath(env);
  const current = load(env);
  const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
  const temp = file + '.' + randomUUID();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
  return next;
}

function validPort(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null;
}

function probePort(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}

async function sameInstallation(port, installation) {
  if (!installation) return false;
  try {
    const reply = await fetch('http://127.0.0.1:' + port + '/installation', {
      redirect: 'error',
      signal: AbortSignal.timeout(1200)
    });
    if (reply.ok && (await reply.json()).installation === installation) return true;
  } catch {}
  return false;
}

// Fixed default port (30382) remembered in per-user settings so the tablet link
// never changes if the app moves. Falls back to the next free port only if a
// different program occupies it, and remembers that fallback.
async function resolvePort({ explicitPort, installation, env = process.env, probe = probePort, isSelf = sameInstallation } = {}) {
  const envPort = validPort(explicitPort ?? env.PROPHECY_LAUNCHER_PORT ?? env.GROK_LAUNCHER_PORT);
  if (envPort) return { port: envPort, source: 'explicit', remember: false };

  const saved = load(env);
  const preferred = validPort(saved.port) || product.defaultPort;

  if (await probe(preferred)) {
    return { port: preferred, source: saved.port ? 'saved' : 'default', remember: !saved.port };
  }
  if (await isSelf(preferred, installation)) {
    return { port: preferred, source: 'running', alreadyRunning: true, remember: false };
  }

  // Fallback: find the next free port near the default and remember it.
  const start = preferred === product.defaultPort ? product.defaultPort + 1 : product.defaultPort;
  for (let candidate = start; candidate < start + 100; candidate++) {
    if (candidate === preferred || candidate > 65535) continue;
    if (await probe(candidate)) {
      return { port: candidate, source: 'fallback', remember: true };
    }
  }
  return { port: 0, source: 'ephemeral', remember: true };
}

module.exports = { settingsPath, load, save, validPort, probePort, resolvePort };
