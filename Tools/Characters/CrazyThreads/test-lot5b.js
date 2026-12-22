// Lot 5b. Node, sans Unreal et sans GPU.
// A5 : chaque raison de repli est dite. Le nom « Boxer gris » n'est plus dans la lib.
// B3 : garder, éliminer, à corriger et annuler passent par le tronc (page, commande, tri).
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const PY = process.env.CT_PYTHON || 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe';
const CLI = path.join(__dirname, 'crazythreads.py');
const PHOTO = path.join(__dirname, 'essai-lot5a', 'tshirt_boxer_reference.jpg');

let nOk = 0;
const cas = (m) => { nOk++; console.log('ok   ' + m); };

function cli(commande, entree, extra) {
  const cat = fs.mkdtempSync(path.join(os.tmpdir(), 'lot5b-cat-'));
  const env = Object.assign({}, process.env, {
    GROK_CATALOGUE: cat, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8',
    HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
  }, extra || {});
  delete env.CT_SANS_SEGFORMER;
  delete env.CT_MODELE;
  delete env.CT_PY_COMFY;
  Object.assign(env, extra || {});
  return new Promise((ok, ko) => {
    const args = ['-B', '-X', 'utf8', CLI, commande, '--json', '--origine', 'cli', '--entree', '-'];
    const p = spawn(PY, args, { cwd: ENGINE, env, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => {});
    const timer = setTimeout(() => { p.kill(); ko(new Error('délai ' + commande)); }, 60000);
    p.on('close', () => {
      clearTimeout(timer);
      try { fs.rmSync(cat, { recursive: true, force: true }); } catch (e) { /* */ }
      const line = String(out).trim().split(/\r?\n/).pop() || '';
      try { ok(JSON.parse(line)); }
      catch (e) { ko(new Error(commande + ' illisible\n' + out.slice(0, 500) + '\n' + err.slice(0, 500))); }
    });
    p.stdin.end(JSON.stringify(entree || {}));
  });
}

async function main() {
  const lib = fs.readFileSync(path.join(__dirname, 'crazythreads_lib.py'), 'utf8');
  assert.strictEqual(lib.includes('Boxer gris'), false, 'la lib nomme encore Boxer gris');
  assert.ok(lib.includes('("boxer", "SousVetementBas")'), 'le mot boxer reste une famille, pas un nom de photo');
  cas('A5 la lib ne contient plus le nom Boxer gris');

  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const fn = html.slice(html.indexOf('function texteMethode'), html.indexOf('function dessinerMethode'));
  assert.ok(fn.includes("force: 'repli forcé'"), fn);
  assert.ok(fn.includes("modele_absent: 'modèle local de vêtements non installé'"));
  assert.strictEqual(fn.split('modèle local de vêtements non installé').length - 1, 1, 'la phrase « non installé » ne sert que modele_absent');
  cas('A5 la page dit « forcé », et « non installé » seulement si le modèle est absent');

  const forceEtat = await cli('segmentation', {}, { CT_SANS_SEGFORMER: '1' });
  assert.strictEqual(forceEtat.ok, true);
  assert.strictEqual(forceEtat.methode, 'regions-couleur');
  assert.strictEqual(forceEtat.raison_repli, 'force');
  assert.strictEqual(forceEtat.modele_present, true);
  assert.ok(!JSON.stringify(forceEtat).includes('non installé'));
  cas('A5 raison force, le modèle est présent mais coupé');

  const absent = await cli('segmentation', {}, { CT_MODELE: 'C:\\absent\\pas-un-modele-lot5b' });
  assert.strictEqual(absent.raison_repli, 'modele_absent');
  assert.strictEqual(absent.modele_present, false);
  assert.strictEqual(absent.methode, 'regions-couleur');
  cas('A5 raison modele_absent sur un chemin de modèle faux');

  const pyAbs = await cli('segmentation', {}, { CT_PY_COMFY: 'C:\\absent\\python-lot5b.exe' });
  assert.strictEqual(pyAbs.raison_repli, 'python_absent');
  assert.strictEqual(pyAbs.methode, 'regions-couleur');
  cas('A5 raison python_absent');

  const det = await cli('detecter', { photo: PHOTO }, { CT_SANS_SEGFORMER: '1' });
  assert.strictEqual(det.ok, true, JSON.stringify(det).slice(0, 300));
  assert.strictEqual(det.methode, 'regions-couleur');
  assert.strictEqual(det.raison_repli, 'force');
  const ids = (det.pieces || []).map((p) => p.id).sort();
  const empl = (det.pieces || []).map((p) => p.emplacement).sort();
  assert.deepStrictEqual(ids, ['boxer_gris', 't_shirt_blanc']);
  assert.deepStrictEqual(empl, ['Haut', 'SousVetementBas']);
  for (const p of det.pieces) {
    assert.ok(!String(p.nom).includes('Boxer gris'), p.nom);
    assert.ok(p.nom && p.nom.includes(' '), p.nom);
  }
  const noms = det.pieces.map((p) => p.nom).sort();
  assert.ok(noms.some((n) => n.startsWith('Haut ')), noms.join(' | '));
  assert.ok(noms.some((n) => n.startsWith('Sous-vêtement ')), noms.join(' | '));
  cas('A5 detecter forcé : identifiants du 5a, noms par couleur et emplacement');

  const cap = path.join(__dirname, 'captures-lot5b');
  for (const n of ['01-decoupe-mannequin.png', '02-decoupe-personne.png', '03-secours-signale.png', '04-tri-eliminer.png', '05-tri-a-corriger.png', '06-jeter-archive.png', '07-tshirt-rendus.png', '08-boxer-rendus.png', '09-traversees.png', '10-mouvement-planche.png', '16-brouillons-reels.png', '17-verificateur.png']) {
    const p = path.join(cap, n);
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 1000, n);
  }
  cas('captures 01 à 10, 16 et 17 présentes');

  await b3();

  console.log('\n' + nOk + ' cas ok');
}

