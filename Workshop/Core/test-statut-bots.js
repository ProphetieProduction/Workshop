// Test : la face d'un bot suit taches.db, et rien d'autre (Steve, 22 nov. 2026).   node Workshop/Core/test-statut-bots.js
// Base TEMPORAIRE (GROK_TACHES_DB dans %TEMP%) ; une instance d'essai de l'Accueil (port libre) lit la même base.
// Une tâche d'Alpha change d'état dans la base -> son statut change dans noyau/statut-bots.js, GET /api/statuts-bots, GET /api/bureau
// et le flux en direct /api/flux (ce que la page dessine : éveillé / endormi). Une passe « claude -p » qui le nomme ne le réveille pas.
// Les vrais taches.db et taches-export.json ne sont jamais ouverts (empreintes vérifiées).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VRAI = require('./chemins.js').DONNEES_DEFAUT;
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vrais = ['taches.db', 'taches-export.json'].map(n => [n, empreinte(path.join(VRAI, n))]);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-statut-bots-'));
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1',
  ACCUEIL_TEMOIN_CLI: '^aucun-cli-en-essai\.exe$' }); // ni les vrais CLI de ce PC
const ET = require('./etats.js'), S = ET.STATUT_BOT;
const T = require('./taches.js');
const SB = require('./statut-bots.js');
const ACCUEIL = path.join(__dirname, '..', 'accueil');
const dodo = ms => new Promise(r => setTimeout(r, ms));
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
let port;
const get = chemin => new Promise((ok, ko) => http.get({ host: '127.0.0.1', port, path: chemin, headers: { Host: '127.0.0.1:' + port } }, res => {
  let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { try { ok({ code: res.statusCode, j: JSON.parse(t) }); } catch (e) { ko(e); } }); }).on('error', ko));
const BOTS = 'alpha:Alpha,bravo:Bravo';
let ok = 0; const cas = nom => { ok++; console.log('ok   ' + nom); };

// Règle pure (etats.js) : seule une passe ouverte dans taches.db met au travail (T-000645)
{ const EC = [ET.TACHE.EN_COURS];
  assert.strictEqual(S.depuis([], 0, 1), S.TRAVAILLE, 'une passe ouverte : au travail');
  assert.strictEqual(S.depuis([ET.TACHE.EN_COURS, ET.TACHE.BLOQUEE], 3, 1), S.TRAVAILLE, 'passe ouverte : au travail même avec question');
  assert.strictEqual(S.depuis(EC, 0, 0), S.REPOS, 'tâche en cours sans passe : au repos (aucun autre signe)');
  assert.strictEqual(S.depuis(EC, 1, 0), S.ATTENTE, 'tâche en cours sans passe mais question ouverte : attente');
  assert.strictEqual(S.depuis([ET.TACHE.BLOQUEE], 0, 0), S.ATTENTE);
  assert.strictEqual(S.depuis([], 1, 0), S.ATTENTE);
  assert.strictEqual(S.depuis([ET.TACHE.FINIE, ET.TACHE.RECUE, ET.TACHE.ENVOYEE], 0, 0), S.REPOS);
  assert.strictEqual(S.depuis([], 0), S.REPOS, 'passes inconnues : repos (plus aucune ancienne règle)');
  // deriver : un bot sans tâche, nommé dans bots, est jugé ; la passe passe par la clé
  const M = SB.deriver([{ role: 'specialiste:faces', etat: ET.TACHE.EN_COURS, id: 'T1', titre: 'x' }, { pris_par: 'bravo', role: null, etat: ET.TACHE.BLOQUEE, id: 'T3', titre: 'y' }], [],
    { passes: { bravo: [{ id: 'P-1', tache: 'T2', bail: '2099-01-01T00:00:00Z' }] }, bots: ['assistant', 'alpha', 'bravo'], roles: { 'specialiste:faces': 'alpha' } });
  assert.strictEqual(M.assistant.statut, S.REPOS); assert.strictEqual(M.alpha.statut, S.REPOS); assert.strictEqual(M.bravo.statut, S.TRAVAILLE);
  assert.strictEqual(M.bravo.passes[0].id, 'P-1');
  assert.strictEqual(M.alpha.nEnCours, 1, 'tâche du rôle unique d\'Alpha : à lui'); assert.strictEqual(M.bravo.nBloquees, 1, 'tâche tenue (pris_par) : à Bravo');
}
cas('présence : passe ouverte = au travail ; sinon question ou bloquée = attente ; sinon repos');

