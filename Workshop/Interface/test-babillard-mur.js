// Test du mur de l'Accueil (le widget Babillard) : node test-babillard-mur.js
// Lecture seule des fichiers du front (aucun serveur, aucune base) :
//  - la page unique #mur a les cinq sections, aucune règle de défilement, et un ajustement « +N » ;
//  - les compteurs reprennent les règles officielles (questions.length, conflits de /api/conflits, nColonne('avalider')) ;
//  - les gestes passent par les routes déjà en place (répondre, valider / jeter) ; aucun appel au rythme ni au poke ;
//  - plus de pastille #alerte, de badge #badgeGenie, de panneau ouvrirGenie ni d'iframe Babillard depuis l'Accueil ;
//  - le liège est dans la scène, sur le mur, sans chevaucher Assistant, le classeur, Alpha, le cadran ni le jukebox.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const lire = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = lire('index.html'), css = lire('accueil.css'), js = lire('accueil.js'), scene = lire('scene.js'), clic = lire('clic-fenetre.js');
let ok = 0; const cas = nom => { ok++; console.log('ok   ' + nom); };

// 1. Page unique, cinq sections
const mur = /<div id="mur"[\s\S]*?\n<\/div>\n/.exec(html);
assert.ok(mur, 'panneau #mur absent de index.html');
const secs = [...mur[0].matchAll(/<section class="mur-sec" data-sec="([a-z]+)"/g)].map(m => m[1]);
assert.deepStrictEqual(secs, ['questions', 'conflits', 'avalider', 'journal', 'sommeil']);
// Titres : clés de langue (noyau/langue, anglais par défaut) ; en français (fr.json) ce sont les titres d'origine.
const FR = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Core', 'langue', 'fr.json'), 'utf8'));
const titresFr = [...mur[0].matchAll(/data-i18n="([^"]+)"/g)].map(m => FR[m[1]]);
for (const t of ['Questions des bots', 'Conflits', 'À valider', 'Journal', 'Sommeil']) assert.ok(titresFr.includes(t), 'titre manquant (fr) : ' + t);
assert.ok(!/<iframe/i.test(mur[0]), 'pas d\'iframe dans la page du Babillard');
cas('page unique #mur : cinq sections nommées, sans iframe');