function httpReq(port, method, p, corps) {
  return new Promise((ok, ko) => {
    const d = corps == null ? null : Buffer.from(JSON.stringify(corps));
    const req = http.request({
      host: '127.0.0.1', port, method, path: p,
      headers: Object.assign({ Host: '127.0.0.1:' + port, Origin: 'http://127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {}),
    }, (res) => {
      let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; });
      res.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j }); });
    });
    req.setTimeout(120000, () => { req.destroy(); ko(new Error('délai ' + method + ' ' + p)); });
    req.on('error', ko);
    if (d) req.end(d); else req.end();
  });
}
function portLibre() {
  return new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
}
function lireFiche(p) {
  let t = fs.readFileSync(p, 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  return JSON.parse(t);
}
function originesDe(trace, fn) {
  const lignes = fs.readFileSync(trace, 'utf8').split(/\r?\n/).filter(Boolean);
  return {
    origines: new Set(lignes.filter((l) => l.split('\t')[1] === fn).map((l) => l.split('\t')[2])),
    lignes: lignes.filter((l) => l.split('\t')[1] === fn),
  };
}
function cliFixe(cat, trace, commande, entree, origine, ordre) {
  return new Promise((ok, ko) => {
    const args = ['-B', '-X', 'utf8', CLI, commande, '--json', '--origine', origine || 'cli', '--entree', '-'];
    if (ordre) args.push('--ordre-de-steve', ordre);
    const env = Object.assign({}, process.env, {
      GROK_CATALOGUE: cat, ENTREE_TRACE: trace, CT_SANS_SEGFORMER: '1',
      HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
      PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8',
    });
    const p = spawn(PY, args, { cwd: ENGINE, env, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => {});
    const timer = setTimeout(() => { p.kill(); ko(new Error('délai ' + commande)); }, 120000);
    p.on('close', () => {
      clearTimeout(timer);
      const line = String(out).trim().split(/\r?\n/).pop() || '';
      try { ok(JSON.parse(line)); }
      catch (e) { ko(new Error(commande + ' illisible\n' + out.slice(0, 400) + '\n' + err.slice(0, 400))); }
    });
    p.stdin.end(JSON.stringify(entree || {}));
  });
}
async function attendre(port, qui, log) {
  for (let i = 0; i < 50; i++) {
    try { const r = await httpReq(port, 'GET', '/api/ping'); if (r.code === 200) return; } catch (e) { /* pas encore */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  let bout = '';
  try { bout = fs.readFileSync(log, 'utf8').slice(-500); } catch (e) { /* */ }
  throw new Error(qui + ' muet ' + bout);
}

async function b3() {
  const page = fs.readFileSync(path.join(ENGINE, 'Tools', 'Catalogue', 'TriCatalogue', 'index.html'), 'utf8');
  const srv = fs.readFileSync(path.join(ENGINE, 'Tools', 'Catalogue', 'TriCatalogue', 'serveur.js'), 'utf8');
  assert.ok(page.includes("if(a.entree_catalogue)return agir('garder')"), 'le bouton GARDER visible ne passe pas par valider');
  assert.ok(srv.includes("appelTronc('valider'"), 'garder du tronc sans valider');
  assert.ok(srv.includes("statut: 'elimine'") && srv.includes("appelTronc('noter'"), 'éliminer sans noter_statut');
  assert.ok(srv.includes("statut: 'a-corriger'") && srv.includes('corriger-tronc'), 'à corriger sans noter_statut');
  assert.ok(srv.includes("a.type === 'eliminer-tronc' || a.type === 'corriger-tronc'"), 'annuler ne repasse pas par noter_statut');
  assert.ok(srv.includes('function setStatut'), 'le chemin hors tronc a été retiré');
  assert.ok(srv.includes('PS_TRASH'), 'la Corbeille des autres articles a été retirée');
  cas('B3 le source envoie GARDER, éliminer, à corriger et annuler au tronc');

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lot5b-b3-'));
  const cat = path.join(base, 'catalogue');
  const art = path.join(cat, 'Characters', 'Wardrobe', 'Garments', 'piece_tronc');
  const trace = path.join(base, 'trace.txt');
  const ficheP = path.join(art, 'fiche.json');
  fs.mkdirSync(path.join(art, 'Essais', 'v1'), { recursive: true });
  fs.writeFileSync(path.join(art, 'Essais', 'v1', 'marque.txt'), 'v1', 'utf8');
  fs.writeFileSync(ficheP, JSON.stringify({
    id: 'piece_tronc', nom: 'Pièce tronc', type_entree: 'vetement', entree_catalogue: true,
    statut: 'a-valider', emplacement: 'Haut', genre: 'unisexe', etat: 'a_importer',
    rayon: 'vetements', source: { licence: 'maison' }, historique: [],
  }), 'utf8');
  const ctPort = await portLibre();
  const triPort = await portLibre();
  assert.ok(ctPort !== 48000 && ctPort !== 47971 && triPort !== 48000 && triPort !== 47971);
  const envCommun = {
    GROK_CATALOGUE: cat, GROK_DONNEES: path.join(base, 'donnees'), ENTREE_TRACE: trace,
    CT_SANS_SEGFORMER: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1',
    PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8', WORKSHOP_NOIDLE: '1', TRI_NOIDLE: '1',
  };
  const logCt = path.join(base, 'ct.txt');
  const logTri = path.join(base, 'tri.txt');
  const fluxCt = fs.createWriteStream(logCt);
  const fluxTri = fs.createWriteStream(logTri);
  const pCt = spawn(process.execPath, [path.join(__dirname, 'serveur.js')], {
    cwd: ENGINE, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: Object.assign({}, process.env, envCommun, { WORKSHOP_PORT: String(ctPort) }),
  });
  const pTri = spawn(process.execPath, [path.join(ENGINE, 'Tools', 'Catalogue', 'TriCatalogue', 'serveur.js')], {
    cwd: ENGINE, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: Object.assign({}, process.env, envCommun, {
      TRI_PORT: String(triPort), TRI_ROOTS: cat, TRI_JOURNAL: path.join(base, 'journal.txt'),
    }),
  });
  pCt.stdout.pipe(fluxCt); pCt.stderr.pipe(fluxCt);
  pTri.stdout.pipe(fluxTri); pTri.stderr.pipe(fluxTri);
  const tuer = (p) => { try { p.kill(); } catch (e) { /* déjà fini */ } };
  try {
    await attendre(ctPort, 'CrazyThreads', logCt);
    await attendre(triPort, 'tri', logTri);

    const noteCli = await cliFixe(cat, trace, 'noter', { ref: art, statut: 'a-corriger', note: 'depuis la commande' }, 'cli');
    assert.strictEqual(noteCli.ok, true, JSON.stringify(noteCli));
    assert.strictEqual(lireFiche(ficheP).statut, 'a-corriger');
    const notePage = await httpReq(ctPort, 'POST', '/api/noter', { ref: art, statut: 'a-valider', note: 'depuis la page' });
    assert.strictEqual(notePage.j.ok, true, JSON.stringify(notePage.j));
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');

    const el = await httpReq(triPort, 'POST', '/api/eliminer', { chemin: art });
    assert.strictEqual(el.j.ok, true, JSON.stringify(el.j));
    assert.strictEqual(el.j.tronc, true);
    assert.ok(fs.existsSync(art), 'éliminer un article du tronc a envoyé le dossier à la Corbeille');
    assert.strictEqual(lireFiche(ficheP).statut, 'elimine');
    const anEl = await httpReq(triPort, 'POST', '/api/annuler', {});
    assert.strictEqual(anEl.j.ok, true, JSON.stringify(anEl.j));
    assert.strictEqual(anEl.j.type, 'eliminer');
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');

    const co = await httpReq(triPort, 'POST', '/api/corriger', { chemin: art, note: 'ourlet trop long' });
    assert.strictEqual(co.j.ok, true, JSON.stringify(co.j));
    assert.strictEqual(co.j.tronc, true);
    assert.ok(!co.j.base, 'à corriger du tronc a créé une tâche');
    assert.strictEqual(lireFiche(ficheP).statut, 'a-corriger');
    const anCo = await httpReq(triPort, 'POST', '/api/annuler', {});
    assert.strictEqual(anCo.j.ok, true, JSON.stringify(anCo.j));
    assert.strictEqual(anCo.j.type, 'corriger');
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');

    const vPage = await httpReq(ctPort, 'POST', '/api/valider', { ref: art, version: 'v1' });
    assert.strictEqual(vPage.j.ok, true, JSON.stringify(vPage.j));
    assert.strictEqual(lireFiche(ficheP).statut, 'retenu');
    const rPage = await httpReq(ctPort, 'POST', '/api/retirer', { ref: art });
    assert.strictEqual(rPage.j.ok, true, JSON.stringify(rPage.j));
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');
    assert.strictEqual(lireFiche(ficheP).version_retenue, '');

    const vCli = await cliFixe(cat, trace, 'valider', { ref: art, version: 'v1' }, 'cli', 'oui Steve');
    assert.strictEqual(vCli.ok, true, JSON.stringify(vCli));
    const rCli = await cliFixe(cat, trace, 'retirer', { ref: art }, 'cli', 'oui Steve');
    assert.strictEqual(rCli.ok, true, JSON.stringify(rCli));
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');

    const vTri = await httpReq(triPort, 'POST', '/api/garder', { chemin: art });
    assert.strictEqual(vTri.j.ok, true, JSON.stringify(vTri.j));
    assert.strictEqual(lireFiche(ficheP).statut, 'retenu');
    assert.strictEqual(lireFiche(ficheP).version_retenue, 'v1');
    assert.ok(fs.existsSync(path.join(art, 'Final')));
    const anG = await httpReq(triPort, 'POST', '/api/annuler', {});
    assert.strictEqual(anG.j.ok, true, JSON.stringify(anG.j));
    assert.strictEqual(anG.j.type, 'garder');
    assert.strictEqual(lireFiche(ficheP).statut, 'a-valider');
    assert.strictEqual(lireFiche(ficheP).version_retenue, '');

    for (const fn of ['noter_statut', 'valider', 'retirer_oui']) {
      const o = originesDe(trace, fn);
      assert.ok(o.origines.has('page') && o.origines.has('cli') && o.origines.has('tri'), fn + ' ' + [...o.origines].join(','));
    }
    const notes = originesDe(trace, 'noter_statut').lignes.filter((l) => l.split('\t')[2] === 'tri');
    assert.ok(notes.some((l) => l.includes('"elimine"')), 'trace tri sans elimine');
    assert.ok(notes.some((l) => l.includes('"a-corriger"')), 'trace tri sans a-corriger');
    assert.ok(notes.some((l) => l.includes('annulé depuis le tri')), 'annuler tri sans noter_statut');
    cas('B3 page, commande et tri : noter_statut, valider, retirer_oui');
  } finally {
    tuer(pCt); tuer(pTri);
    fluxCt.end(); fluxTri.end();
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* le test a déjà dit son résultat */ }
  }
}

main().catch((e) => { console.error('ÉCHEC', e); process.exit(1); });