// Contacts : écrits par la ligne de commande d'un bot, jamais pour Steve ni le Workshop
{ assert.strictEqual(T.noterContact('Delta', 'essai'), true); assert.strictEqual(T.noterContact('steve', 'essai'), false); assert.strictEqual(T.noterContact('atelier', 'essai'), false);
  const C = T.contacts(); assert.ok(C.delta && C.delta.commande === 'essai'); assert.ok(!C.steve && !C.atelier);
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'mes', '--qui', 'kilo'], { env: process.env, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr); assert.strictEqual(T.contacts()['kilo'].commande, 'taches mes'); }
cas('contacts : taches.js mes --qui kilo note « kilo » ; steve et atelier jamais notés');

// Une tâche ne porte plus un nom de bot (T-000760) : Alpha tient le rôle unique specialiste:faces, sa tâche porte ce rôle.
require('./genie.js').ecrireBot('alpha', { role: 'specialiste:faces' });
const A = T.ajouter({ projet: 'grok-engine', titre: 'Faces synchronisées avec la base', demandeur: 'steve', role: 'specialiste:faces', source: 'chat' }).id;
T.ajouter({ projet: 'grok-engine', titre: 'Une autre tâche', demandeur: 'steve', source: 'chat' });
T.fermer();

(async () => {
  port = await portLibre();
  // Disposition d'essai : un seul poste, celui d'Alpha (jamais la disposition de l'installation).
  const POSTES_ESSAI = path.join(DIR, 'postes-essai.js');
  fs.writeFileSync(POSTES_ESSAI, "window.POSTES = { monde: { largeur: 3600, hauteur: 1800, depart: 'zone' }, couches: { fond: null, postes: [], personnages: [] }, zones: [{ id: 'zone', x: 70, y: 70, l: 520, h: 640, titre: 'Essai' }], postes: [{ id: 'alpha', zone: 'zone', x: 300, y: 300, bot: { cle: 'alpha', tete: 'carre', couleur: '#6fd3a8', detail: '#2f6f5a', dx: 0, dy: 0 } }] };");
  const env = Object.assign({}, process.env, {
    WORKSHOP_POSTES: POSTES_ESSAI, WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_POKES: path.join(DIR, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(DIR, 'absent.json'),
    ACCUEIL_PUBLIES: path.join(DIR, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(DIR, 'webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_CONFLITS: path.join(DIR, 'conflits.json'),
    GROK_DONNEES: path.join(DIR, 'donnees'), GROK_PALIERS: path.join(DIR, 'prophetie'),
    ACCUEIL_PASSES: 'node claude.exe -p Alpha fait une passe de code', // une passe « claude -p » au nom d'Alpha : ne doit PAS le réveiller
  });
  fs.mkdirSync(env.GROK_DONNEES); fs.mkdirSync(env.GROK_PALIERS);
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: ACCUEIL, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  let flux = null;
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(400); pret = await get('/api/ping').then(r => r.code === 200, () => false); }
    assert.ok(pret, "l'instance d'essai ne répond pas : " + sortie);

    // Flux en direct : on garde le dernier état d'Alpha que la page recevrait.
    let fluxAlpha = null;
    flux = http.get({ host: '127.0.0.1', port, path: '/api/flux', headers: { Host: '127.0.0.1:' + port } }, res => {
      let b = ''; res.setEncoding('utf8');
      res.on('data', x => { b += x; let i; while ((i = b.indexOf('\n\n')) >= 0) { const bloc = b.slice(0, i); b = b.slice(i + 2);
        const m = /^data: (.*)$/m.exec(bloc); if (!m) continue; try { const d = JSON.parse(m[1]); if (d.bots && d.bots.alpha) fluxAlpha = d.bots.alpha.etat; } catch (e) { /* battement */ } } });
    });
    const partout = async (attendu, quoi) => {
      assert.strictEqual(SB.de(SB.statuts(), 'alpha').statut, attendu, quoi + ' : statut-bots.js'); T.fermer();
      const s = await get('/api/statuts-bots'); assert.strictEqual(s.code, 200); assert.strictEqual(SB.de(s.j.bots, 'alpha').statut, attendu, quoi + ' : /api/statuts-bots');
      const b = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); assert.strictEqual(b.code, 200);
      assert.strictEqual(b.j.bots.alpha.etat, attendu, quoi + ' : /api/bureau'); assert.strictEqual(b.j.bots.alpha.statutSource, 'taches.db');
      let vu = false; for (let k = 0; k < 50 && !vu; k++) { vu = fluxAlpha === attendu; if (!vu) await dodo(100); } // l'observateur voit le signal d'export
      assert.ok(vu, quoi + ' : /api/flux a envoyé ' + fluxAlpha + ' au lieu de ' + attendu);
      assert.strictEqual(await premierFlux(), attendu, quoi + ' : /api/flux, état complet à la connexion (page qu\'on ouvre)');
      return b.j.bots.alpha;
    };
    const changer = (action, note) => { T.changer(A, action, 'alpha', note); T.fermer(); };
    // Une page qu'on ouvre : le premier événement du flux (état complet) doit déjà suivre la base.
    function premierFlux() {
      return new Promise((ok, ko) => { const r = http.get({ host: '127.0.0.1', port, path: '/api/flux', headers: { Host: '127.0.0.1:' + port } }, res => {
        let b = ''; res.setEncoding('utf8');
        res.on('data', x => { b += x; const m = /^data: (\{.*"complet":true.*\})$/m.exec(b); if (m) { r.destroy(); const d = JSON.parse(m[1]); ok(d.bots && d.bots.alpha ? d.bots.alpha.etat : '(absent)'); } });
      }); r.on('error', () => {}); setTimeout(() => ko(new Error('flux muet')), 5000); });
    }

    let b = await partout(S.REPOS, 'envoyée');
    assert.strictEqual(b.nPasses, 1, 'la passe « claude -p » est bien vue par bureau()'); assert.strictEqual(b.actif, false);
    cas('tâche envoyée : Alpha au repos partout (une passe « claude -p » à son nom ne le réveille pas)');
    changer('recue'); await partout(S.REPOS, 'reçue'); cas('reçue : toujours au repos (il ne travaille pas encore dessus)');
    changer('prendre'); b = await partout(S.TRAVAILLE, 'en cours');
    assert.deepStrictEqual(b.enCours.map(x => x.id), [A]); assert.strictEqual(b.actif, true);
    cas('prendre -> en cours : Alpha au travail (base, API, flux), sa tâche dans enCours');
    changer('bloquer', 'attend une clé'); b = await partout(S.ATTENTE, 'bloquée');
    assert.deepStrictEqual(b.bloquees.map(x => x.id), [A]); assert.strictEqual(b.enCours.length, 0);
    cas('bloquer -> bloquée : Alpha en attente, la tâche dans bloquees');
    changer('prendre'); await partout(S.TRAVAILLE, 'reprise');
    changer('finir', 'fait'); b = await partout(S.REPOS, 'finie');
    assert.deepStrictEqual(b.finies.map(x => x.id), [A]);
    cas('reprendre puis finir -> finie : au travail, puis au repos (la finie attend Steve, pas le bot)');
    const q = T.questionBot({ de: 'Alpha', question: 'Quelle couleur pour le bouton ?' }); T.fermer();
    b = await partout(S.ATTENTE, 'question'); assert.deepStrictEqual(b.questions.map(x => x.id), [q.id]);
    T.repondre(q.id, 'Bleu', 'steve'); T.fermer(); await partout(S.REPOS, 'question répondue');
    cas('question ouverte d\'Alpha -> en attente ; répondue -> au repos');
    const c = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); assert.strictEqual(c.j.bots.bravo.etat, S.REPOS);
    cas('Bravo (aucune tâche à elle : la tâche de palier ouvrier n\'est à personne tant qu\'elle n\'est pas prise) reste au repos');
    // Compteurs du haut de l'Accueil (À faire · En cours · À valider) : comptés dans la base, exactement les colonnes de /api/wishlist.
    const compteFlux = () => new Promise((ok, ko) => { const r = http.get({ host: '127.0.0.1', port, path: '/api/flux', headers: { Host: '127.0.0.1:' + port } }, res => {
      let b = ''; res.setEncoding('utf8');
      res.on('data', x => { b += x; const m = /^data: (\{.*"complet":true.*\})$/m.exec(b); if (m) { r.destroy(); ok(JSON.parse(m[1]).wishlist); } });
    }); r.on('error', () => {}); setTimeout(() => ko(new Error('flux muet')), 5000); });
    const compteBase = async () => { const w = await get('/api/wishlist'); const C = w.j.colonnes; return { afaire: C.afaire.length, encours: C.encours.length, bloquees: (C.bloquees || []).length, avalider: C.avalider.length }; };
    let cf = await compteFlux(); assert.deepStrictEqual(cf, await compteBase()); assert.deepStrictEqual(cf, { afaire: 1, encours: 0, bloquees: 0, avalider: 1 }, 'Bravo envoyée, Alpha finie');
    T.changer(A, 'valider', 'steve'); T.fermer(); await dodo(200);
    cf = await compteFlux(); assert.deepStrictEqual(cf, await compteBase());
    cas('compteurs du haut (flux à la connexion) = colonnes de la base (/api/wishlist), aussi après un changement');
    for (const [n, h] of vrais) assert.strictEqual(empreinte(path.join(VRAI, n)), h, 'vrai ' + n + ' modifié');
    cas('vrais taches.db, taches-export.json : intacts');
    console.log(ok + ' cas ok');
  } catch (e) { console.error('ÉCHEC : ' + (e && e.stack || e) + '\n--- sortie du serveur ---\n' + sortie.slice(-2000)); process.exitCode = 1; }
  finally { if (flux) flux.destroy(); srv.kill(); T.fermer(); await dodo(300); try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ } }
})();