// 2. Aucun défilement : overflow hidden sur la page, la grille, les sections et leurs listes ; aucune règle auto/scroll pour le mur
const regles = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), corps: m[2] }));
const de = sel => regles.filter(r => r.sel.split(',').map(s => s.trim()).includes(sel)).map(r => r.corps).join(';');
for (const sel of ['#mur', '.mur-grille', '.mur-sec', '.mur-sec ul']) assert.ok(/overflow:hidden/.test(de(sel)), sel + ' doit avoir overflow:hidden');
for (const r of regles) if (/#mur|\.mur-/.test(r.sel)) assert.ok(!/overflow(-[xy])?:(auto|scroll)/.test(r.corps), 'défilement interdit : ' + r.sel);
assert.ok(/@media \(orientation:portrait\),\(max-width:760px\)/.test(css), 'disposition tablette portrait / téléphone');
assert.ok(/function ajusterMur\(/.test(js) && /tl\('accueil\.mur\.plus', \{ n: caches \}\)/.test(js) && FR['accueil.mur.plus'] === '+{n} de plus', 'ajustement « +N » absent');
cas('aucun défilement : overflow hidden partout, disposition téléphone, trop d\'items -> « +N »');

// 3. Compteurs : mêmes règles que les API / le tiroir
assert.ok(/questions: MUR\.questions\.length/.test(js), 'compte des questions = /api/questions');
assert.ok(/conflits: conflitsAffiches\(\)\.length/.test(js), 'compte des conflits = /api/conflits');
assert.ok(/avalider: donneesWl && donneesWl\.ok \? nColonne\('avalider'\)/.test(js), 'compte À valider = colonne du tiroir');
assert.ok(/api\('\/api\/questions'\)/.test(js) && /api\('\/api\/conflits'\)/.test(js) && /api\('\/api\/wishlist\/journal'\)/.test(js), 'routes de lecture');
cas('compteurs : questions.length, conflits de /api/conflits, nColonne(\'avalider\')');

// 3b. T-000643 : la pastille ne compte (et ne rougit) que ce qui attend Steve = validations + vraies questions ; les signaux de l'observateur ne comptent plus
{
  const vm = require('vm');
  const src = /function pastilleMur\(n\) \{[^\n]*\}/.exec(js);
  assert.ok(src, 'pastilleMur absente');
  const ctx = {}; vm.runInNewContext(src[0] + '; this.pastilleMur = pastilleMur;', ctx);
  const p = n => JSON.parse(JSON.stringify(ctx.pastilleMur(n))); // même royaume que le test
  assert.deepStrictEqual(p({ questions: 0, conflits: 7, avalider: 0 }), { total: 0, rouge: false }, 'des conflits seuls : pastille vide, pas rouge');
  assert.deepStrictEqual(p({ questions: 0, conflits: 7, avalider: 2 }), { total: 2, rouge: true }, 'les conflits ne s\'ajoutent pas aux validations');
  assert.deepStrictEqual(p({ questions: 1, conflits: 0, avalider: 0 }), { total: 1, rouge: true });
  assert.deepStrictEqual(p({ questions: 3, conflits: 5, avalider: 4 }), { total: 7, rouge: true });
  assert.ok(/filter\(q => !q\.signal\)/.test(js), 'les signaux de l\'observateur sont retirés des questions');
  assert.ok(!/n\.questions \+ n\.conflits/.test(js), 'plus de conflits dans le compte de la pastille');
  cas('pastille : seulement validations + vraies questions (les signaux de l\'observateur, plus rien) ; rouge seulement quand Steve doit agir');
}

// 4. Gestes existants seulement
assert.ok(/api\('\/api\/questions\/' \+ encodeURIComponent\(id\) \+ '\/repondre', corps\)/.test(js), 'répondre : POST /api/questions/<id>/repondre');
assert.ok(/data-geste="valider"/.test(js) && /data-geste="jeter"/.test(js) && /envoyerGeste\(i, x\.dataset\.geste\)/.test(js), 'valider / jeter : même geste que le tiroir');
assert.ok(/api\('\/api\/wishlist\/geste', \{ action, id: i\.cle/.test(js), 'envoyerGeste -> POST /api/wishlist/geste');
const bloc = js.slice(js.indexOf('// ---------- Babillard du mur'), js.indexOf('// ---------- « ＋ Ajouter un souhait »'));
assert.ok(bloc.length > 1000, 'bloc du Babillard introuvable');
assert.ok(!/\/api\/rythme|\/api\/poke|conflits\.json/.test(bloc), 'le Babillard ne change pas le rythme, ne réveille personne, n\'écrit pas conflits.json');
cas('gestes : répondre et valider / jeter sur les routes déjà en place ; ni rythme, ni poke');

// 5. Plus de doublons
assert.ok(!/id="alerte"|id="badgeGenie"/.test(html), 'pastille #alerte / badge #badgeGenie encore dans index.html');
assert.ok(!/#alerte|#badgeGenie|\.liste-genie/.test(css), 'CSS mort (#alerte, #badgeGenie, .liste-genie)');
assert.ok(!/\$\('alerte'\)|\$\('badgeGenie'\)|ouvrirGenie|majGenie|ouvrirBabillardQuestion|lienBabillard|ouvrirConflits/.test(js), 'JS mort (alerte, Genie, iframe Babillard)');
assert.ok(/function ouvrirOutil\(id\) \{ if \(id === 'babillard'\) return ouvrirMur\(\);/.test(js), "ouvrirOutil('babillard') doit ouvrir la page unique");
assert.ok(!/babillard:/.test(/const NOMS = \{[^}]*\}/.exec(js)[0]), 'le Babillard ne doit plus être un outil en iframe');
assert.ok(/function ouvrirQuestion\(id\) \{ ouvrirMur\(id\); \}/.test(js), 'bulle ❓ -> page unique sur la question');
assert.ok(/'mur'/.test(clic), 'clic-fenetre : #mur est une fenêtre (Échap, clic dehors)');
cas('doublons retirés : #alerte, #badgeGenie, ouvrirGenie, iframe Babillard ; bulles ❓ et menus -> #mur');

// 6. Le liège dans la scène : scène d'ESSAI propre au test (dispositions génériques ; jamais celle de l'installation).
const SCENE_ESSAI = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'babillard-mur-')), 'postes.js');
fs.writeFileSync(SCENE_ESSAI, [
  'window.POSTES = { monde: { largeur: 3600, hauteur: 1800 }, scene: { toile: [1920, 1080], elements: [',
  "  { id: 'classeur', x: 690, y: 227, l: 236, h: 236 },",
  "  { id: 'babillard', x: 1040, y: 122, l: 150, h: 172, dessin: 'babillard', action: 'babillard' },",
  "  { id: 'coordonnateur', x: 915, y: 297, l: 288, h: 216, bot: {} },",
  "  { id: 'specialiste', x: 1224, y: 350, l: 300, h: 225, bot: {} },",
  "  { id: 'jukebox', x: 386, y: 398, l: 100, h: 156, dessin: 'jukebox' },",
  "  { id: 'rythme', x: 1606, y: 616, l: 215, h: 215 },",
  '] } };',
].join('\n'));
global.window = {}; require('vm').runInNewContext(fs.readFileSync(SCENE_ESSAI, 'utf8'), global);
const E = window.POSTES.scene.elements, el = id => E.find(e => e.id === id);
const b = el('babillard');
assert.ok(b && b.dessin === 'babillard' && b.action === 'babillard', 'élément babillard (dessin + action) absent de la scène');
assert.ok(/e\.dessin === 'babillard' \? dessinBabillard\(e\)/.test(scene) && /function dessinBabillard\(/.test(scene), 'dessin du liège absent de scene.js');
assert.ok(/a === 'babillard'\) ouvrirMur\(\)/.test(js), "action 'babillard' -> ouvrirMur");
const croise = (a, c) => a.x < c.x + c.l && c.x < a.x + a.l && a.y < c.y + c.h && c.y < a.y + a.h;
for (const id of ['coordonnateur', 'classeur', 'specialiste', 'rythme', 'jukebox']) assert.ok(!croise(b, el(id)), 'le liège chevauche ' + id);
const j = el('coordonnateur');
assert.ok(b.y + b.h <= j.y && b.x < j.x + j.l && b.x + b.l > j.x, 'le liège doit être au mur, au-dessus du bureau du coordonnateur');
assert.ok(E.indexOf(b) < E.indexOf(j), 'le liège est dessiné derrière le coordonnateur (avant lui)');
cas('liège : dans la scène, au mur près du coordonnateur, sans chevaucher coordonnateur, classeur, spécialiste, cadran ni jukebox');


// T-000646 : toute carte montre un numéro (id propre, sinon la clé de la base) ; le texte ne le répète pas
const mN = /function numeroCarte\(i\) \{[^\n]*\}/.exec(js); assert.ok(mN, 'numeroCarte absent de accueil.js');
const numeroCarte = new Function(mN[0] + '; return numeroCarte;')();
assert.strictEqual(numeroCarte({ id: 'W-226', cle: 'tabc1234567' }), 'W-226');
assert.strictEqual(numeroCarte({ id: '', cle: 't22da54b4f4' }), 't22da54b4f4', 'ligne de la wishlist sans id propre : sa clé');
assert.strictEqual(numeroCarte({ id: 'T-000640', cle: 'T-000640' }), 'T-000640');
assert.strictEqual(numeroCarte({ texte: 'x' }), '');
assert.ok(!/\(i\.id \? '<(span class="id"|small)>'/.test(js), 'une carte affiche encore i.id seul (elle peut rester sans numéro)');
assert.strictEqual((js.match(/numeroCarte\(i\)/g) || []).length >= 6, true, 'tiroir et liège doivent passer par numeroCarte');
cas('cartes : le tiroir et le liège montrent un numéro même sans id propre (clé de la base), jamais une carte nue');

console.log('\n' + ok + ' cas, tous passés.');
