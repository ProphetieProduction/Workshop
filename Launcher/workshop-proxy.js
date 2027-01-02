'use strict';
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const product = require('./product');

const LAUNCHER_PREFIXES = [
  '/ui.js', '/studio-ui.js', '/studios.css', '/ui.css', '/mobile.js',
  '/manifest.webmanifest', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/favicon.ico',
  '/workshop.js', '/workshop.css', '/model-viewer.min.js',
  '/Launcher/Interface/', '/api/craft-menu/', '/api/grok-keyboard',
  '/api/home-network', '/api/device-settings', '/api/studios', '/api/capabilities', '/api/kits',
  '/api/libraries', '/api/arreter', '/api/product', '/api/first-run', '/api/update',
  '/installation', '/inventory', '/open/', '/reference/', '/desk/', '/grok-3d/', '/m/'
];

function isLauncherOnlyPath(pathname) {
  if (pathname === '/') return true;
  return LAUNCHER_PREFIXES.some(p => p.endsWith('/') ? pathname.startsWith(p) : pathname === p);
}

function findFreePort(preferred) {
  return new Promise((resolve, reject) => {
    const tryPort = (p) => {
      const srv = net.createServer();
      srv.unref();
      srv.once('error', () => {
        if (p !== 0) tryPort(0);
        else reject(new Error('No free local port available for Workshop.'));
      });
      srv.listen(p, '127.0.0.1', () => {
        const chosen = srv.address().port;
        srv.close(() => resolve(chosen));
      });
    };
    tryPort(preferred || 0);
  });
}

async function pingWorkshop(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/api/outils', {
      signal: AbortSignal.timeout(1200),
      redirect: 'error'
    });
    const data = await response.json();
    if (response.ok && data.ok && Array.isArray(data.outils)) return data.outils;
  } catch {}
  return null;
}

function createManager({ root, workshopDir, fixedPort, studios }) {
  const isolated = fixedPort === undefined && (product.isInstalled(root) || process.env.PROPHECY_ISOLATED_WORKSHOP === '1');
  let activePort = fixedPort !== undefined ? fixedPort : (isolated ? null : 48000);
  let child = null;
  let starting = null;

  function currentPort() {
    return activePort;
  }

  async function services() {
    if (!activePort) return null;
    if (isolated && (!child || child.exitCode !== null)) return null;
    return await pingWorkshop(activePort);
  }

  async function ensureStarted() {
    if (await services()) return activePort;
    if (starting) return await starting;
    starting = (async () => {
      try {
        const targetPort = activePort || await findFreePort(0);
        const env = { ...process.env, WORKSHOP_PORT: String(targetPort), WORKSHOP_DEPOT: root };
        // The installed Workshop is only reached through the Launcher: keep it on this computer,
        // so Windows never asks for firewall permission.
        if (isolated) env.WORKSHOP_LOCAL_ONLY = '1';
        // Point the installed Workshop's database and catalog to the user's Studio folders,
        // never inside the program installation folder.
        if (studios) {
          try {
            const dbDir = studios.location('Databases');
            if (dbDir) {
              env.GROK_DATABASES = dbDir;
              const taches = path.join(dbDir, 'Taches');
              fs.mkdirSync(taches, { recursive: true });
              env.GROK_DONNEES = taches;
            }
          } catch {}
          try {
            const catDir = studios.location('Catalog');
            if (catDir) env.GROK_CATALOGUE = catDir;
          } catch {}
          try {
            const srcDir = studios.location('Sources');
            if (srcDir) env.GROK_SOURCES = srcDir;
          } catch {}
          try {
            const prodDir = studios.location('Productions');
            if (prodDir) env.GROK_PRODUCTIONS = prodDir;
          } catch {}
        }
        const proc = spawn(process.execPath, ['serveur.js'], {
          cwd: path.join(workshopDir, 'Interface'),
          windowsHide: true,
          stdio: 'ignore',
          detached: !isolated,
          env
        });
        let failed = false;
        proc.once('error', () => { failed = true; });
        proc.once('exit', () => { if (child === proc) child = null; });
        if (!isolated) proc.unref();
        child = proc;
        activePort = targetPort;
        for (let attempt = 0; attempt < 50 && !failed; attempt++) {
          await new Promise(done => setTimeout(done, 200));
          if (await pingWorkshop(targetPort)) return targetPort;
        }
        throw new Error('Workshop could not start. Check your installation and refresh.');
      } finally {
        starting = null;
      }
    })();
    return await starting;
  }

  function stop() {
    if (child && child.exitCode === null) {
      try { child.kill(); } catch {}
      child = null;
    }
  }

  return { currentPort, services, ensureStarted, stop, isolated };
}

function refererPrefix(req) {
  const ref = req.headers.referer;
  if (!ref) return null;
  try {
    const u = new URL(ref);
    if (u.pathname === '/workshop' || u.pathname.startsWith('/workshop/')) return '/workshop';
    if (u.pathname === '/outil/catalogue' || u.pathname.startsWith('/outil/catalogue/')) return '/outil/catalogue';
  } catch {}
  return null;
}

function proxyRequest(req, res, targetPort, targetPath, mountPrefix) {
  const headers = { ...req.headers };
  headers.host = '127.0.0.1:' + targetPort;
  if (headers.origin) headers.origin = 'http://127.0.0.1:' + targetPort;
  if (headers.referer) {
    try {
      const refUrl = new URL(headers.referer);
      let refPath = refUrl.pathname;
      if (mountPrefix && refPath.startsWith(mountPrefix)) {
        refPath = refPath.slice(mountPrefix.length) || '/';
      }
      headers.referer = 'http://127.0.0.1:' + targetPort + refPath + refUrl.search;
    } catch {}
  }
  // Remove launcher-specific security headers that upstream doesn't need
  delete headers['sec-fetch-site'];

  const upstream = http.request({
    host: '127.0.0.1',
    port: targetPort,
    method: req.method,
    path: targetPath,
    headers
  }, upRes => {
    const outHeaders = { ...upRes.headers };
    if (outHeaders.location && outHeaders.location.startsWith('/') && mountPrefix) {
      if (!outHeaders.location.startsWith(mountPrefix + '/') && outHeaders.location !== mountPrefix) {
        outHeaders.location = mountPrefix + outHeaders.location;
      }
    }
    res.writeHead(upRes.statusCode || 502, outHeaders);
    if (String(outHeaders['content-type'] || '').includes('text/event-stream')) {
      res.flushHeaders?.();
    }
    upRes.pipe(res);
  });

  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Workshop is offline. Open it from the Launcher.');
    } else {
      res.end();
    }
  });

  res.on('close', () => {
    if (!res.writableEnded && !upstream.destroyed) upstream.destroy();
  });

  req.pipe(upstream);
}

module.exports = {
  createManager,
  pingWorkshop,
  findFreePort,
  isLauncherOnlyPath,
  refererPrefix,
  proxyRequest
};
