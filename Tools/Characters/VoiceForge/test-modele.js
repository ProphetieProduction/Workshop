// Test du moteur « voix d'un personnage » de Voice Forge (une voix modèle du Catalogue dit une phrase) :
//   node Tools/Characters/VoiceForge/test-modele.js          partie Node seule, sans modèle (refus, bornes, route HTTP)
//   node Tools/Characters/VoiceForge/test-modele.js --reel   + UNE vraie phrase avec VM-F35-CLAIRE-02 (charge Qwen3-TTS Base ; minutes)
// Le Catalogue est lu (lecture seule) ; tout ce qui s'écrit va dans un dossier d'essai neuf (GROK_DONNEES, classeur d'essai).
// Le service Python lancé par ce test est fermé à la fin (seulement s'il ne tournait pas avant).
'use strict';
const FUSEAU = process.env.WORKSHOP_TIMEZONE || require('../../../Workshop/Core/chemins.js').reglage('fuseau', undefined) || undefined; // fuseau de la machine, ou WORKSHOP_TIMEZONE (nom IANA)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const ESSAI = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-modele-'));
Object.assign(process.env, { GROK_CATALOGUE: path.join(ENGINE, 'Catalog'), GROK_DONNEES: ESSAI, GROK_CLASSEUR_DB: path.join(ESSAI, 'classeur.db'),
  GROK_CLASSEUR_SANS_EXPORT: '1', WORKSHOP_NOIDLE: '1' });
const REEL = process.argv.includes('--reel');
const PORT_TEST = 47961;

let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'ECHEC') + ' ' + m); if (!c) echecs++; };
const M = require('./moteur.js');
const { voixModele } = require('./galerie.js');

function poster(port, chemin, corps) {
  return new Promise((res, rej) => {
    const b = Buffer.from(JSON.stringify(corps));
    const r = http.request({ host: '127.0.0.1', port, path: chemin, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': b.length } }, x => {
      let t = ''; x.setEncoding('utf8'); x.on('data', d => { t += d; }); x.on('end', () => { try { res({ code: x.statusCode, o: JSON.parse(t) }); } catch (e) { res({ code: x.statusCode, o: { brut: t } }); } });
    });
    r.on('error', rej); r.end(b);
  });
}
// En-tête WAV : canaux, fréquence, durée (chunk data).
function wav(f) {
  const b = fs.readFileSync(f); if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let o = 12, fmt = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { canaux: b.readUInt16LE(o + 10), hz: b.readUInt32LE(o + 12), octetsSec: b.readUInt32LE(o + 16) };
    if (id === 'data' && fmt) return Object.assign(fmt, { duree: Math.min(n, b.length - o - 8) / fmt.octetsSec });
    o += 8 + n + (n % 2);
  }
  return null;
}
async function rejete(p) { try { await p; return null; } catch (e) { return e; } }

