// Test de la langue de l'interface (anglais par défaut, sélecteur EN / FR) : node test-langue.js
// Aucun serveur, aucune base. Le choix commun est écrit dans un fichier de %TEMP% (WORKSHOP_LANGUE_CHOIX), jamais dans choix.json.
//  1. chaque clé de en.json existe dans fr.json et inversement (et dans toute autre langue ajoutée) ; aucune valeur vide ;
//  2. en.json ne contient pas de français (accents, guillemets « ») ;
//  3. langue.js : traduction, repli anglais puis clé, variables {n}, liste des langues construite depuis les dictionnaires ;
//  4. serveur.js : défaut = en, écriture / lecture du choix commun, langue inconnue refusée, script servi avec les dictionnaires ;
//  5. pages traitées : tout texte visible et tout placeholder / title / aria-label passent par data-i18n (donc rien de français en mode en),
//     et chaque clé utilisée (HTML et JS) existe dans en.json ; le sélecteur est en haut à droite de l'Accueil.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ICI = __dirname, DIR_PROGRAMME = path.resolve(ICI, '..', '..'), ENGINE = path.resolve(DIR_PROGRAMME, '..');
process.env.WORKSHOP_LANGUE_CHOIX = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'test-langue-')), 'choix.json');
const L = require('./langue.js'), S = require('./serveur.js');
const lire = f => fs.readFileSync(f, 'utf8');
const dict = c => JSON.parse(lire(path.join(ICI, c + '.json')));
const EN = dict('en'), FR = dict('fr');
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };

// 1. Parité des clés
const cles = d => Object.keys(d).filter(k => k !== '_meta');
for (const c of S.codes()) {
  const d = dict(c);
  assert.ok(d._meta && d._meta.nom && d._meta.court, c + '.json : _meta { nom, court } manquant');
  const manque = cles(EN).filter(k => !(k in d)), trop = cles(d).filter(k => !(k in EN));
  assert.deepStrictEqual(manque, [], c + '.json : clés de en.json absentes');
  assert.deepStrictEqual(trop, [], c + '.json : clés absentes de en.json');
  for (const k of cles(d)) assert.ok(typeof d[k] === 'string' && d[k].trim(), c + '.json : valeur vide pour ' + k);
}
// os gauche / droit : le code fournit {os} et {min} ; le français met l'adjectif après ({os} droit), l'anglais avant (Right {min}).
for (const k of cles(EN).filter(k => !/^perfectmotion\.os\.(gauche|droit|droite)$/.test(k))) { const v = s => (String(s).match(/\{\w+\}/g) || []).sort().join(); assert.strictEqual(v(FR[k]), v(EN[k]), 'variables différentes en / fr : ' + k); }
cas('en.json et fr.json : mêmes ' + cles(EN).length + ' clés, mêmes variables {x}, aucune valeur vide');

