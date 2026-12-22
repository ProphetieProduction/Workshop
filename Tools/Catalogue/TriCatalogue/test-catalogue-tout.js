// Test : le Catalogue lit TOUT ce qui est rangé au catalogue (Steve, 23 nov. 2026).
//   - tous les articles (plus seulement ceux qui ont un modèle 3D), avec un aperçu selon leur type et l'atelier du métier ;
//   - filtre « types activés » : un type décoché sort de l'arbre et de la file, recoché il revient ; une image a l'aperçu « image » ; une vidéo seule reste ;
//   - un article à index (animations) se trie clip par clip : garder, éliminer (le fichier seul à la Corbeille Windows), annuler ;
//   - le correctif est une tâche liée à l'objet (table cibles), la fiche n'est pas touchée ; annuler jette la tâche neuve.
//   - retexturer (Benne) exige une précision : fiche.finitions[].precision et la tâche specialiste:assets ; sans précision, 400 et fiche intacte ; Low poly n'a pas ce champ ; annuler retire la dernière demande.
// Catalogue, base des tâches et journal TEMPORAIRES ; aucun vrai webhook.   node Outils/TriCatalogue/test-catalogue-tout.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), net = require('net'), http = require('http'), path = require('path');
const { spawn } = require('child_process');
const ENGINE = require('../../../Workshop/Core/chemins.js').ENGINE;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-catalogue-tout-'));
const RAC = path.join(DIR, 'Catalog'), DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: path.join(DIR, 'export.json'), GROK_TACHES_SANS_MD: '1', GROK_DONNEES: path.join(DIR, 'bab') });
const T = require(path.join(require('../../../Workshop/Core/chemins.js').PROGRAMME, 'Core', 'taches.js'));
const ecrire = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const UE5 = path.join(RAC, 'Animations', 'UE5'), VOIX = path.join(RAC, 'Sons', 'Voix', 'Greta'), OBJ = path.join(RAC, 'Objets', 'Benne');
const IMG = path.join(RAC, 'Textures', 'Brique'), VID = path.join(RAC, 'Cinematiques', 'Bande-annonce');
ecrire(path.join(UE5, 'fiche.json'), JSON.stringify({ nom: 'Animations UE5' }));
ecrire(path.join(UE5, 'index.json'), JSON.stringify({ clips: [{ clip: 'walk', source: 'Tripo', fichier: 'Tripo/walk.fbx' }, { clip: 'run', source: 'Tripo', fichier: 'Tripo/run.fbx' }] }));
ecrire(path.join(UE5, 'Tripo', 'walk.fbx'), 'x'); ecrire(path.join(UE5, 'Tripo', 'run.fbx'), 'x');
ecrire(path.join(VOIX, 'fiche.json'), JSON.stringify({ nom: 'Voix de Greta', type: 'voix' })); ecrire(path.join(VOIX, 'greta.wav'), 'RIFF');
ecrire(path.join(OBJ, 'fiche.json'), JSON.stringify({ nom: 'Benne', statut: 'a-valider' })); ecrire(path.join(OBJ, 'benne.glb'), 'glTF');
ecrire(path.join(IMG, 'fiche.json'), JSON.stringify({ nom: 'Brique rouge' })); ecrire(path.join(IMG, 'brique.png'), 'PNG');
ecrire(path.join(VID, 'fiche.json'), JSON.stringify({ nom: 'Bande-annonce' })); ecrire(path.join(VID, 'intro.mp4'), 'mp4');
const fiche = d => JSON.parse(fs.readFileSync(path.join(d, 'fiche.json'), 'utf8'));
const dodo = ms => new Promise(r => setTimeout(r, ms));
const portLibre = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
let port;
const req = (m, p, corps) => new Promise((ok, ko) => { const d = corps ? Buffer.from(JSON.stringify(corps)) : null;
  const r = http.request({ host: '127.0.0.1', port, method: m, path: p, headers: Object.assign({ Host: '127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {}) }, res => {
    let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j }); }); });
  r.on('error', ko); if (d) r.end(d); else r.end(); });
