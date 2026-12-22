// Test Unreal du lot 3 de SoulForge (BRIEF-LOT3-CORPS.md) : sur une instance d'essai du Workshop et une COPIE du catalogue, le
// bouton « Ouvrir dans SoulForge » de l'étape corps du personnage Essai ouvre Unreal (sf_corps_dossier.py), le corps est approché
// d'après pose.png, puis « Enregistrer pour Essai » (la fonction du clic) écrit corps.json et controle.png, les anciens à côté.
// Le corps d'Essai est un DOUBLON de MHC_Base_Femme (/Game/Personnages/Essai_Corps/MHC_Essai_Corps), créé par ce test et
// supprimé par lui, lui seul. Les vrais Vivian et Orlando, Base_Femme et Base_Homme, et Catalog/Characters/Crowd/Humans ne
// doivent pas bouger : le test le vérifie. Il ne ferme que l'Unreal qu'il a lancé.
// Unreal se lance au premier plan, un seul à la fois. Trois phases, chacune sous dix minutes :
//   node Tools/Characters/SoulForge/test-lot3-unreal.js prep        le doublon de corps (Unreal, environ 2 min)
//   node Tools/Characters/SoulForge/test-lot3-unreal.js principal   page, bouton, Unreal, enregistrement, captures (5 à 8 min)
//   node Tools/Characters/SoulForge/test-lot3-unreal.js nettoyage   supprime le doublon et la copie temporaire
// Captures : Tools/Characters/SoulForge/captures-lot3/.
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAI = path.join(ENGINE, 'Catalog', 'Characters');
const VRAI_DE = n => ({ Vivian: path.join(VRAI, 'BaseModels', 'Female'), Orlando: path.join(VRAI, 'BaseModels', 'Male') })[n] || path.join(VRAI, 'Cast', n); // migration du 13 déc. 2026
const SF = path.join(ENGINE, 'Outils', 'MetaHuman', 'SoulForge');
const LANCER = path.join(ENGINE, 'Outils', 'MetaHuman', 'Personnages', 'lancer.ps1');
const PROJET = path.join(SF, 'SoulForge.uproject');
const DOUBLON = '/Game/Personnages/Essai_Corps/MHC_Essai_Corps';
const DOSSIER_DOUBLON = path.join(SF, 'Content', 'Personnages', 'Essai_Corps');
const FICHIER_DOUBLON = path.join(DOSSIER_DOUBLON, 'MHC_Essai_Corps.uasset');
const RACINE = path.join(os.tmpdir(), 'soulforge-lot3-unreal');
const COPIE = path.join(RACINE, 'Catalog', 'Characters');
const ESSAI = path.join(COPIE, 'Essai');
const CAPTURES = path.join(__dirname, 'captures-lot3');
const JOURNAL = path.join(SF, 'Saved', 'Personnages', 'sf_corps_dossier.log');
const PORT = 48123;
const S_taille = ff => { const m = /^- Taille : (\d+) cm/m.exec(fs.readFileSync(ff, 'utf8')); return m ? +m[1] : null; };
const dodo = ms => new Promise(r => setTimeout(r, ms));
const lire = f => fs.readFileSync(f, 'utf8');
const empreinte = f => fs.existsSync(f) ? crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') + ':' + fs.statSync(f).mtimeMs : 'absent';
const instantane = d => { const l = []; const f = (x, r) => { let es = []; try { es = fs.readdirSync(x, { withFileTypes: true }); } catch (e) { return; } for (const e of es) { const p = path.join(x, e.name), q = r + '/' + e.name; if (e.isDirectory()) { l.push(q + '/'); f(p, q); } else l.push(q + ':' + fs.statSync(p).size + ':' + fs.statSync(p).mtimeMs); } }; f(d, ''); return l.sort().join('\n'); };
// Ce qui ne doit jamais bouger : les vrais personnages, leurs assets, Humains.
const intouchables = () => ({
  vivian: instantane(VRAI_DE('Vivian')), orlando: instantane(VRAI_DE('Orlando')), humains: instantane(path.join(VRAI, 'Crowd', 'Humans')),
  base_femme: empreinte(path.join(ENGINE, 'Catalog', 'Characters', 'Unreal', 'GrokCharacters', 'Content', 'BaseModels', 'Female', 'MHC_Base_Femme.uasset')),
  base_homme: empreinte(path.join(ENGINE, 'Catalog', 'Characters', 'Unreal', 'GrokCharacters', 'Content', 'BaseModels', 'Male', 'MHC_Base_Homme.uasset')),
});
function ramLibreGo() { try { return +execFileSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB'], { encoding: 'utf8', windowsHide: true }).trim().replace(',', '.'); } catch (e) { return 99; } }
function unreals() {
  try {
    const t = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-Process UnrealEditor -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $([int64]($_.StartTime.ToUniversalTime() - [datetime]\'1970-01-01\').TotalMilliseconds)" }'], { encoding: 'utf8', windowsHide: true });
    return t.split(/\r?\n/).filter(Boolean).map(l => { const [id, t0] = l.trim().split(' '); return { id: +id, debut: +t0 }; });
  } catch (e) { return []; }
}
async function attendre(cond, ms, pas, quoi) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = await cond(); if (r) return r; await dodo(pas || 2000); } throw new Error('délai dépassé : ' + quoi); }
function avantUnreal() {
  if (unreals().length) throw new Error('Un Unreal tourne déjà : un seul à la fois. Rien n\'est lancé.');
  const g = ramLibreGo(); if (g < 1.5) throw new Error('RAM libre ' + g.toFixed(1) + ' Go < 1,5 Go : pause.');
}

