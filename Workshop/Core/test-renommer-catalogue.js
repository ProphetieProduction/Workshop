// TriCatalogue : le renommage s'annule, et les gestes encore annulables suivent le nouveau chemin du dossier (tc158dd9277, 22 nov. 2026).
//   node Workshop/Core/test-renommer-catalogue.js   (catalogue d'essai dans %TEMP%, jamais un vrai catalogue)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const { spawn } = require('child_process');
const ENGINE = path.resolve(__dirname, '..', '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-renommer-')), RAC = path.join(DIR, 'Catalog'), OBJ = path.join(RAC, 'Objets');
fs.mkdirSync(path.join(OBJ, 'Chaise'), { recursive: true });
fs.writeFileSync(path.join(OBJ, 'Chaise', 'fiche.json'), JSON.stringify({ nom: 'Chaise', statut: 'a-valider' }));
fs.writeFileSync(path.join(OBJ, 'Chaise', 'Chaise.glb'), 'x');
const libre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
let port, srv, sortie = '', ok = 0;
const post = (p, b) => new Promise((res, ko) => { const d = Buffer.from(JSON.stringify(b || {}));
  const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { Host: '127.0.0.1:' + port, 'Content-Type': 'application/json', 'Content-Length': d.length } }, x => {
    let t = ''; x.setEncoding('utf8'); x.on('data', c => t += c); x.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } res({ code: x.statusCode, j }); }); });
  r.on('error', ko); r.end(d); });
const fiche = d => JSON.parse(fs.readFileSync(path.join(OBJ, d, 'fiche.json'), 'utf8'));
const existe = d => fs.existsSync(path.join(OBJ, d));
const cas = s => { ok++; console.log('ok   ' + s); };
(async () => { try {
  port = await libre();
  srv = spawn(process.execPath, [path.join(require('./chemins.js').PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'serveur.js')], { env: Object.assign({}, process.env, { TRI_ROOTS: RAC, TRI_JOURNAL: path.join(DIR, 'journal.txt'), TRI_PORT: String(port), WORKSHOP_PORT: String(port), TRI_NOIDLE: '1' }), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  let pret = false; for (let i = 0; i < 50 && !pret; i++) { await dodo(200); pret = await post('/api/annuler').then(r => r.code === 200, () => false); }
  assert.ok(pret, sortie);

  let r = await post('/api/renommer', { chemin: path.join(OBJ, 'Chaise'), nom: 'Fauteuil rouge' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.ok(existe('Fauteuil-rouge') && !existe('Chaise'));
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'renommer', JSON.stringify(r.j));
  assert.ok(existe('Chaise') && !existe('Fauteuil-rouge')); assert.strictEqual(fiche('Chaise').nom, 'Chaise');
  assert.ok(!(fiche('Chaise').historique || []).some(h => h.action === 'renommé'), 'la ligne « renommé » est retirée');
  assert.strictEqual(r.j.chemin, path.join(OBJ, 'Chaise')); assert.strictEqual(r.j.nom, 'Chaise');
  cas('renommer puis annuler : nom de la fiche et nom du dossier reviennent, la ligne d\'historique part');

  r = await post('/api/garder', { chemin: path.join(OBJ, 'Chaise') }); assert.strictEqual(r.code, 200); assert.strictEqual(fiche('Chaise').statut, 'retenu');
  r = await post('/api/renommer', { chemin: path.join(OBJ, 'Chaise'), nom: 'Tabouret' }); assert.ok(existe('Tabouret'));
  r = await post('/api/garder', { chemin: path.join(OBJ, 'Tabouret') }); assert.strictEqual(r.code, 200);
  r = await post('/api/renommer', { chemin: path.join(OBJ, 'Tabouret'), nom: 'Banc' }); assert.ok(existe('Banc') && !existe('Tabouret'));
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'renommer'); assert.ok(existe('Tabouret'));
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'garder'); assert.strictEqual(r.j.chemin, path.join(OBJ, 'Tabouret'), 'le geste suit le dossier renommé');
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'renommer'); assert.ok(existe('Chaise') && !existe('Tabouret'));
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'garder', JSON.stringify(r.j)); assert.strictEqual(r.j.ok, true); assert.strictEqual(fiche('Chaise').statut, 'a-valider');
  assert.strictEqual(r.j.chemin, path.join(OBJ, 'Chaise'));
  cas('gestes en attente : ils suivent chaque renommage (aller et retour) ; tout s\'annule dans l\'ordre jusqu\'au statut de départ');

  fs.mkdirSync(path.join(OBJ, 'Lampe')); fs.writeFileSync(path.join(OBJ, 'Lampe', 'fiche.json'), JSON.stringify({ nom: 'Lampe' }));
  r = await post('/api/renommer', { chemin: path.join(OBJ, 'Chaise'), nom: 'Lampe' }); assert.strictEqual(r.code, 200); assert.ok(existe('Chaise'), 'nom de dossier pris : dossier inchangé');
  assert.strictEqual(fiche('Chaise').nom, 'Lampe');
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'renommer'); assert.strictEqual(fiche('Chaise').nom, 'Chaise'); assert.strictEqual(fiche('Lampe').nom, 'Lampe');
  cas('dossier au nom déjà pris : seule la fiche change, et l\'annulation la remet sans toucher l\'autre article');

  r = await post('/api/renommer', { chemin: path.join(OBJ, 'Chaise'), nom: 'Pouf' });
  fs.mkdirSync(path.join(OBJ, 'Chaise')); fs.writeFileSync(path.join(OBJ, 'Chaise', 'fiche.json'), JSON.stringify({ nom: 'Autre chaise' }));
  r = await post('/api/annuler'); assert.strictEqual(r.code, 500); assert.match(r.j.erreur, /déjà pris|already taken/); assert.ok(existe('Pouf'));
  fs.rmSync(path.join(OBJ, 'Chaise'), { recursive: true });
  r = await post('/api/annuler'); assert.strictEqual(r.j.type, 'renommer'); assert.ok(existe('Chaise') && !existe('Pouf'));
  cas('ancien nom repris entre-temps : refus clair, rien n\'est écrasé, le geste reste annulable');
  console.log(ok + ' cas ok');
} catch (e) { console.error('ÉCHEC : ' + e.stack + '\n' + sortie.slice(-1500)); process.exitCode = 1; }
finally { if (srv) srv.kill(); await dodo(300); try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows */ } } })();