// Corrections et finitions des outils -> base (souhait de Steve, par le Workshop, via Genie) : TriCatalogue /api/corriger et
// /api/finition (pour specialiste:assets), route commune /api/noyau/statut « à corriger » (bot de l'outil s'il est connu, sinon Genie demande).
// Base TEMPORAIRE, racines et données TEMPORAIRES : la vraie base et les vrais catalogues ne sont jamais écrits.
//   node Workshop/Core/test-corrections-outils.js
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-test-'));
const DB = path.join(DIR, 'taches.db'), RAC = path.join(DIR, 'racine'), BAB = path.join(DIR, 'donnees');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', GROK_DONNEES: BAB,
  WORKSHOP_NOIDLE: '1' });
const T = require('./taches.js');
const N = require('./noyau.js');
const V = require('./validation.js');
const ARTICLE = path.join(RAC, 'Benne'), ARTICLE2 = path.join(RAC, 'Lampadaire');
for (const [d, nom] of [[ARTICLE, 'Benne à ordures'], [ARTICLE2, 'Lampadaire tordu']]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'fiche.json'), JSON.stringify({ nom, statut: 'a-valider' })); }
const PERSO = path.join(BAB, 'catalogue', 'Persos', 'greta'); fs.mkdirSync(PERSO, { recursive: true }); fs.writeFileSync(path.join(PERSO, 'fiche.json'), JSON.stringify({ nom: 'Greta', statut: 'a-valider' }));
const fiche = d => JSON.parse(fs.readFileSync(path.join(d, 'fiche.json'), 'utf8'));

let ok = 0;
const cas = nom => { ok++; console.log('  ok  ' + nom); };
const portLibre = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
const post = (port, p, corps) => new Promise((ok2, ko) => { const d = Buffer.from(JSON.stringify(corps));
  const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: p, headers: { Host: '127.0.0.1:' + port, 'Content-Type': 'application/json', 'Content-Length': d.length } }, res => {
    let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok2({ code: res.statusCode, j }); }); });
  r.on('error', ko); r.end(d); });
async function tri(env) {
  const port = await portLibre();
  const srv = spawn(process.execPath, [path.join(require('./chemins.js').PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'serveur.js')], { env: Object.assign({}, process.env, { TRI_ROOTS: RAC, TRI_JOURNAL: path.join(DIR, 'journal.txt'), TRI_PORT: String(port), TRI_NOIDLE: '1' }, env || {}), stdio: 'ignore', windowsHide: true });
  for (let k = 0; k < 50; k++) { try { await post(port, '/api/ping', {}); break; } catch (e) { await dodo(100); } }
  return { port, srv };
}
const derniere = () => T.liste({ etat: 'tout' }).slice(-1)[0];