async function prep() {
  avantUnreal();
  if (fs.existsSync(FICHIER_DOUBLON)) { console.log('doublon déjà là : ' + FICHIER_DOUBLON); return; }
  const avant = intouchables(), t0 = Date.now();
  const args = JSON.stringify({ source: '/GrokCharacters/BaseModels/Female/MHC_Base_Femme', doublon: DOUBLON });
  const f = path.join(os.tmpdir(), 'sf-lot3-prep-' + Date.now() + '.json'); fs.writeFileSync(f, args);
  console.log('Unreal : doublon de Base_Femme -> ' + DOUBLON + ' (lancer.ps1 le ferme à FIN)');
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LANCER, '-Projet', PROJET, '-Script', 'sf_corps_essai_prep.py', '-ArgumentsFichier', f, '-Minutes', '9'], { stdio: 'inherit', windowsHide: true });
  assert.ok(fs.existsSync(FICHIER_DOUBLON), 'doublon écrit');
  assert.deepStrictEqual(intouchables(), avant, 'rien d\'autre n\'a bougé');
  assert.strictEqual(unreals().filter(u => u.debut >= t0 - 2000).length, 0, 'l\'Unreal de la préparation est fermé');
  console.log('ok   doublon prêt, Base_Femme et les vrais personnages intacts');
}

