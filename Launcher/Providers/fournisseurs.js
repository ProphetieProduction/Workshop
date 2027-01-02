// Couche d'adaptateurs de fournisseurs du Workshop (voir ARCHITECTURE.md). Sans dépendance, aucun appel réseau au palier 1.
//
// UTILISATION DANS UN OUTIL (le serveur de l'outil fait lui-même le require ; noyau.js n'est pas modifié) :
//   const four = require('./fournisseurs.js');
//   function api(req, res, u, corps) { if (four.routes(req, res, u, corps, { outil: 'musique' })) return true; ... }
//   - `outil` : 'musique' | 'voix' | 'animation' | '3d' | 'image' ... filtre les fournisseurs montrés à cet outil.
//   - Un fournisseur qui fait plusieurs choses (capacites().outils = ['musique','voix']) apparaît dans plusieurs outils.
//
// INTERFACE D'UN ADAPTATEUR (objet) :
//   { id, nom, alias[], capacites() -> { outils[], formats[], options{...}, simule:boolean },
//     estimer_cout(demande) -> { credits, unite, detail },
//     lancer(demande)  -> { id }            (peut être async)
//     etat(id)         -> { etat:'en-cours'|'pret'|'echec', progression?, erreur? }
//     recuperer(id)    -> { fichiers:[{ nom, base64, role:'principal'|'variante'|'stem:<nom>', duree? }], cout? } }
//   Enregistrer : enregistrer(adaptateur). Retirer un fournisseur = retirer son adaptateur, rien d'autre ne bouge.
//
// DEMANDE (générique) : { outil, prompt, duree (s), bpm, variantes (0-4), stems (bool), confirme (bool) }.
//   Les adaptateurs non simulés exigent `confirme: true` ET une clé ET une activation explicite (dépense réelle).
//
// SÉCURITÉ : tous les adaptateurs sont DÉSACTIVÉS par défaut ; le palier 1 marche sans compte ni jeton.
//   Les clés ne vivent jamais dans le dépôt, l'inventaire ni les journaux : variable d'environnement
//   WORKSHOP_CLE_<ID> (ex. WORKSHOP_CLE_SUNO) ou fichier local hors dépôt <config>/cles.json ({ "suno": "..." }).
//   <config> = WORKSHOP_FOURNISSEURS_CONFIG, sinon %APPDATA%/Workshop (ou ~/.workshop). Les routes ne renvoient JAMAIS une clé (seulement cle_presente).
//   (WORKSHOP_CONFIG est le fichier de config du Workshop, lu par chemins.js : ne pas le réutiliser ici.)
//   L'état « activé » est gardé dans <config>/fournisseurs.json.
//
// INVENTAIRE : soldes et dates limites lus dans classeur.db (noyau/ressources.js, ARCHITECTURE.md étape 1).
//
// ROUTES (via routes()) : GET /api/fournisseurs[?outil=], GET /api/fournisseurs/solde?id=,
//   POST /api/fournisseurs/activer {id,actif}, /estimer {id,demande}, /lancer {id,demande}, /etat {id,job}, /recuperer {id,job}.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

// Textes affichés par les outils (noms, unités, alertes, erreurs) : langue de l'interface (noyau/langue, clés fournisseurs.*).
const LT = (k, v) => require('../../Tools/Workshop/Core/langue/serveur.js').t('fournisseurs.' + k, v);
const registre = new Map();