async function partieNode() {
  // bornes : ce que traiter() appliquera
  const b = M.bornes({ vitesse: 5, hauteur: -20, effet: 'xyz' });
  ok(b.vitesse === 1.6 && b.hauteur === -8 && b.effet === 'aucun', 'bornes : vitesse 1.6, hauteur -8, effet inconnu -> aucun (' + JSON.stringify(b) + ')');
  const d = M.bornes({});
  ok(d.vitesse === 1 && d.hauteur === 0 && d.effet === 'aucun', 'bornes : défauts 1 / 0 / aucun');
  ok(M.bornes({ vitesse: 0.1, hauteur: 3, effet: 'radio' }).vitesse === 0.6 && M.bornes({ hauteur: 3, effet: 'radio' }).effet === 'radio', 'bornes : vitesse 0.6 mini, effet connu gardé');
  // refus avant tout moteur (aucun service démarré)
  let e = await rejete(M.direModele({ modele: 'VM-X99-INCONNUE-02', texte: 'Hello.' }));
  ok(e && e.statut === 404 && e.cle === 'modeleInconnu', 'id inconnu refusé (404) : ' + (e && e.message));
  e = await rejete(M.direModele({ modele: '', texte: 'Hello.' }));
  ok(e && e.statut === 400, 'modele vide refusé (400)');
  e = await rejete(M.direModele({ modele: 'VM-F35-CLAIRE-02', texte: '  ' }));
  ok(e && e.statut === 400, 'texte vide refusé (400)');
  const v = voixModele('VM-F35-CLAIRE-02');
  ok(v && v.prompt && fs.existsSync(v.prompt.fichier) && v.prompt.texte.length > 10 && v.langue === 'en', 'VM-F35-CLAIRE-02 : invite retenue, texte, langue en');
  ok(voixModele('Voix de Grok') === null, 'une voix qui n\'est pas une voix modèle n\'est pas trouvée par voixModele');
  // la route, sur un serveur Voice Forge d'essai
  const srv = spawn(process.execPath, [path.join(__dirname, 'serveur.js')], { env: Object.assign({}, process.env, { WORKSHOP_PORT: String(PORT_TEST) }), stdio: 'ignore', windowsHide: true });
  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i++) { await new Promise(r => setTimeout(r, 250)); try { await poster(PORT_TEST, '/api/studio/rien', {}); pret = true; } catch (x) { /* pas encore */ } }
    ok(pret, 'serveur Voice Forge d\'essai démarré (port ' + PORT_TEST + ')');
    let r = await poster(PORT_TEST, '/api/studio/dire-modele', { modele: 'VM-X99-INCONNUE-02', texte: 'Hello.' });
    ok(r.code === 404 && /VM-X99-INCONNUE-02/.test(r.o.erreur || ''), 'route : id inconnu -> 404 lisible (' + r.o.erreur + ')');
    r = await poster(PORT_TEST, '/api/studio/dire-modele', { texte: 'Hello.' });
    ok(r.code === 400 && r.o.erreur, 'route : sans modele -> 400 (' + r.o.erreur + ')');
    r = await poster(PORT_TEST, '/api/studio/dire-modele', { modele: 'VM-F35-CLAIRE-02', texte: '' });
    ok(r.code === 400 && r.o.erreur, 'route : sans texte -> 400 (' + r.o.erreur + ')');
    await partiePersonnage(PORT_TEST);
  } finally { srv.kill(); }
}

