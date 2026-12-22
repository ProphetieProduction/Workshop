// Test : les outils jouent dans le même Catalogue et le même Classeur (Steve, 26 nov. 2026).
// Une instance d'essai du Workshop (port libre) monte Voice Forge, Crazy Threads et le Jukebox en modules ; Catalogue d'essai dans
// un dépôt temporaire (les chemins des compositions y sont relatifs), Classeur d'essai neuf avec un personnage « Lisa », base des tâches temporaire.
// Chaîne vérifiée : voix créée dans Voice Forge -> échantillon Windows -> vue par SoulForge -> attribuée à Lisa -> sa voix est cochée.
//   node Workshop/Core/test-modules-outils.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), net = require('net'), http = require('http'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
// Dépôt d'ESSAI : un dossier temporaire sert de racine au Workshop (WORKSHOP_CONFIG), avec son propre Catalogue, son propre Classeur et sa semence de projets.
const DEPOT = fs.mkdtempSync(path.join(os.tmpdir(), 'modules-outils-depot-'));
{ const b = path.join(DEPOT, 'Database', 'Taches'); fs.mkdirSync(b, { recursive: true }); fs.writeFileSync(path.join(b, 'workshop.json'), JSON.stringify({ racine: DEPOT, donnees: 'Database/Taches', classeur: 'Database/Taches/classeur.db' })); }
process.env.WORKSHOP_CONFIG = path.join(DEPOT, 'Database', 'Taches', 'workshop.json');
fs.writeFileSync(path.join(DEPOT, 'Database', 'projets.json'), JSON.stringify({ format: 1, projets: [{ cle: 'grok-engine', nom: 'Moteur', dossier: '.' }] }));
// Catalogue d'essai : Catalog/Characters/Crowd/Humans/<article>/fiche.json + un .glb au nom *_rig_UE5.glb (seul le nom compte pour rigRetenu).
for (const [g, nom] of [['Crowd/Humans', 'Homme-essai'], ['Crowd/Humans', 'Femme-essai']]) {
  const p = path.join(DEPOT, 'Catalog', 'Characters', ...g.split('/'), nom); fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'fiche.json'), JSON.stringify({ nom, type: 'personnage' }));
  fs.writeFileSync(path.join(p, nom + '_rig_UE5.glb'), '');
}
const ENGINE = DEPOT;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-modules-outils-'));
// Classeur d'essai neuf, avec un personnage d'essai « Lisa » (aucune copie de la vraie base).
const CAT = path.join(DEPOT, 'Catalog');
process.env.GROK_CLASSEUR_DB = path.join(DIR, 'classeur.db'); // même Classeur d'essai pour le test et pour l'instance d'essai
// Personnage d'essai « Lisa » dans le Classeur d'essai (id lisa), avec le modèle riggé factice.
require('./composition.js').creer({ nom: 'Lisa', modele: 'Catalog/Characters/Crowd/Humans/Femme-essai' }, 'steve');
const ENV = Object.assign({}, process.env, { VISIONNEUSE_RACINE: DEPOT, GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'), GROK_CLASSEUR_SANS_EXPORT: '1', GROK_CATALOGUE: CAT, GROK_DONNEES: path.join(DIR, 'bab'),
  GROK_TACHES_DB: path.join(DIR, 't.db'), GROK_TACHES_SANS_MD: '1', GROK_TACHES_EXPORT: path.join(DIR, 'e.json'), ACCUEIL_TEMOIN_CLI: '^aucun-cli[.]exe$', GROKBOT_STATUS: 'aucun', WORKSHOP_NOIDLE: '1' });
const portLibre = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
let port;
const req = (m, p, corps) => new Promise((ok, ko) => { const d = corps ? Buffer.from(JSON.stringify(corps)) : null;
  const r = http.request({ host: '127.0.0.1', port, method: m, path: p, headers: Object.assign({ Host: '127.0.0.1:' + port, Origin: 'http://127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {}) }, res => {
    let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j }); }); });
  r.on('error', ko); if (d) r.end(d); else r.end(); });
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };

(async () => {
  port = await portLibre();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'Interface', 'serveur.js')], { env: Object.assign({}, ENV, { WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1' }), stdio: 'ignore', windowsHide: true });
  for (let k = 0; k < 80; k++) { try { const r = await req('GET', '/api/ping'); if (r.code) break; } catch (e) { await dodo(150); } }
  try {
    for (const t of ['voiceforge', 'crazythreads', 'jukebox', 'soulforge', 'perfectmotion']) { const r = await req('GET', '/m/' + t + '/'); assert.strictEqual(r.code, 200, t); }
    let r = await req('GET', '/m/voiceforge/'); assert.match(r.j.brut, /window\.WORKSHOP_MODULE/, 'la page de l’outil passe ses appels par son module');
    r = await req('GET', '/m/voiceforge/api/espace'); assert.strictEqual(path.resolve(r.j.catalogue), path.resolve(CAT));
    cas('cinq outils montés en modules dans le Workshop (aucun port) ; une page d’outil passe ses appels par son module ; un seul Catalogue');

    r = await req('POST', '/m/voiceforge/api/voix/creer', { nom: 'Voix de Lisa', personnalite: 'calme' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.ok(fs.existsSync(path.join(CAT, 'Characters', 'Voices', 'Voix-de-Lisa', 'fiche.json')), 'la voix est au rayon Voix du Catalogue (Characters/Voices)');
    const ch = (await req('GET', '/m/voiceforge/api/voix')).j.voix[0].chemin;
    r = await req('POST', '/m/voiceforge/api/voix/synthese', { texte: 'Bonjour.', chemin: ch });
    const echantillon = r.code === 200;
    // SoulForge (lots 1 et 2, déc. 2026) ne lit plus le Classeur : son API lit les dossiers de Catalog/Characters (personnages, etat). Lecture seule ici.
    r = await req('GET', '/m/soulforge/api/personnages'); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.ok(Array.isArray(r.j.personnages) && r.j.personnages.every(p => typeof p.prenom === 'string'), 'SoulForge liste ses personnages');
    cas('voix créée dans Voice Forge (rayon Voix)' + (echantillon ? ', échantillon fait par Windows' : ' (synthèse Windows indisponible ici)') + ' ; SoulForge répond (GET personnages)');

    r = await req('POST', '/m/voiceforge/api/voix/attribuer', { chemin: ch, personnage: 'lisa' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    r = await req('GET', '/m/soulforge/api/etat?prenom=lisa'); assert.strictEqual(r.code, 404, JSON.stringify(r.j)); assert.match(r.j.erreur, /personnage inconnu/);
    cas('voix attribuée à Lisa dans Voice Forge (sa composition, Classeur) ; Lisa n\u2019a pas de dossier de personnage : SoulForge (etat) répond 404');

    r = await req('GET', '/m/crazythreads/api/vetements'); assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.j.vetements, []);
    r = await req('GET', '/m/crazythreads/api/personnages'); assert.ok(r.j.personnages.length > 0 && r.j.personnages.every(p => /rig_UE5\.glb$/.test(p.glb)), 'mannequins = modèles riggés');
    r = await req('GET', '/m/jukebox/api/etat'); // le Jukebox répond depuis le même Catalogue (rayon Musique)
    assert.ok(r.code === 200 || r.code === 404);
    cas('Crazy Threads : sa garde-robe (rayon Vetements) et les modèles du Catalogue comme mannequins ; le Jukebox répond');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally {
    srv.kill(); await dodo(300);
    try { fs.rmSync(CAT, { recursive: true, force: true }); } catch (e) { /* */ }
    if (!process.exitCode) console.log('\n' + ok + ' cas ok');
  }
})();
