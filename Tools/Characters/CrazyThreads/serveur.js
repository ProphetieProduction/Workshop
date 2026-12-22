// Crazy Threads, module du Workshop. Lot 5a : la logique est dans crazythreads_lib.py.
// Ce fichier ne fait que lancer la commande et renvoyer sa réponse. Il sert la page, cabine.js et les images (le noyau).
// Il n'écrit rien dans le Catalogue.
'use strict';
const path = require('path');
const { execFile } = require('child_process');
const N = require('../../../Workshop/Core/noyau.js');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const CLI = path.join(__dirname, 'crazythreads.py');
const PYTHON = () => process.env.CT_PYTHON || 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe';

function lancer(args, entree) {
  return new Promise(ok => {
    const p = execFile(PYTHON(), ['-B', '-X', 'utf8', CLI, ...args, '--json', '--origine', 'page', '--entree', '-'],
      { cwd: ENGINE, encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 64e6, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }) },
      (e, stdout, stderr) => {
        const texte = String(stdout || '').trim().split(/\r?\n/).pop() || '';
        try {
          const o = JSON.parse(texte);
          ok({ statut: o.ok ? 200 : (o.statut || 400), o });
        } catch (x) {
          ok({ statut: 500, o: { ok: false, erreur: 'crazythreads.py illisible : ' + String(stderr || (e && e.message) || x.message).slice(0, 400), code: null, vars: null, statut: 500 } });
        }
      });
    p.stdin.on('error', () => { /* processus déjà fini */ });
    p.stdin.end(JSON.stringify(entree || {}));
  });
}

let TABLE = null;
function table() {
  if (!TABLE) TABLE = lancer(['gestes'], {}).then(r => { if (!r.o.ok) throw new Error(r.o.erreur); return r.o.gestes; });
  TABLE.catch(() => { TABLE = null; });
  return TABLE;
}

function api(req, res, u, c) {
  const p = u.pathname;
  if ((req.method === 'GET' || req.method === 'HEAD') && p === '/api/cabine.js') {
    N.servirFichier(req, res, path.join(__dirname, 'cabine.js'), 'text/javascript; charset=utf-8');
    return true;
  }
  const route = req.method + ' ' + p.replace(/^\/api\//, '');
  table().then(async gestes => {
    const g = gestes.find(x => x.route === route);
    if (!g) { if (!res.writableEnded) { res.writeHead(404); res.end(); } return; }
    const entree = req.method === 'POST' ? (c || {}) : Object.fromEntries(u.searchParams);
    const r = await lancer(String(g.commande).split(' '), entree);
    if (!res.writableEnded) N.envoyer(res, r.statut, r.o);
  }).catch(e => {
    if (!res.writableEnded) N.envoyer(res, 500, { ok: false, erreur: e.message, code: null, vars: null, statut: 500 });
  });
  return true;
}

const OPT = { id: 'crazythreads', nom: 'Crazy Threads', port: 47842, dossierOutil: __dirname, limiteCorps: 120 * 1024 * 1024, api };
if (require.main === module) N.creerServeur(OPT);
module.exports = { module: () => N.moduleOutil(OPT), table, PYTHON, CLI };