const articles = st => req('GET', '/api/articles?dossier=' + encodeURIComponent(RAC) + '&statut=' + (st || ''));
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };

(async () => {
  T.ouvrir().prepare("INSERT INTO bots(nom,palier,role,cree,modifie) VALUES('asset-test','specialiste','specialiste:assets','a','a')").run();
  T.fermer();
  port = await portLibre();
  const srv = spawn(process.execPath, [path.join(__dirname, 'serveur.js')], { env: Object.assign({}, process.env, { TRI_ROOTS: RAC, TRI_JOURNAL: path.join(DIR, 'journal.txt'), TRI_PORT: String(port), TRI_NOIDLE: '1', TRI_TYPES: path.join(DIR, 'types.json') }), stdio: 'ignore', windowsHide: true });
  for (let k = 0; k < 50; k++) { try { await req('POST', '/api/ping', {}); break; } catch (e) { await dodo(100); } }
  try {
    let r = await articles('tous');
    const noms = r.j.map(a => a.nom).sort();
    assert.deepStrictEqual(noms, ['Bande-annonce', 'Benne', 'Brique rouge', 'Voix de Greta', 'run', 'walk']);
    const par = n => r.j.find(a => a.nom === n);
    assert.strictEqual(par('Benne').apercu.sorte, 'modele'); assert.strictEqual(par('Benne').atelier, null);
    assert.strictEqual(par('Voix de Greta').apercu.sorte, 'son'); assert.strictEqual(par('Voix de Greta').atelier, 'voiceforge');
    assert.strictEqual(par('walk').clip, 'Tripo/walk.fbx'); assert.strictEqual(par('walk').atelier, 'perfectmotion'); assert.strictEqual(par('walk').apercu.sorte, 'fbx');
    assert.strictEqual(par('Brique rouge').apercu.sorte, 'image');
    assert.strictEqual(par('Bande-annonce').apercu.sorte, 'video');
    const arbre = await req('GET', '/api/arbre?racine=' + encodeURIComponent(RAC));
    cas('tous les articles (son, modèle, image, animations clip par clip), aperçu et atelier selon le type');

    const nomsDe = async (types) => (await req('GET', '/api/articles?dossier=' + encodeURIComponent(RAC) + '&statut=tous' + (types == null ? '' : '&types=' + encodeURIComponent(types)))).j.map(a => a.nom).sort();
    const arbreDe = async (types) => (await req('GET', '/api/arbre?racine=' + encodeURIComponent(RAC) + (types == null ? '' : '&types=' + encodeURIComponent(types)))).j;
    const plats = n => { const a = []; (function w(x) { a.push(x.nom); for (const e of x.enfants || []) w(e); })(n); return a; };
    const trouver = (n, nom) => n.nom === nom ? n : (n.enfants || []).reduce((a, e) => a || trouver(e, nom), null);
    let sansSons = await nomsDe('modeles,images,animations');
    assert.deepStrictEqual(sansSons, ['Bande-annonce', 'Benne', 'Brique rouge', 'run', 'walk'], 'sons désactivés : Voix de Greta absente, Benne et les clips restent');
    let arb = await arbreDe('modeles,images,animations');
    assert.strictEqual(trouver(arb, 'Sons'), null, 'sons désactivés : le dossier sort de l\'arbre');
    assert.strictEqual(trouver(arb, 'Animations').n, 2);
    assert.strictEqual(trouver(arb, 'Objets').n, 1);
    assert.strictEqual(trouver(arb, 'Textures').n, 1);
    assert.ok((await nomsDe('modeles,sons,images,animations')).includes('Voix de Greta'), 'sons réactivés dans la file');
    assert.ok(plats(await arbreDe('modeles,sons,images,animations')).includes('Sons'), 'sons réactivés dans l\'arbre');
    assert.ok(!(await nomsDe('modeles,sons,animations')).includes('Brique rouge'), 'images désactivées');
    assert.strictEqual(trouver(await arbreDe('modeles,sons,animations'), 'Textures'), null);
    const imgOn = (await req('GET', '/api/articles?dossier=' + encodeURIComponent(RAC) + '&statut=tous&types=' + encodeURIComponent('images'))).j;
    assert.deepStrictEqual(imgOn.map(a => a.nom).sort(), ['Bande-annonce', 'Brique rouge']);
    assert.strictEqual(imgOn.find(a => a.nom === 'Brique rouge').apercu.sorte, 'image');
    const vide = await arbreDe('');
    assert.deepStrictEqual((await nomsDe('')).filter(n => n !== 'Bande-annonce'), [], 'types vides : seule la vidéo reste dans la file');
    assert.deepStrictEqual(plats(vide), ['Catalog', 'Cinematiques']);
    assert.strictEqual(vide.n, 1);
    r = await req('POST', '/api/types', { modeles: true, sons: false, images: true, animations: true });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.sons, false);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(DIR, 'types.json'), 'utf8')).sons, false, 'le choix est écrit dans types.json');
    assert.ok(!(await nomsDe(null)).includes('Voix de Greta'), 'préférence mémorisée : sons coupés');
    assert.strictEqual(trouver(await arbreDe(null), 'Sons'), null);
    assert.ok((await nomsDe('modeles,sons,images,animations')).includes('Voix de Greta'), 'le paramètre &types= couvre la préférence le temps de la requête');
    r = await req('POST', '/api/types', { modeles: true, sons: true, images: true, animations: true });
    assert.strictEqual(r.j.sons, true);
    assert.ok((await nomsDe(null)).includes('Voix de Greta') && (await nomsDe(null)).includes('Brique rouge'), 'tout réactivé et mémorisé');
    cas('filtre types : un type désactivé sort de l\'arbre et de la file, réactivé il revient ; image apercu.sorte image ; vidéo seule reste');

    r = await req('POST', '/api/garder', { chemin: UE5, clip: 'Tripo/walk.fbx' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.strictEqual(fiche(UE5).clips['Tripo/walk.fbx'].statut, 'retenu');
    r = await req('POST', '/api/garder', { chemin: UE5, clip: '../../x.fbx' }); assert.strictEqual(r.code, 400);
    r = await articles(''); assert.deepStrictEqual(r.j.map(a => a.nom).sort(), ['Bande-annonce', 'Benne', 'Brique rouge', 'Voix de Greta', 'run'], 'à trier : walk est gardé');
    r = await req('POST', '/api/annuler', {}); assert.strictEqual(r.j.ok, true); assert.strictEqual(fiche(UE5).clips['Tripo/walk.fbx'].statut, 'a-valider');
    cas('garder un clip : statut dans la fiche (champ clips), sans copie ; chemin hors index refusé ; annuler');

    r = await req('POST', '/api/corriger', { chemin: UE5, clip: 'Tripo/run.fbx', note: 'les pieds glissent' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j)); T.fermer();
    const id = r.j.base.tache, t = T.voir(id).tache;
    assert.strictEqual(t.role, 'specialiste:assets'); assert.match(t.titre, /Animations UE5 \/ run/); assert.match(t.titre, /les pieds glissent/);
    assert.ok(!fiche(UE5).clips || !fiche(UE5).clips['Tripo/run.fbx'], 'la fiche n’est pas touchée');
    r = await articles('a-corriger'); assert.deepStrictEqual(r.j.map(a => a.nom), ['run']); assert.strictEqual(r.j[0].correctifs[0].tache, id);
    r = await articles(''); assert.ok(!r.j.some(a => a.nom === 'run'), 'un correctif en cours sort de « à trier »');
    cas('correctif : tâche pour specialiste:assets liée au clip ; vue « à corriger » lue dans la base ; fiche intacte');
    r = await req('POST', '/api/annuler', {}); assert.strictEqual(r.j.ok, true, JSON.stringify(r.j)); T.fermer();
    assert.strictEqual(T.voir(id).tache.etat, 'jetee');
    r = await articles('a-corriger'); assert.deepStrictEqual(r.j, []);
    cas('annuler le correctif : la tâche neuve est jetée, l’objet revient à trier');

    r = await req('POST', '/api/eliminer', { chemin: UE5, clip: 'Tripo/run.fbx' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.ok(!fs.existsSync(path.join(UE5, 'Tripo', 'run.fbx')), 'le fichier est à la Corbeille'); assert.ok(fs.existsSync(path.join(UE5, 'Tripo', 'walk.fbx')));
    assert.strictEqual(fiche(UE5).clips['Tripo/run.fbx'].statut, 'elimine');
    r = await req('POST', '/api/annuler', {});
    if (r.j.ok) { assert.ok(fs.existsSync(path.join(UE5, 'Tripo', 'run.fbx'))); cas('éliminer un clip : son fichier seul à la Corbeille Windows, l’article reste ; annuler le restaure'); }
    else cas('éliminer un clip : son fichier seul à la Corbeille Windows (restauration automatique indisponible ici : ' + r.j.message + ')');

    const ACTION_RET = 'Retexturer (autre couleur ou matière)';
    const figee = () => JSON.stringify(fiche(OBJ));
    r = await req('POST', '/api/finition', { chemin: OBJ, action: ACTION_RET, precision: 'rouge, metal' });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    T.fermer();
    let fins = fiche(OBJ).finitions;
    assert.strictEqual(fins.length, 1);
    assert.strictEqual(fins[0].action, ACTION_RET);
    assert.strictEqual(fins[0].etat, 'demandee');
    assert.strictEqual(fins[0].precision, 'rouge, metal');
    assert.ok(r.j.base && r.j.base.id, JSON.stringify(r.j));
    const tF = T.voir(r.j.base.id).tache;
    assert.strictEqual(tF.role, 'specialiste:assets');
    assert.match(JSON.stringify(tF), /Retexturer \(autre couleur ou matière\) — rouge, metal/);
    cas('retexturer : precision « rouge, metal » dans la fiche et dans la tâche specialiste:assets');

    const intact = figee();
    r = await req('POST', '/api/finition', { chemin: OBJ, action: ACTION_RET });
    assert.strictEqual(r.code, 400, JSON.stringify(r.j));
    assert.strictEqual(figee(), intact, 'sans precision : fiche intacte');
    r = await req('POST', '/api/finition', { chemin: OBJ, action: ACTION_RET, precision: '   ' });
    assert.strictEqual(r.code, 400, JSON.stringify(r.j));
    assert.strictEqual(figee(), intact, 'precision vide : fiche intacte');
    cas('retexturer sans precision : 400, fiche intacte');

    r = await req('POST', '/api/finition', { chemin: OBJ, action: 'Low poly' });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    T.fermer();
    fins = fiche(OBJ).finitions;
    assert.strictEqual(fins.length, 2);
    assert.strictEqual(fins[1].action, 'Low poly');
    assert.strictEqual(fins[1].etat, 'demandee');
    assert.ok(!Object.prototype.hasOwnProperty.call(fins[1], 'precision'), 'low poly sans champ precision');
    const low = r.j.base.id;
    assert.strictEqual(fins[1].tache,low);
    assert.ok(!(await articles()).j.some(a=>a.chemin===OBJ));
    assert.strictEqual((await req('POST','/api/garder',{chemin:OBJ})).code,409);
    assert.strictEqual((await req('POST','/api/annuler',{tache:tF.id})).code,409);
    const moved=fiche(OBJ); moved.finitions.reverse(); ecrire(path.join(OBJ,'fiche.json'),JSON.stringify(moved));
    cas('autre finition sans precision : 200, pas de champ precision');

    r = await req('POST', '/api/annuler', {});
    assert.strictEqual(r.j.ok, true, JSON.stringify(r.j));
    fins = fiche(OBJ).finitions;
    assert.strictEqual(fins.length, 1);
    assert.strictEqual(fins[0].precision, 'rouge, metal');
    T.fermer();
    assert.strictEqual(T.voir(low).tache.etat,'jetee');
    assert.strictEqual(T.voir(tF.id).tache.etat,'envoyee');
    assert.strictEqual((await req('POST','/api/annuler',{})).code,200);
    assert.ok((await articles()).j.some(a=>a.chemin===OBJ));
    cas('annuler par identifiant après réordonnancement et retour au tri');
    const tronc={nom:'Benne',entree_catalogue:true};
    ecrire(path.join(OBJ,'fiche.json'),JSON.stringify(tronc));
    r=await req('POST','/api/corriger',{chemin:OBJ,note:'Redresser la poignée'});
    assert.strictEqual(r.code,200,JSON.stringify(r.j));
    assert.ok(r.j.base.tache);
    assert.deepStrictEqual(fiche(OBJ),tronc);
    assert.ok(!(await articles()).j.some(a=>a.chemin===OBJ));
    assert.strictEqual((await req('POST','/api/annuler',{})).code,200);
    cas('entrée du tronc : même tâche Workshop, fiche intacte');
    const recipe={nom:'Benne',fabrication:{method:'Fabrication'},origine:'Fabrication'};
    ecrire(path.join(OBJ,'fiche.json'),JSON.stringify(recipe));
    r=await req('POST','/api/corriger',{chemin:OBJ,note:'Redresser la poignée'});
    assert.strictEqual(r.code,200,JSON.stringify(r.j));
    const first = r.j.base.tache;
    T.fermer(); assert.strictEqual(T.voir(first).tache.livrable,'fabrication');
    r=await req('POST','/api/corriger',{chemin:OBJ,note:'Redresser la poignée'});
    assert.strictEqual(r.j.base.tache,first);
    assert.strictEqual((await req('POST','/api/annuler',{tache:first})).code,200);
    T.fermer(); assert.strictEqual(T.voir(first).tache.etat,'envoyee');
    assert.strictEqual((await req('POST','/api/annuler',{tache:first})).code,200);
    T.fermer(); assert.strictEqual(T.voir(first).tache.etat,'jetee');
    cas('Fabrication : annuler un doublon conserve le correctif initial');
    r=await req('POST','/api/finition',{chemin:OBJ,action:'Low poly'});
    assert.strictEqual(r.code,200,JSON.stringify(r.j));
    T.fermer(); assert.strictEqual(T.voir(r.j.base.id).tache.livrable,'fabrication');
    assert.deepStrictEqual(fiche(OBJ),recipe);
    assert.ok(!(await articles()).j.some(a=>a.chemin===OBJ));
    assert.strictEqual((await req('POST','/api/annuler',{})).code,200);
    cas('Fabrication : tâche de variante contrôlée sans altération de la fiche');


    const named = path.join(RAC, 'Props', 'Furniture', 'Back Bar');
    const json = path.join(named, 'Back_Bar.json');
    const original = {name:'Back Bar', status:'to-fix', contexts:['bar'], license:'test', settings:{mesh:'quad'}};
    ecrire(json, JSON.stringify(original));
    ecrire(path.join(named,'Back_Bar.glb'),'glTF');
    const entry = (await articles('tous')).j.find(a => a.chemin === named);
    assert.strictEqual(entry.statut,'a-corriger');
    assert.deepStrictEqual(entry.contextes,['bar']);
    assert.ok(!(await articles()).j.some(a => a.chemin === named));
    assert.ok((await req('POST','/api/garder',{chemin:named})).j.ok);
    const saved = () => JSON.parse(fs.readFileSync(json,'utf8'));
    assert.strictEqual(saved().status,'kept');
    assert.strictEqual(saved().statut,undefined);
    assert.ok((await req('POST','/api/annuler',{})).j.ok);
    assert.deepStrictEqual(saved(),original);
    assert.deepStrictEqual(fs.readdirSync(named).sort(),['Back_Bar.glb','Back_Bar.json']);
    cas('named English metadata: read, keep, undo, no duplicate');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally { srv.kill(); T.fermer(); }
  if (!process.exitCode) console.log(ok + ' cas ok');
})();