// « Voix des personnages » : la voix modèle et ses réglages vont dans la composition (classeur d'essai), par composition.js.
async function partiePersonnage(port) {
  require('../../../Workshop/Core/personnages.js').ajouter({ nom: 'Essai Voix', numero: 1, qui: 'test' });
  const CO = require('../../../Workshop/Core/composition.js');
  // Un article d'essai (sous Grok_Engine, exigé par composition.js ; supprimé à la fin) et des réglages déjà là (yeux) qui doivent rester.
  const ART_REL = 'Tools/Characters/VoiceForge/.essai-article-' + process.pid, ART = path.join(ENGINE, ...ART_REL.split('/'));
  fs.mkdirSync(ART, { recursive: true }); fs.writeFileSync(path.join(ART, 'fiche.json'), JSON.stringify({ nom: 'Essai Voix', type: 'personnage' }));
  try {
  CO.composer('essai-voix', { article: ART_REL, reglages: { yeux: 'vert' } }, 'test');
  const auj = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  let r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-02', hauteur: -3, vitesse: 1.15, effet: 'radio', jeu: 'posée, la voix baisse sous pression', raison: 'claire et posée, comme sa bible' });
  ok(r.code === 200 && r.o.personnage && r.o.personnage.modele === 'VM-F35-CLAIRE-02', 'voix-personnage : enregistrée (' + (r.o.erreur || r.code) + ')');
  let c = CO.composition('essai-voix');
  ok(c.voix === 'Catalog/Characters/Voices/Base/VM-F35-CLAIRE-02', 'composition.voix = chemin de la voix modèle (' + c.voix + ')');
  const v = c.reglages.voix || {};
  ok(v.modele === 'VM-F35-CLAIRE-02' && v.hauteur_demi_tons === -3 && v.vitesse === 1.15 && v.effet === 'radio' && v.jeu === 'posée, la voix baisse sous pression', 'reglages.voix complets : ' + JSON.stringify(v));
  ok(v.depuis === auj && v.raison === 'claire et posée, comme sa bible', 'reglages.voix : depuis = ' + auj + ' (machine), raison gardée (' + v.depuis + ')');
  ok(c.reglages.yeux === 'vert', 'fusion : les autres réglages restent (yeux = ' + c.reglages.yeux + ')');
  ok(c.qui === 'voiceforge', 'auteur passé à composer : voiceforge (' + c.qui + ')');
  ok(r.o.ecrit && r.o.ecrit.voix === c.voix && r.o.ecrit.reglages_voix && r.o.ecrit.reglages_voix.depuis === auj, 'réponse : ce qui a été écrit (voix, réglages)');
  const fiche = JSON.parse(fs.readFileSync(path.join(ART, 'fiche.json'), 'utf8'));
  ok(r.o.export && r.o.export.exporte === true && r.o.export.fiche === ART_REL + '/fiche.json' && fiche.personnage.voix === c.voix && fiche.personnage.reglages.yeux === 'vert', 'fiche.json de l’article exportée (' + JSON.stringify(r.o.export) + ')');
  // depuis : gardé si la même voix modèle est réenregistrée ; aujourd'hui si la voix change
  db0().prepare("UPDATE composition SET reglages = json_set(reglages, '$.voix.depuis', '2026-01-02') WHERE personnage_id = 'essai-voix'").run();
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-02', hauteur: -2, vitesse: 1.15, effet: 'radio', jeu: 'x' });
  c = CO.composition('essai-voix');
  ok(r.code === 200 && c.reglages.voix.depuis === '2026-01-02' && c.reglages.voix.raison === null, 'même voix : depuis d’origine gardé, raison vide = null (' + JSON.stringify(c.reglages.voix) + ')');
  // voix non approuvée : refusée sans confirmer, acceptée avec ; la voix change -> depuis = aujourd'hui
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-01' });
  ok(r.code === 400 && r.o.cle === 'nonApprouvee' && /VM-F35-CLAIRE-01/.test(r.o.erreur || ''), 'voix non approuvée refusée sans confirmer (' + r.o.erreur + ')');
  ok(CO.composition('essai-voix').reglages.voix.modele === 'VM-F35-CLAIRE-02', 'refus : rien n’a été écrit');
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-01', confirmer: true });
  c = CO.composition('essai-voix');
  ok(r.code === 200 && c.reglages.voix.modele === 'VM-F35-CLAIRE-01' && c.reglages.voix.depuis === auj && c.reglages.yeux === 'vert', 'voix non approuvée acceptée avec confirmer ; nouvelle voix -> depuis = aujourd’hui');
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-02', hauteur: -3, vitesse: 1.15, effet: 'radio', jeu: 'posée, la voix baisse sous pression' });
  ok(c.criteres.find(x => x.cle === 'voix').fait, 'critère « Voix par défaut » coché');
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-F35-CLAIRE-02', hauteur: 99, vitesse: 0, effet: 'xyz', jeu: '' });
  c = CO.composition('essai-voix');
  ok(r.code === 200 && c.reglages.voix.hauteur_demi_tons === 8 && c.reglages.voix.vitesse === 0.6 && c.reglages.voix.effet === 'aucun', 'bornes appliquées avant d’enregistrer : ' + JSON.stringify(c.reglages.voix));
  const db = require('../../../Workshop/Core/classeur.js').ouvrir(), h = db.prepare("SELECT count(*) n FROM historique_composition WHERE personnage_id = 'essai-voix' AND champ = 'reglages'").get().n;
  ok(h === 6, 'historique : chaque réglage gardé (' + h + ')');
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'essai-voix', modele: 'VM-X99-INCONNUE-02' });
  ok(r.code === 404, 'voix modèle inconnue -> 404 (' + r.o.erreur + ')');
  r = await poster(port, '/api/studio/voix-personnage', { modele: 'VM-F35-CLAIRE-02' });
  ok(r.code === 400, 'sans personnage -> 400 (' + r.o.erreur + ')');
  r = await poster(port, '/api/studio/voix-personnage', { personnage: 'personne-inconnue', modele: 'VM-F35-CLAIRE-02' });
  ok(r.code === 404, 'personnage inconnu -> 404 (' + r.o.erreur + ')');
  const l = await new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: '/api/studio/personnages' }, x => { let t = ''; x.on('data', d => { t += d; }); x.on('end', () => res(JSON.parse(t))); }).on('error', rej));
  const p = (l.personnages || []).find(x => x.id === 'essai-voix');
  ok(p && p.modele === 'VM-F35-CLAIRE-02' && p.reglages && p.reglages.hauteur === 8 && p.reglages.effet === 'aucun', 'GET personnages : voix et réglages relus (' + JSON.stringify(p) + ')');
  } finally { fs.rmSync(ART, { recursive: true, force: true }); }
}
const db0 = () => require('../../../Workshop/Core/classeur.js').ouvrir();