// 2. Pas de français dans en.json
const FRANCAIS = /[éèêëàâçùûôîœ«»]|\b(le|la|les|des|une|pour|avec|aucun|aucune)\b/i;
const permis = new Set(['jukebox.menuCombatVille']);
const fautifs = cles(EN).filter(k => !permis.has(k) && FRANCAIS.test(EN[k].replace(/<[^>]+>|\{\w+\}/g, '').replace(/voix_replique|Vetements|Tenues|taches\.db|Lots\//g, '')));
assert.deepStrictEqual(fautifs, [], 'du français dans en.json');
cas('en.json : aucun accent français, aucun « », aucun article français');

// 3. Fonctions pures du client
const D = { en: { _meta: { nom: 'English', court: 'EN' }, a: 'Hello {nom}', b: 'Only EN' }, fr: { _meta: { nom: 'Français', court: 'FR' }, a: 'Bonjour {nom}' }, de: { a: 'Hallo' } };
assert.strictEqual(L.traduire(D, 'fr', 'a', { nom: 'Steve' }), 'Bonjour Steve');
assert.strictEqual(L.traduire(D, 'fr', 'b'), 'Only EN', 'repli : anglais');
assert.strictEqual(L.traduire(D, 'fr', 'zz.inconnue'), 'zz.inconnue', 'repli : la clé');
assert.strictEqual(L.remplir('{n} / {x}', { n: 3 }), '3 / {x}', 'variable absente : laissée telle quelle');
assert.deepStrictEqual(L.listeLangues(D).map(l => l.code), ['en', 'de', 'fr'], 'en d\'abord, puis ordre alphabétique');
assert.deepStrictEqual(L.listeLangues(D)[2], { code: 'fr', nom: 'Français', court: 'FR' });
assert.deepStrictEqual(L.listeLangues(D)[1], { code: 'de', nom: 'de', court: 'DE' }, 'sans _meta : code en majuscules');
assert.deepStrictEqual(L.lireAttr('title:a.b; aria-label:c'), [['title', 'a.b'], ['aria-label', 'c']]);
cas('langue.js : traduction, repli anglais puis clé, {variables}, liste des langues, data-i18n-attr');

// 4. Serveur : choix commun (fichier de %TEMP%)
assert.ok(S.codes().includes('en') && S.codes().includes('fr') && S.codes()[0] === 'en', 'en en tête des langues');
assert.strictEqual(S.lire(), 'en', 'défaut = anglais (aucun choix enregistré)');
assert.strictEqual(S.ecrire('fr'), 'fr'); assert.strictEqual(S.lire(), 'fr');
assert.throws(() => S.ecrire('xx'), /unknown language/);
assert.strictEqual(S.lire(), 'fr', 'langue inconnue : le choix ne change pas');
const js = S.script();
assert.ok(/^window\.LANGUE_DICTS=\{/.test(js) && js.includes('window.LANGUE_SERVEUR="fr"') && js.includes('function traduire('), 'script servi : dictionnaires + choix + client');
S.ecrire('en');
assert.ok(!fs.existsSync(path.join(ICI, 'choix.json')) || S.FICHIER_CHOIX !== path.join(ICI, 'choix.json'), 'le test n\'écrit jamais le vrai choix.json');
cas('serveur.js : défaut en, choix commun écrit / relu, langue inconnue refusée, script = dictionnaires + choix');

// 5. Pages traitées : texte visible et attributs passent par data-i18n ; clés connues
const PAGES = ['Workshop/Interface/index.html', 'Tools/Characters/CrazyThreads/index.html', 'Tools/Characters/SoulForge/page.html', 'Tools/Characters/PerfectMotion/page.html',
  'Tools/Audio/Jukebox/index.html', 'Tools/Characters/VoiceForge/index.html', 'Tools/Catalogue/TriCatalogue/index.html'];
const VIDES = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const NOMS_PROPRES = /^(Jukebox|Voice Forge|Perfect Motion|SoulForge|Crazy Threads|Prompt|Prompts|Style|Instruments|Volume|Notes|Tags|Stats|OK|Tempo \(BPM\)|Low poly|Wishlist|fr|en)$/;
const lettres = t => /[A-Za-zÀ-ÿ]{2,}/.test(t.replace(/&[a-z]+;|&#\d+;/g, ''));
function verifierPage(rel) {
  const s = lire(path.join(ENGINE, rel)), fautes = [], utilisees = new Set();
  assert.ok(s.includes('<script src="/langue/langue.js"></script>'), rel + ' : /langue/langue.js absent');
  assert.ok(/<html lang="en"/.test(s), rel + ' : <html lang="en"> attendu (anglais par défaut)');
  const corps = s.slice(s.search(/<body[^>]*>/));
  const pile = []; let m; const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
  while ((m = re.exec(corps))) {
    if (m[0].startsWith('<!--')) continue;
    if (m[4] !== undefined) {
      const brut = pile.some(p => p.nom === 'style' || p.nom === 'script' || p.nom === 'code' || p.nom === 'kbd'); // code : chemins, noms de fichiers (jamais traduits)
      if (!brut && lettres(m[4]) && !NOMS_PROPRES.test(m[4].trim()) && !pile.some(p => p.i18n)) fautes.push('texte : « ' + m[4].trim().slice(0, 60) + ' »');
      continue;
    }
    const ferme = m[1] === '/', nom = m[2].toLowerCase(), attrs = m[3] || '';
    if (ferme) { const i = pile.map(p => p.nom).lastIndexOf(nom); if (i >= 0) pile.length = i; continue; }
    if (pile.some(p => p.nom === 'script')) continue;
    // data-i18n-js : libellé posé par le JS de la page (ex. colonnes de la wishlist, accueil.js nommerColonnes) ; même exigence de clé
    const k = /data-i18n(?:-html|-js)?="([^"]+)"/.exec(attrs); if (k) utilisees.add(k[1]);
    const ka = /data-i18n-attr="([^"]+)"/.exec(attrs), couverts = ka ? L.lireAttr(ka[1]) : [];
    for (const [, c] of couverts) utilisees.add(c);
    for (const at of ['placeholder', 'title', 'aria-label']) {
      const v = new RegExp('\\s' + at + '="([^"]*)"').exec(attrs);
      if (v && lettres(v[1]) && !NOMS_PROPRES.test(v[1]) && !/^[A-Z]$|^N :|^L$|^Z$/.test(v[1]) && !couverts.some(x => x[0] === at)) fautes.push(at + ' : « ' + v[1].slice(0, 60) + ' »');
    }
    if (!VIDES.has(nom) && !/\/$/.test(attrs.trim())) pile.push({ nom, i18n: !!k });
  }
  const inconnues = [...utilisees].filter(c => !(c in EN));
  assert.deepStrictEqual(fautes, [], rel + ' : texte visible sans data-i18n');
  assert.deepStrictEqual(inconnues, [], rel + ' : clés absentes de en.json');
  return utilisees.size;
}
let n = 0; for (const p of PAGES) n += verifierPage(p);
cas(PAGES.length + ' pages : tout texte visible et tout placeholder / title / aria-label passent par data-i18n (' + n + ' clés, toutes dans en.json)');

// Clés écrites en toutes lettres dans le JS (tl / tc / tx / tr / Langue.t, ternaires compris) : toutes connues ; les préfixes « x.y. » sont dynamiques.
const JS = ['Workshop/Interface/accueil.js', 'Workshop/Interface/bureau.js', 'Workshop/Interface/scene.js', 'Workshop/Interface/musique.js',
  'Workshop/Core/public/workshop.js', ...PAGES];
const PREFIXES = [...new Set(cles(EN).map(k => k.split('.')[0]))];
const reCle = new RegExp("'((?:" + PREFIXES.join('|') + ")\\.[\\w.-]*[\\w-])'", 'g');
const absentes = [];
for (const f of JS) { const s = lire(path.join(ENGINE, f)).replace(/^\s*\/\/.*$/gm, ''); let m; while ((m = reCle.exec(s))) if (!(m[1] in EN) && !/\.$/.test(m[1])) absentes.push(f.split('/').slice(-2).join('/') + ' : ' + m[1]); }
assert.deepStrictEqual([...new Set(absentes)], [], 'clés du JS absentes de en.json');
cas('JS : chaque clé écrite en toutes lettres existe dans en.json');

// Clés relatives (aide locale qui ajoute un préfixe : tj('b.ecouter') = jukebox.b.ecouter ; LT('prive') côté serveur…) : toutes connues,
// sinon la clé brute s'afficherait. Les clés construites (« 'etat.' + x ») sont dynamiques et ne sont pas vérifiées ici.
const RELATIVES = [['Tools/Audio/Jukebox/index.html', 'tj', 'jukebox.'], ['Tools/Characters/VoiceForge/index.html', 'tv', 'voiceforge.'],
  ['Workshop/Core/visionneuse/visionneuse-client.js', 'T', 'visionneuse.'], ['Workshop/Core/visionneuse/visionneuse.js', 'LT', 'visionneuse.err.'],
  ['Workshop/Core/public/validation-barre.js', 'T', 'validation.'], ['Workshop/Core/noyau.js', 'LT', 'serveur.'], ['Workshop/Core/fournisseurs.js', 'LT', 'fournisseurs.'],
  ['Tools/Audio/Jukebox/serveur.js', 'LT', 'jukebox.srv.'], ['Tools/Characters/VoiceForge/serveur.js', 'LT', 'voiceforge.srv.'], ['Workshop/Interface/serveur.js', 'LT', 'accueil.srv.'],
  ['Tools/Characters/CrazyThreads/serveur.js', 'LT', 'crazythreads.srv.'], ['Tools/Characters/SoulForge/module.js', 'LT', 'soulforge.srv.'], ['Tools/Characters/PerfectMotion/module.js', 'LT', 'perfectmotion.srv.'],
  ['Tools/Catalogue/TriCatalogue/serveur.js', 'LT', 'catalogue.srv.'], ['Tools/Characters/PerfectMotion/jeu/jeu.mjs', 'T', 'perfectmotion.'], ['Tools/Characters/PerfectMotion/jeu/pause.mjs', 'T', 'perfectmotion.'],
  ['Tools/Characters/PerfectMotion/jeu/salle.mjs', 'T', 'perfectmotion.']];
const absentesRel = []; let nRel = 0;
for (const [f, aide, pre] of RELATIVES) {
  const s = lire(path.join(ENGINE, f)).replace(/^\s*\/\/.*$/gm, ''), re = new RegExp('(?<![\\w.])' + aide + "\\('([\\w.]+)'", 'g'); let m;
  while ((m = re.exec(s))) { if (/\.$/.test(m[1])) continue; nRel++; if (!((pre + m[1]) in EN)) absentesRel.push(f.split('/').slice(-2).join('/') + ' : ' + pre + m[1]); }
}
assert.deepStrictEqual([...new Set(absentesRel)], [], 'clés relatives absentes de en.json');
cas('JS et serveurs : ' + nRel + ' clés relatives (tj, tv, T, LT…) toutes dans en.json');

// Sélecteur de l'Accueil : en haut à droite, construit depuis les dictionnaires
const acc = lire(path.join(DIR_PROGRAMME, 'Interface', 'index.html'));
assert.ok(/<div id="coinHaut">[\s\S]*?<div id="choixLangue"><\/div>/.test(acc) && /Langue\.selecteur\(document\.getElementById\('choixLangue'\)\)/.test(acc), 'sélecteur #choixLangue dans #coinHaut');
assert.ok(/\.langue-sel/.test(lire(path.join(DIR_PROGRAMME, 'Interface', 'accueil.css'))), 'style du sélecteur');
assert.ok(/function ouvrirListe\(/.test(lire(path.join(ICI, 'langue.js'))) && !/langue-sep/.test(lire(path.join(ICI, 'langue.js'))), 'sélecteur fermé = langue courante seule (liste créée au clic)');
cas('Accueil : sélecteur « 🌐 EN » en haut à droite (#coinHaut, à côté de l\'horloge), liste au clic seulement (rendu vérifié par test-langue-dom.js)');

console.log('\ntest-langue : OK (' + ok + ' cas)');
