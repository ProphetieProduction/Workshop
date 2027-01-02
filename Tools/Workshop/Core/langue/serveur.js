// Langue de l'interface du Workshop (Proprietaire, 28 nov. 2026, 0 h 13) : anglais par défaut, sélecteur EN / FR à l'Accueil.
// Une langue = un fichier <code>.json dans ce dossier (clé "_meta": { nom, court }) ; la liste du sélecteur se construit seule.
// En studio le choix reste commun. L’édition publique sépare les navigateurs et les ports.
// Absent = anglais.
//
// route(req, res, u) -> true si traitée. Chemins servis par chaque serveur du Workshop :
//   GET  /langue/langue.js     le script client, précédé des dictionnaires et du choix courant (rien à charger ensuite)
//   GET  /langue/<code>.json   un dictionnaire
//   GET  /langue/choix         { ok, langue, langues:[{ code, nom, court }] }   (= GET /api/langue)
//   POST /langue/choix         { langue }  -> préférence du navigateur ou choix.json                  (= POST /api/langue)
// « /langue/choix » existe parce que les pages montées en module réécrivent « /api/… » vers leur propre module.
'use strict';
const fs = require('fs');
const path = require('path');

const DOSSIER = __dirname;
const publique = require('../installation').publique;
const { resoudre } = require('./langue.js');
const choix = new (require('node:async_hooks').AsyncLocalStorage)();
const nomCookie = req => 'workshop_langue_' + req.socket.localPort;
function parNavigateur(req, suite) {
  if (!publique) return suite();
  const prefixe = nomCookie(req) + '=';
  const valeur = String(req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefixe))?.slice(prefixe.length);
  const enregistre = CODE.test(valeur || '') && codes().includes(valeur) ? valeur : null;
  // Sans choix du navigateur : langue de l'installateur, sinon celle de Windows, sinon celle du navigateur.
  const langue = resoudre({ publique: true, serveur: enregistre || langueInstallation(), navigateur: req.headers['accept-language'] || '', langues: codes() });
  return choix.run({ enregistre, langue }, suite);
}
const DEFAUT = 'en';
const FICHIER_CHOIX = process.env.WORKSHOP_LANGUE_CHOIX ? path.resolve(process.env.WORKSHOP_LANGUE_CHOIX) : path.join(DOSSIER, 'choix.json');
const CODE = /^[a-z]{2}(-[A-Z]{2})?$/;