// Le PID qui écoute sur le port du service « modèle », seulement si c'est bien serveur_modele.py.
function pidService(port) {
  try {
    const l = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)
      .find(x => new RegExp('127\\.0\\.0\\.1:' + port + '\\s.*LISTENING').test(x));
    const pid = l && l.trim().split(/\s+/).pop();
    if (!pid) return null;
    const cmd = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Process -Filter "ProcessId=' + Number(pid) + '").CommandLine'], { encoding: 'utf8', windowsHide: true });
    return /serveur_modele\.py/.test(cmd) ? Number(pid) : null;
  } catch (e) { return null; }
}

async function partieReelle() {
  const port = parseInt(process.env.VOICEFORGE_MODELE_PORT || '47868', 10);
  const avant = (await M.etat()).modele;
  if (avant) console.log('(le service « modèle » tournait déjà : il ne sera pas fermé)');
  const t0 = Date.now();
  try {
    const r = await M.direModele({ modele: 'VM-F35-CLAIRE-02', texte: 'The gate closes at midnight, so you had better hurry.', hauteur: 0, vitesse: 1.0, effet: 'aucun' });
    const p = r.prises && r.prises[0], w = p && fs.existsSync(p.fichier) ? wav(p.fichier) : null;
    ok(!!w, 'WAV écrit : ' + (p && p.fichier));
    ok(w && w.duree > 1, 'durée > 1 s (' + (w && w.duree.toFixed(2)) + ' s)');
    ok(w && w.canaux === 1 && w.hz === 48000, 'mono 48 kHz (' + (w && w.canaux + ' canal, ' + w.hz + ' Hz') + ')');
    ok(path.resolve(p.fichier).startsWith(path.resolve(ESSAI)), 'sortie dans le dossier d\'essai');
    ok(r.appareil === 'cuda' || r.appareil === 'cpu', 'appareil : ' + r.appareil);
    console.log('appareil ' + r.appareil + ', graine ' + r.graine + ', génération ' + r.secondes + ' s, total ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  } catch (e) { ok(false, 'génération réelle : ' + e.message); }
  if (!avant) {
    const pid = pidService(port);
    if (pid) { try { process.kill(pid); console.log('service « modèle » fermé (PID ' + pid + ')'); } catch (e) { console.log('fermeture du service : ' + e.message); } }
  }
}

(async () => {
  await partieNode();
  if (REEL) await partieReelle();
  try { fs.rmSync(ESSAI, { recursive: true, force: true }); } catch (e) { /* dossier d'essai : tant pis */ }
  console.log(echecs ? echecs + ' échec(s)' : 'Tout est bon.');
  process.exit(echecs ? 1 : 0);
})();