// ---------- Configuration locale (hors dépôt) ----------
function dossierConfig() {
  if (process.env.WORKSHOP_FOURNISSEURS_CONFIG) return process.env.WORKSHOP_FOURNISSEURS_CONFIG;
  return process.env.APPDATA ? path.join(process.env.APPDATA, 'Workshop') : path.join(os.homedir(), '.workshop');
}
function lireLocal(nom) { try { return JSON.parse(fs.readFileSync(path.join(dossierConfig(), nom), 'utf8')); } catch (e) { return {}; } }
function ecrireLocal(nom, o) {
  fs.mkdirSync(dossierConfig(), { recursive: true });
  fs.writeFileSync(path.join(dossierConfig(), nom), JSON.stringify(o, null, 1), 'utf8');
}
const idEnv = id => 'WORKSHOP_CLE_' + String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_');
function cle(id) { // usage interne seulement ; jamais renvoyée ni journalisée
  const v = process.env[idEnv(id)] || lireLocal('cles.json')[id];
  return v ? String(v) : '';
}
const cleDisponible = id => !!cle(id);
function masquer(t) { // retire toute clé connue d'un message avant de l'afficher ou de le journaliser
  let s = String(t === undefined ? '' : t);
  for (const id of registre.keys()) { const c = cle(id); if (c && c.length > 3) s = s.split(c).join('***'); }
  return s;
}
const estActif = id => !!lireLocal('fournisseurs.json')[id];
function activer(id, actif) {
  if (!registre.has(id)) throw new Error(LT('inconnu'));
  const o = lireLocal('fournisseurs.json'); o[id] = !!actif; ecrireLocal('fournisseurs.json', o);
  return !!actif;
}

// ---------- Inventaire ----------
function dossierDonnees() { return require('../Storage/chemins.js').donnees(); }
function lireInventaire() { // classeur.db (noyau/ressources.js) : une source ; l'export Databases/Taches/INVENTAIRE-PERKS.json n'est jamais lu
  const P = require('../Resources/ressources.js').perks();
  return (P.fournisseurs || []).map(p => ({ nom: p.nom || '?', outil_lie: p.outil_lie || '', solde: typeof p.solde === 'number' ? p.solde : null,
    expiration: /^d{4}-d{2}-d{2}$/.test(p.expiration || '') ? p.expiration : '', jours: p.jours, reserve: typeof p.reserve === 'number' ? p.reserve : 0, cout_mesure: p.cout_mesure || '' }));
}
function ligneInventaire(a) {
  const noms = [a.id].concat(a.alias || []).map(x => String(x).toLowerCase());
  return lireInventaire().find(l => noms.some(n => l.nom.toLowerCase().includes(n))) || null;
}
// Solde d'un fournisseur : { solde, unite, jours, expiration, reserve, source:'inventaire'|'adaptateur'|'inconnu', alerte }
function solde(id) {
  const a = registre.get(id); if (!a) throw new Error(LT('inconnu'));
  let r;
  if (typeof a.solde === 'function') r = Object.assign({ source: 'adaptateur', jours: null, expiration: '', reserve: 0 }, a.solde());
  else {
    const l = ligneInventaire(a);
    r = l ? { solde: l.solde, unite: LT('credits'), jours: l.jours, expiration: l.expiration, reserve: l.reserve, cout_mesure: l.cout_mesure, source: 'inventaire' }
      : { solde: null, unite: LT('credits'), jours: null, expiration: '', reserve: 0, source: 'inconnu' };
  }
  r.alerte = '';
  if (r.solde !== null && r.reserve && r.solde <= r.reserve) r.alerte = LT('sousReserve');
  if (r.jours !== null && r.jours >= 0 && r.jours <= 7) r.alerte = (r.alerte ? r.alerte + ' · ' : '') + LT('dateDans', { n: r.jours });
  if (r.jours !== null && r.jours < 0) r.alerte = (r.alerte ? r.alerte + ' · ' : '') + LT('datePassee');
  return r;
}