async function principal() {
  avantUnreal();
  assert.ok(fs.existsSync(FICHIER_DOUBLON), 'lancer d\'abord la phase prep');
  const AVANT = intouchables(), t0 = Date.now();
  fs.rmSync(RACINE, { recursive: true, force: true }); fs.mkdirSync(COPIE, { recursive: true });
  for (const n of ['Vivian', 'Orlando']) fs.cpSync(VRAI_DE(n), path.join(COPIE, n), { recursive: true });
  fs.mkdirSync(CAPTURES, { recursive: true });
  const capFenetre = path.join(CAPTURES, '2-soulforge-essai-corps-approche.png');
  if (fs.existsSync(capFenetre)) fs.rmSync(capFenetre);
  // l'instance d'essai du Workshop, sur la copie (jamais le serveur de Steve sur 48000)
  const env = Object.assign({}, process.env, { ACCUEIL_ESSAI: '1', WORKSHOP_PORT: String(PORT), SOULFORGE_PERSONNAGES: COPIE, VISIONNEUSE_RACINE: RACINE,
    SOULFORGE_ESSAI_UNREAL: JSON.stringify({ capture_fenetre: capFenetre, meme_corps: true }) });
  const serveur = spawn(process.execPath, [path.join(ENGINE, 'Workshop', 'Interface', 'serveur.js')], { cwd: ENGINE, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortieServeur = ''; serveur.stdout.on('data', d => { sortieServeur += d; }); serveur.stderr.on('data', d => { sortieServeur += d; });
  const U = 'http://127.0.0.1:' + PORT + '/m/soulforge/';
  const api = async (sous, corps) => { const r = await fetch(U + 'api/' + sous, corps ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {}); return { code: r.status, j: await r.json() }; };
  let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
  let monUnreal = null;
  try {
    await attendre(async () => { try { return (await fetch(U)).ok; } catch (e) { return false; } }, 60000, 500, 'serveur d\'essai');
    // Essai : créé par Nouveau (comme Steve), puis un corps (le doublon), les photos de Vivian, femme, et une ancienne image de contrôle
    let r = await api('nouveau', { prenom: 'Essai' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    const mh = path.join(ESSAI, 'corps', 'MetaHuman'); fs.mkdirSync(mh, { recursive: true });
    for (const x of fs.readdirSync(mh)) if (x !== '.gitkeep') fs.rmSync(path.join(mh, x));
    const corps0 = { format: 'corps-metahuman/1', asset: 'Tools/Integrations/MetaHuman/SoulForge/Content/Personnages/Essai_Corps/MHC_Essai_Corps.uasset', asset_unreal: DOUBLON, preset_depart: 'Vivian',
      note: 'Corps d\'essai du lot 3 : doublon de MHC_Base_Femme, créé et supprimé par test-lot3-unreal.js.' };
    fs.writeFileSync(path.join(mh, 'corps.json'), JSON.stringify(corps0, null, 2) + '\n');
    for (const n of ['pose.png', 'pose_cote.png', 'visage.png']) fs.copyFileSync(path.join(VRAI_DE('Vivian'), 'references', n), path.join(ESSAI, 'references', n));
    fs.copyFileSync(path.join(VRAI_DE('Vivian'), 'references', 'visage.png'), path.join(mh, 'controle.png'));   // « l'ancien » contrôle
    const ff = path.join(ESSAI, 'fiche.md'); fs.writeFileSync(ff, lire(ff).replace(/^(\s*- Sexe :)[ \t]*(\r?)$/m, '$1 femme$2\n- Taille : 172 cm$2'));
    const corpsAvant = lire(path.join(mh, 'corps.json')), controleAvant = fs.readFileSync(path.join(mh, 'controle.png')), statutAvant = lire(path.join(ESSAI, 'statut.json'));
    assert.strictEqual(S_taille(ff), 172);
    cas('instance d\'essai sur la copie ; Essai créé par Nouveau (femme, 172 cm), corps.json vers le doublon, photos de Vivian');

    // capture 1 : la page, étape corps, avec le bouton
    const capturer = (etapes, nom) => { const f = path.join(os.tmpdir(), 'sf-lot3-cap-' + nom + '.json'); fs.writeFileSync(f, JSON.stringify(etapes));
      execFileSync(process.execPath, [path.join(ENGINE, 'Outils', 'Workshop', 'capturer.js'), U + '#Essai/corps', CAPTURES, f], { stdio: 'inherit', windowsHide: true, timeout: 120000 }); };
    capturer([{ wait: 9000 }, { shot: '1-etape-corps-bouton' }], 'p1');
    cas('capture 1 : l\'étape corps d\'Essai avec « Ouvrir dans SoulForge »');

    // le bouton (même appel que la page)
    r = await api('ouvrir', { prenom: 'Essai' });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.deepStrictEqual([r.j.arguments.prenom, r.j.arguments.asset_unreal, r.j.arguments.sexe, r.j.arguments.taille_cm], ['Essai', DOUBLON, 'femme', 172]);
    assert.strictEqual(r.j.arguments.essai.capture_fenetre, capFenetre);
    r = await api('ouvrir', { prenom: 'Essai' }); assert.strictEqual(r.j.code, 'lancementEnCours', 'second clic refusé');
    cas('« Ouvrir dans SoulForge » : lancé (prénom, doublon, femme, taille 172 cm de la fiche), le second clic refusé');
    monUnreal = await attendre(() => unreals().find(u => u.debut >= t0 - 2000), 180000, 2000, 'Unreal lancé par le bouton');
    console.log('     Unreal ' + monUnreal.id + ' ouvert par le bouton');
    r = await attendre(async () => { const s = (await api('suivi?prenom=Essai')).j.suivi; return s.unreal ? s : null; }, 60000, 2000, 'suivi : Unreal vu');
    // attendre la fin des étapes d'essai dans Unreal (journal du script)
    const journal = await attendre(() => { const t = fs.existsSync(JOURNAL) ? lire(JOURNAL) : ''; return /ESSAI FINI|ERREUR dans/.test(t) ? t : null; }, 540000, 3000, 'ESSAI FINI dans ' + JOURNAL);
    console.log(journal.split(/\r?\n/).filter(l => /^(OK|ECHEC|ESSAI|ERREUR|plus proche|message|silhouette|réglage|préréglages comparés)/.test(l)).map(l => '     | ' + l.slice(0, 400)).join('\n'));
    assert.ok(!/ERREUR dans/.test(journal), 'aucune erreur de script');
    const m = /ESSAI FINI ok=(\d+) ko=(\d+)/.exec(journal); assert.ok(m && +m[2] === 0 && +m[1] > 8, 'vérifications dans Unreal : ' + (m ? m[0] : 'absentes'));
    assert.ok(/^A TOI$/m.test(journal), 'la main est passée à Steve (A TOI)');
    cas('Unreal : corps approché (' + /plus proche : [^\n]*/.exec(journal)[0].slice(0, 80) + '), main passée, « Enregistrer pour Essai », ' + m[0]);

    // ce que le dossier a reçu
    const n = JSON.parse(lire(path.join(mh, 'corps.json')));
    for (const k of ['format', 'asset', 'asset_unreal', 'preset_depart']) assert.strictEqual(n[k], corps0[k], k + ' gardé');
    assert.ok(n.mesures && n.mesures.Height > 100 && n.preset && n.date && n.note === 'ajusté par Steve dans SoulForge', JSON.stringify(n).slice(0, 300));
    const copieC = fs.readdirSync(mh).filter(x => /^corps\.\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.json$/.test(x)), copieP = fs.readdirSync(mh).filter(x => /^controle\.\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.png$/.test(x));
    assert.ok(copieC.length === 1 && lire(path.join(mh, copieC[0])) === corpsAvant, 'ancien corps.json gardé, daté');
    assert.ok(copieP.length === 1 && fs.readFileSync(path.join(mh, copieP[0])).equals(controleAvant), 'ancien controle.png gardé, daté');
    assert.ok(!fs.readFileSync(path.join(mh, 'controle.png')).equals(controleAvant), 'nouveau controle.png');
    assert.strictEqual(lire(path.join(ESSAI, 'statut.json')), statutAvant, 'statut.json pas touché par Unreal');
    assert.ok(fs.existsSync(FICHIER_DOUBLON) && fs.statSync(FICHIER_DOUBLON).mtimeMs > t0, 'le doublon est enregistré à son chemin');
    assert.ok(!fs.existsSync(path.join(SF, 'Content', 'Personnages', 'Essai')), 'pas de renommage vers /Game/Personnages/Essai');
    cas('dossier : corps.json (mêmes champs + mesures, preset, date, note) et controle.png, les anciens gardés à côté, datés ; statut.json intact ; asset à son chemin');

    // la page revient avec la preuve : suivi, preuves, puis capture 3
    const p = (await api('preuves?prenom=Essai&etape=corps')).j.preuves;
    assert.strictEqual(p.controle, 'Catalog/Characters/Essai/corps/MetaHuman/controle.png'); assert.strictEqual(p.anciennes.length, 1); assert.strictEqual(p.corps.note, 'ajusté par Steve dans SoulForge');
    const e = (await api('etat?prenom=Essai')).j.personnage; console.log('     étape corps : ' + JSON.stringify(e.etapes.find(x => x.cle === 'corps')));
    capturer([{ wait: 9000 }, { shot: '3-etape-corps-apres-enregistrement' }, { eval: 'window.scrollTo(0, 560)' }, { wait: 800 }, { shot: '3b-mesures-apres-enregistrement' }], 'p3');
    cas('la page relit la preuve (controle.png, mesures, une ancienne version) ; capture 3');
  } finally {
    // ne ferme que l'Unreal lancé par ce test
    for (const u of unreals().filter(x => x.debut >= t0 - 2000)) { try { process.kill(u.id); console.log('     Unreal ' + u.id + ' (le mien) fermé'); } catch (e) { /* déjà fermé */ } }
    await dodo(3000);
    const restore = path.join(SF, 'Saved', 'Autosaves', 'PackageRestoreData.json'); if (fs.existsSync(restore)) fs.rmSync(restore);
    serveur.kill();
    if (serveur.exitCode && serveur.exitCode !== 0) console.log(sortieServeur.slice(-2000));
  }
  assert.strictEqual(unreals().filter(x => x.debut >= t0 - 2000).length, 0, 'aucun Unreal laissé ouvert');
  const APRES = intouchables();
  for (const k of Object.keys(AVANT)) assert.strictEqual(APRES[k], AVANT[k], k + ' n\'a pas bougé');
  console.log('ok   Vivian, Orlando, Humains, Base_Femme et Base_Homme intacts ; aucun Unreal laissé ouvert');
  console.log('\nphase principale : ' + (ok + 1) + ' cas ok');
}

function nettoyage() {
  if (unreals().length) throw new Error('Un Unreal tourne : le fermer avant de supprimer le doublon.');
  // lui seul : le dossier Essai_Corps du doublon (jamais un autre)
  assert.ok(/[\\/]Content[\\/]Personnages[\\/]Essai_Corps$/.test(DOSSIER_DOUBLON));
  fs.rmSync(DOSSIER_DOUBLON, { recursive: true, force: true });
  fs.rmSync(RACINE, { recursive: true, force: true });
  console.log('ok   doublon ' + DOUBLON + ' et copie temporaire supprimés');
}

(async () => {
  const phase = process.argv[2];
  try {
    if (phase === 'prep') await prep();
    else if (phase === 'principal') await principal();
    else if (phase === 'nettoyage') nettoyage();
    else { console.log('sauté : lancer avec prep|principal|nettoyage'); }
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
})();
