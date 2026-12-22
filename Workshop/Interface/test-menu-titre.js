// Une seule pastille titre-menu (Steve, 28 nov. 2026, 14 h 06) et plus de colonne de zoom à gauche (28 nov., 14 h 28) : node test-menu-titre.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const scene = fs.readFileSync(path.join(__dirname, 'scene.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'accueil.css'), 'utf8');
const accueil = fs.readFileSync(path.join(__dirname, 'accueil.js'), 'utf8');
const musique = fs.readFileSync(path.join(__dirname, 'musique.js'), 'utf8');
const bureau = fs.readFileSync(path.join(__dirname, 'bureau.js'), 'utf8');
const clic = fs.readFileSync(path.join(__dirname, 'clic-fenetre.js'), 'utf8');
const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'Core', 'langue', 'en.json'), 'utf8'));
let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }

cas('#titre est un bouton menu (data-menu=accueil, aria-expanded, aria-haspopup, chevron)', () => {
  assert.ok(/<button type="button" id="titre"[^>]*data-menu="accueil"/.test(html), 'bouton #titre data-menu');
  assert.ok(/id="titre"[^>]*aria-expanded="false"/.test(html), 'aria-expanded');
  assert.ok(/id="titre"[^>]*aria-haspopup="true"/.test(html), 'aria-haspopup');
  assert.ok(/class="caret"[^>]*>▾/.test(html), 'chevron');
  assert.ok(/data-i18n="accueil\.page\.titre"/.test(html), 'libelle i18n');
  assert.ok(!/<div id="titre">/.test(html), 'plus un div');
});

cas('scene.js : pas de 2e pastille pour la zone accueil, #titre entre dans #menusScene', () => {
  assert.ok(/filter\(z => z\.id !== 'accueil'\)/.test(scene), 'filtre zone accueil');
  assert.ok(/nav\.appendChild\(titre\)/.test(scene), 'deplace #titre');
  assert.ok(/if \(n\.id !== 'titre'\) n\.remove\(\)/.test(scene), 'langue : garde #titre');
  assert.ok(!/☰.*accueil\.zone\.accueil|zones\.map\(z => '<button class="menu-pilule"/.test(scene), 'ancienne pastille ☰ absente');
});

cas('CSS : #titre est cliquable, #menusScene sans marge a gauche (titre dedans)', () => {
  assert.ok(/#titre\{[^}]*cursor:pointer/.test(css.replace(/\s+/g, '')) || /cursor:pointer/.test(css.match(/#titre\{[^}]+\}/)[0]), 'cursor');
  assert.ok(/#titre \.caret\{/.test(css), 'caret');
  assert.ok(/#menusScene\{[^}]*margin-left:0/.test(css), 'marge');
});

cas('plus de colonne #hud (+, −, carte, son, musique)', () => {
  assert.ok(!/id="hud"/.test(html) && !/id="zoomPlus"/.test(html) && !/id="zoomMoins"/.test(html) && !/id="zoomVue"/.test(html), 'pas dans le HTML');
  assert.ok(!/\$\('zoomPlus'\)/.test(accueil) && !/\$\('zoomVue'\)/.test(accueil), 'plus de handlers zoom HUD');
  assert.ok(!/#hud\{/.test(css) && !/#hud button/.test(css), 'plus de CSS #hud');
  assert.ok(!/id=['"]musique['"]/.test(musique) && !/poserBouton/.test(musique), 'musique.js ne pose plus de bouton HUD');
});

cas('un bouton mute #sonRonfle à côté du soleil, dans #coinActions', () => {
  assert.ok(/id="coinActions"/.test(html) && /id="sonRonfle"/.test(html) && /id="gardeEcran"/.test(html), 'markup');
  const iCoin = html.indexOf('id="coinActions"'), iSon = html.indexOf('id="sonRonfle"'), iSun = html.indexOf('id="gardeEcran"');
  assert.ok(iCoin < iSon && iSon < iSun, 'ordre mute puis soleil');
  assert.ok(/#coinActions\{/.test(css) && /#sonRonfle\{/.test(css), 'css');
  assert.ok(/SELECTEUR_HUD = '#coinActions/.test(clic) && !/#hud,/.test(clic), 'clic-fenetre');
  assert.ok(en['accueil.son.actifs'] === 'Mute' && en['accueil.son.coupes'] === 'Unmute', 'libellés EN');
  assert.ok(!/[éèêàçùûôîïœ«»]|Couper|Rétablir|Ronfle/.test(en['accueil.son.actifs'] + en['accueil.son.coupes']), 'aucun indice FR en EN');
});

cas('zoom : pincer et molette restent, un pincement ne déclenche pas un clic', () => {
  assert.ok(/geste = \{ type: 'pinch'/.test(bureau) && /addEventListener\('wheel'/.test(bureau), 'pinch + wheel');
  assert.ok(/fin d'un pincement : jamais un clic de bureau/.test(bureau) || /type === 'pinch'[\s\S]{0,400}return;/.test(bureau), 'pinch sans tap');
});

console.log('\ntest-menu-titre : OK (' + ok + ' cas)');