(async () => {
  const S = await tri();
  try {
    let r = await post(S.port, '/api/corriger', { chemin: ARTICLE, note: '' }); assert.strictEqual(r.code, 400);
    assert.strictEqual(T.liste({ etat: 'tout' }).length, 0, 'note vide : rien dans la base');
    r = await post(S.port, '/api/corriger', { chemin: ARTICLE, note: 'Le couvercle traverse la cuve' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.ok(r.j.base && r.j.base.phrase, JSON.stringify(r.j)); T.fermer();
    assert.strictEqual(r.j.base.resultat, 'nouvelle'); // projet grok-engine donné par le Catalogue (studio) : plus de question « quel projet ? »
    let t = T.voir(r.j.base.tache).tache;
    assert.match(t.titre, /^Corriger « Benne à ordures » \(catalogue\) : Le couvercle traverse la cuve/);
    assert.deepStrictEqual([t.demandeur, t.source, t.role], ['steve', 'atelier', 'specialiste:assets']);
    const f = fiche(ARTICLE); assert.strictEqual(f.statut, 'a-valider'); assert.ok(!f.corrections, "la fiche n’est plus touchée (Steve, 23 nov. 2026)");
    const lien = T.ciblesOuvertes(); assert.ok(Object.values(lien).flat().some(x => x.tache === t.id), "la tâche est liée à l’objet (table cibles)");
    cas("Catalogue /api/corriger : tâche de Steve (atelier) pour specialiste:assets, liée à l’objet ; la fiche n’est pas touchée ; note vide 400, rien écrit");

    r = await post(S.port, '/api/finition', { chemin: ARTICLE2, action: 'Allègement (moins de polygones)' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j)); T.fermer();
    if (r.j.base.resultat === 'question') T.repondre(r.j.base.id, 'projet:grok-engine', 'steve');
    t = derniere(); assert.match(t.titre, /^Finition de « Lampadaire tordu » \(catalogue\) : Allègement/); assert.strictEqual(t.role, 'specialiste:assets'); assert.strictEqual(t.source, 'atelier');
    assert.deepStrictEqual(fiche(ARTICLE2).finitions.map(x => [x.action, x.etat]), [['Allègement (moins de polygones)', 'demandee']]);
    r = await post(S.port, '/api/finition', { chemin: ARTICLE2, action: ' ' }); assert.strictEqual(r.code, 400);
    cas('Catalogue /api/finition : souhait « Finition de … » pour specialiste:assets, la fiche garde la finition demandée ; action vide 400');

    // même correction redemandée : Genie la reconnaît (fusion, note ou question), jamais une 2e tâche identique en silence
    const n0 = T.liste({ etat: 'tout' }).length;
    r = await post(S.port, '/api/corriger', { chemin: ARTICLE, note: 'Le couvercle traverse la cuve' }); assert.strictEqual(r.code, 200); T.fermer();
    assert.ok(['fusionnee', 'ajoutee', 'question'].includes(r.j.base.resultat), JSON.stringify(r.j.base));
    assert.ok(T.liste({ etat: 'tout' }).filter(x => x.etat !== 'fusionnee').length === n0, 'pas de nouvelle tâche ouverte en double');
    cas('même correction deux fois : Genie (' + r.j.base.resultat + '), pas de doublon ouvert');
  } finally { S.srv.kill(); }

  // base en panne : 503, la fiche n'est pas touchée
  const PANNE = path.join(DIR, 'pas-une-base'); fs.mkdirSync(PANNE);
  const S2 = await tri({ GROK_TACHES_DB: PANNE });
  try {
    const avant = fs.readFileSync(path.join(ARTICLE2, 'fiche.json'), 'utf8');
    let r = await post(S2.port, '/api/corriger', { chemin: ARTICLE2, note: 'trop brillant' }); assert.strictEqual(r.code, 503, JSON.stringify(r.j));
    r = await post(S2.port, '/api/finition', { chemin: ARTICLE2, action: 'Upscale' }); assert.strictEqual(r.code, 503, JSON.stringify(r.j));
    assert.strictEqual(fs.readFileSync(path.join(ARTICLE2, 'fiche.json'), 'utf8'), avant);
    cas('base injoignable : 503 (corriger et finition), fiche inchangée');
  } finally { S2.srv.kill(); }

  // route commune du noyau (SoulForge, CrazyThreads…) : outil sans rôle connu -> Genie (palier ouvrier) ; Catalogue -> rôle specialiste:assets (jamais un nom de bot)
  assert.strictEqual(V.responsableDe('Catalogue'), 'specialiste:assets'); assert.strictEqual(V.responsableDe('jukebox'), undefined); assert.strictEqual(V.responsableDe('SoulForge'), undefined);
  const port = await portLibre(); process.env.WORKSHOP_PORT = String(port);
  const srv = N.creerServeur({ nom: 'essai', dossierOutil: DIR }); await dodo(200);
  try {
    let r = await post(port, '/api/noyau/statut', { outil: 'SoulForge', chemin: PERSO, statut: 'a-corriger', note: '' }); assert.strictEqual(r.code, 400);
    const n0 = T.liste({ etat: 'tout' }).length, q0 = T.questions().length;
    r = await post(port, '/api/noyau/statut', { outil: 'SoulForge', chemin: PERSO, statut: 'a-corriger', note: 'Les mains sont trop grandes' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.ok(r.j.base, JSON.stringify(r.j)); assert.strictEqual(fiche(PERSO).statut, 'a-valider'); assert.ok(!fiche(PERSO).corrections); // tâche liée, fiche intacte
    if (r.j.base.resultat === 'question') assert.strictEqual(T.questions().length, q0 + 1); // projet ou bot manquant : Genie demande à Steve
    else { const t = derniere(); assert.match(t.titre, /Corriger « greta » \(SoulForge\)/); assert.strictEqual(t.source, 'atelier'); }
    assert.ok(T.liste({ etat: 'tout' }).length >= n0);
    r = await post(port, '/api/noyau/statut', { outil: 'SoulForge', chemin: PERSO, statut: 'retenu' }); assert.strictEqual(r.code, 200); assert.ok(!r.j.base, 'retenu : rien dans la base');
    cas('route commune « à corriger » (SoulForge, bot inconnu) : souhait via Genie (' + r.j.fiche.statut + ' ensuite) ; note vide 400 ; autres statuts : fiche seulement');
    T.fermer(); process.env.GROK_TACHES_DB = PANNE;
    const avant = fs.readFileSync(path.join(PERSO, 'fiche.json'), 'utf8');
    r = await post(port, '/api/noyau/statut', { outil: 'CrazyThreads', chemin: PERSO, statut: 'a-corriger', note: 'couture' }); assert.strictEqual(r.code, 503, JSON.stringify(r.j));
    assert.strictEqual(fs.readFileSync(path.join(PERSO, 'fiche.json'), 'utf8'), avant);
    process.env.GROK_TACHES_DB = DB;
    cas('route commune, base injoignable : 503, fiche inchangée');
  } finally { srv.close(); T.fermer(); }
  console.log('test-corrections-outils : OK (' + ok + ' cas)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