// ---------- Registre ----------
function enregistrer(a) {
  for (const m of ['capacites', 'estimer_cout', 'lancer', 'etat', 'recuperer']) if (typeof a[m] !== 'function') throw new Error('adaptateur incomplet : ' + m);
  if (!a.id) throw new Error('adaptateur sans id');
  registre.set(a.id, a); return a;
}
const retirer = id => registre.delete(id);
// Discovery reads activation flags only. lister() also looks up credentials and
// balances, which must stay outside a launcher inventory request.
function declarations() {
  const enabled = lireLocal('fournisseurs.json') || {};
  return [...registre.values()].map(a => {
    const c = a.capacites();
    return { id:a.id, outils:[...c.outils], formats:[...c.formats],
      actif:enabled[a.id] === true, simule:c.simule === true, branche:a.branche !== false };
  });
}
function lister(outil) {
  return [...registre.values()].filter(a => !outil || a.capacites().outils.includes(outil)).map(a => {
    const c = a.capacites(), s = solde(a.id);
    return { id: a.id, nom: a.nom || a.id, capacites: c, actif: estActif(a.id), simule: !!c.simule, cle_presente: c.simule ? true : cleDisponible(a.id),
      solde: s.solde, unite: s.unite, jours: s.jours, expiration: s.expiration, reserve: s.reserve, cout_mesure: s.cout_mesure || '', alerte: s.alerte, source_solde: s.source };
  });
}
function obtenir(id) { const a = registre.get(id); if (!a) throw new Error(LT('inconnu')); return a; }
function estimer(id, demande) {
  const a = obtenir(id), e = a.estimer_cout(demande || {}), s = solde(id);
  const apres = s.solde === null ? null : Math.round((s.solde - e.credits) * 100) / 100;
  return Object.assign({}, e, { solde: s.solde, solde_apres: apres, sous_reserve: apres !== null && s.reserve ? apres < s.reserve : false, suffisant: apres === null ? null : apres >= 0 });
}
async function lancer(id, demande) {
  const a = obtenir(id), c = a.capacites(); demande = demande || {};
  if (!estActif(id)) throw new Error(LT('desactive'));
  if (!c.simule) {
    if (!cleDisponible(id)) throw new Error(LT('aucuneCle', { v: idEnv(id) }));
    if (demande.confirme !== true) throw new Error(LT('confirmation'));
  }
  const e = estimer(id, demande);
  if (e.suffisant === false) throw new Error(LT('insuffisants'));
  try { const r = await a.lancer(demande); return { id: r.id, cout_estime: e.credits, unite: e.unite }; }
  catch (err) { throw new Error(masquer(err.message)); }
}
async function etat(id, job) { try { return await obtenir(id).etat(job); } catch (e) { throw new Error(masquer(e.message)); } }
async function recuperer(id, job) { try { return await obtenir(id).recuperer(job); } catch (e) { throw new Error(masquer(e.message)); } }

// ---------- Adaptateur simulé (local, aucun réseau) ----------
function wavTon(duree, freq) { // WAV PCM 8 bits mono 8 kHz, ton doux avec enveloppe
  const sr = 8000, n = Math.max(1, Math.round(sr * duree)), b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) { const t = i / sr, env = Math.min(1, t * 8, (duree - t) * 8); b[44 + i] = 128 + Math.round(60 * env * Math.sin(2 * Math.PI * freq * t)); }
  return b;
}
const simule = (() => {
  const jobs = new Map(); let seq = 0, depense = 0; const DEPART = 100;
  const duree = d => Math.min(8, Math.max(1, Number(d.duree) || 4));
  const cout = d => Math.round((0.05 * duree(d) * (1 + Math.min(4, Math.max(0, d.variantes | 0))) + (d.stems ? 0.5 : 0)) * 100) / 100;
  return {
    id: 'simule', get nom() { return LT('simule'); }, alias: [],
    capacites: () => ({ outils: ['musique', 'voix', 'animation', '3d'], formats: ['wav'], options: { variantes: 4, stems: true, duree_max_s: 8 }, simule: true }),
    solde: () => ({ solde: Math.round((DEPART - depense) * 100) / 100, unite: LT('creditsSimules'), jours: null, expiration: '', reserve: 0 }),
    estimer_cout: d => ({ credits: cout(d), unite: LT('creditsSimules'), detail: LT('simuleDetail') }),
    lancer: d => { const id = 'sim-' + (++seq); depense += cout(d); jobs.set(id, { d, polls: 0, cout: cout(d) }); return { id }; },
    etat: id => { const j = jobs.get(id); if (!j) throw new Error(LT('travailInconnu')); j.polls++; return j.polls < 2 ? { etat: 'en-cours', progression: 0.5 } : { etat: 'pret', progression: 1 }; },
    recuperer: id => {
      const j = jobs.get(id); if (!j) throw new Error(LT('travailInconnu')); if (j.polls < 2) throw new Error(LT('pasPret'));
      const d = j.d, du = duree(d), seed = String(d.prompt || '').length;
      const f = [{ nom: 'simule-' + id + '.wav', base64: wavTon(du, 220 + (seed % 12) * 20).toString('base64'), role: 'principal', duree: du }];
      for (let i = 1; i <= Math.min(4, d.variantes | 0); i++) f.push({ nom: 'simule-' + id + '-v' + i + '.wav', base64: wavTon(du, 220 + ((seed + i * 3) % 12) * 20).toString('base64'), role: 'variante', duree: du });
      if (d.stems) for (const s of ['basse', 'melodie', 'batterie']) f.push({ nom: 'simule-' + id + '-' + s + '.wav', base64: wavTon(du, s === 'basse' ? 110 : s === 'melodie' ? 440 : 165).toString('base64'), role: 'stem:' + s, duree: du });
      return { fichiers: f, cout: j.cout };
    },
  };
})();
enregistrer(simule);