function codes() {
  let l = []; try { l = fs.readdirSync(DOSSIER); } catch (e) { /* vide */ }
  return l.map(f => /^([a-z]{2}(?:-[A-Z]{2})?)\.json$/.exec(f)).filter(Boolean).map(m => m[1])
    .sort((a, b) => (a === DEFAUT ? -1 : b === DEFAUT ? 1 : a.localeCompare(b)));
}
// Dictionnaire de l'installation : <config>/langue/<code>.json (Database/Taches/langue/, hors git), chargé PAR-DESSUS celui du programme.
// Le programme garde des libellés neutres (des rôles) ; une installation y met ses propres libellés (noms de ses bots, par exemple).
function dictionnaireInstallation(code) {
  try {
    const dir = path.join(require('../chemins.js').fichierReglage('langue', 'langue'));
    const o = JSON.parse(fs.readFileSync(path.join(dir, code + '.json'), 'utf8').replace(/^\uFEFF/, ''));
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function dictionnaire(code) {
  if (!CODE.test(String(code || ''))) return null;
  try { return Object.assign(JSON.parse(fs.readFileSync(path.join(DOSSIER, code + '.json'), 'utf8')), dictionnaireInstallation(code)); } catch (e) { return null; }
}
function langues() {
  return codes().map(c => { const m = (dictionnaire(c) || {})._meta || {}; return { code: c, nom: m.nom || c, court: m.court || c.toUpperCase() }; });
}
// Édition publique installée : langue écrite par l'installateur, sinon celle de Windows. null si aucune n'est connue ou prise en charge : le navigateur décide alors.
function langueInstallation() {
  try {
    const produit = require('../../../../Launcher/product');
    if (!produit.isInstalled()) return null;
    const app = require('../../../../Launcher/langue-app');
    let installeur = null;
    try { installeur = app.normaliser(fs.readFileSync(app.fichierChoix(), 'utf8')); } catch (e) { /* pas d'installateur */ }
    if (installeur) return codes().includes(installeur) ? installeur : null;
    const windows = app.choix();
    return codes().includes(windows) ? windows : null;
  } catch (e) { return null; }
}
function lireEnregistre() {
  if (publique) return choix.getStore()?.enregistre || null;
  try { const c = JSON.parse(fs.readFileSync(FICHIER_CHOIX, 'utf8')).langue; if (codes().includes(c)) return c; } catch (e) { /* absent */ }
  // Copie installée de Prophecy Engine sans choix enregistré : langue de l'installateur, sinon celle de Windows.
  try {
    const produit = require('../../../../Launcher/product');
    if (produit.isInstalled()) {
      const c = require('../../../../Launcher/langue-app').choix();
      if (codes().includes(c)) return c;
    }
  } catch (e) { /* studio : anglais par défaut */ }
  return null;
}
function lire() {
  if (publique) { const c = choix.getStore(); return c ? c.langue : resoudre({ publique: true, serveur: langueInstallation() }); }
  return resoudre({ publique: false, serveur: lireEnregistre() });
}
function ecrire(code) {
  if (!codes().includes(code)) throw Object.assign(new Error('unknown language: ' + code), { statut: 400 });
  if (publique) return code;
  const tmp = FICHIER_CHOIX + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ langue: code, change: new Date().toISOString() }, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, FICHIER_CHOIX);
  return code;
}
// Texte côté serveur (messages d'erreur, libellés renvoyés par une API et affichés) : t('cle', { n }) dans la langue choisie.
// Repli : anglais, puis la clé. Dictionnaires relus au plus une fois par seconde.
let cacheDicts = null, cacheT = 0;
function t(cle, vars, code) {
  if (!cacheDicts || Date.now() - cacheT > 1000) { cacheDicts = {}; for (const c of codes()) cacheDicts[c] = dictionnaire(c) || {}; cacheT = Date.now(); }
  const d = cacheDicts[code || lire()] || {}, en = cacheDicts.en || {};
  const v = typeof d[cle] === 'string' ? d[cle] : typeof en[cle] === 'string' ? en[cle] : cle;
  return vars ? String(v).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : v;
}
// Script servi : dictionnaires + choix, puis langue.js (tout synchrone : t() marche dès la ligne suivante de la page).
function script() {
  const d = {}; for (const c of codes()) d[c] = dictionnaire(c) || {};
  let client = ''; try { client = fs.readFileSync(path.join(DOSSIER, 'langue.js'), 'utf8'); } catch (e) { /* */ }
  return 'window.LANGUE_PAR_NAVIGATEUR=' + JSON.stringify(publique) + ';window.LANGUE_DICTS=' + JSON.stringify(d) + ';window.LANGUE_SERVEUR=' + JSON.stringify(publique ? (lireEnregistre() || langueInstallation()) : lire()) + ';\n' + client;
}
const ENTETES = { 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache', Expires: '0' };
function envoyer(res, code, type, corps) {
  const b = Buffer.from(typeof corps === 'string' ? corps : JSON.stringify(corps), 'utf8');
  res.writeHead(code, Object.assign({ 'Content-Type': type, 'Content-Length': b.length }, ENTETES)); res.end(b);
}
const json = (res, code, o) => envoyer(res, code, 'application/json; charset=utf-8', o);

function route(req, res, u, envoyerFichier) {
  const p = u.pathname;
  if (p !== '/langue/choix' && p !== '/api/langue' && !p.startsWith('/langue/')) return false;
  if (p === '/langue/choix' || p === '/api/langue') {
    if (req.method === 'GET' || req.method === 'HEAD') { json(res, 200, { ok: true, langue: lire(), defaut: DEFAUT, langues: langues() }); return true; }
    if (req.method !== 'POST') { req.resume(); json(res, 405, { ok: false, erreur: 'GET or POST' }); return true; }
    require('../corps-json')(req, 2048).then(c => {
      const l = ecrire(String(c.langue || ''));
      if (publique) res.setHeader('Set-Cookie', nomCookie(req) + '=' + l + '; Path=/; Max-Age=31536000; SameSite=Strict; HttpOnly' + (req.socket.encrypted ? '; Secure' : ''));
      json(res, 200, { ok: true, langue: l, langues: langues() });
    }).catch(e => json(res, e.statut || 500, { ok: false, erreur: e.message }));
    return true;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (p === '/langue/langue.js') { if (envoyerFichier) envoyerFichier(Buffer.from(script(), 'utf8'), 'text/javascript; charset=utf-8'); else envoyer(res, 200, 'text/javascript; charset=utf-8', script()); return true; }
  const m = /^\/langue\/([a-z]{2}(?:-[A-Z]{2})?)\.json$/.exec(p);
  if (m) { const d = dictionnaire(m[1]); if (!d) { json(res, 404, { ok: false, erreur: 'unknown language' }); return true; } json(res, 200, d); return true; }
  return false;
}

module.exports = { lireEnregistre, parNavigateur, DEFAUT, DOSSIER, FICHIER_CHOIX, codes, dictionnaire, langues, lire, ecrire, script, route, t };