// ---------- Squelettes de vrais fournisseurs (palier 2 : lancer/état/récupérer à brancher ; AUCUN appel réseau ici) ----------
function squelette(id, nom, alias, outils, formats, options) {
  const pasBranche = () => { throw new Error(LT('pasBranche', { x: nom })); };
  return { id, nom, alias, branche:false,
    capacites: () => ({ outils, formats, options: options || {}, simule: false }),
    estimer_cout: () => ({ credits: 0, unite: LT('credits'), detail: LT('coutInconnu') }),
    lancer: pasBranche, etat: pasBranche, recuperer: pasBranche };
}
enregistrer(squelette('suno', 'Suno', ['suno'], ['musique'], ['mp3', 'wav'], { variantes: 2, stems: true }));
enregistrer(squelette('elevenlabs', 'ElevenLabs', ['elevenlabs'], ['voix', 'musique'], ['mp3']));
enregistrer(squelette('rodin', 'Rodin (Hyper3D)', ['rodin'], ['3d'], ['glb']));
enregistrer(squelette('tripo', 'Tripo', ['tripo'], ['3d'], ['glb']));

// ---------- Routes génériques ----------
function repondre(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
// Retourne true si la route a été traitée (comme l'api() d'un outil). opt : { outil }
function routes(req, res, u, corps, opt) {
  const p = u.pathname; if (p !== '/api/fournisseurs' && !p.startsWith('/api/fournisseurs/')) return false;
  const outil = (opt && opt.outil) || u.searchParams.get('outil') || '';
  const b = Object.assign({}, corps || {}); const id = b.id || u.searchParams.get('id') || '';
  const asy = fn => { Promise.resolve().then(fn).then(r => repondre(res, 200, Object.assign({ ok: true }, r)), e => repondre(res, 400, { ok: false, erreur: masquer(e.message) })); return true; };
  try {
    if (req.method === 'GET') {
      if (p === '/api/fournisseurs') return repondre(res, 200, { ok: true, fournisseurs: lister(outil), inventaire_ok: lireInventaire().length > 0 }), true;
      if (p === '/api/fournisseurs/solde') return repondre(res, 200, Object.assign({ ok: true }, solde(id))), true;
      return false;
    }
    if (p === '/api/fournisseurs/activer') return repondre(res, 200, { ok: true, actif: activer(id, b.actif) }), true;
    if (p === '/api/fournisseurs/estimer') return repondre(res, 200, Object.assign({ ok: true }, estimer(id, b.demande))), true;
    if (p === '/api/fournisseurs/lancer') return asy(() => lancer(id, b.demande));
    if (p === '/api/fournisseurs/etat') return asy(() => etat(id, b.job));
    if (p === '/api/fournisseurs/recuperer') return asy(() => recuperer(id, b.job));
  } catch (e) { return repondre(res, 400, { ok: false, erreur: masquer(e.message) }), true; }
  return false;
}

module.exports = { enregistrer, retirer, declarations, lister, obtenir, estimer, lancer, etat, recuperer, solde, activer, estActif, lireInventaire, routes, cleDisponible, masquer, dossierConfig };
