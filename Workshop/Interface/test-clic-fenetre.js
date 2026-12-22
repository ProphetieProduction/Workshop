// Clic dehors d'une fenêtre : ferme seulement, n'ouvre pas le bureau dessous (Steve, 22 nov. 2026).
'use strict';
const assert = require('assert');
const F = require('./clic-fenetre.js');

let ok = 0;
function cas(s) { ok++; console.log('ok   ' + s); }

assert.strictEqual(F.decision({ fenetre: false }), 'libre');
assert.strictEqual(F.decision({}), 'libre');
cas('sans fenêtre : le toucher reste libre');

assert.strictEqual(F.decision({ fenetre: true, dansFenetre: true, controleFixe: false }), 'dans');
assert.strictEqual(F.decision({ fenetre: true, dansFenetre: true, controleFixe: true }), 'dans');
cas('clic dans la fenêtre : elle garde le clic (pas de fermeture)');

assert.strictEqual(F.decision({ fenetre: true, dansFenetre: false, controleFixe: true }), 'controle');
cas('clic sur un contrôle fixe : il reste utilisable');

assert.strictEqual(F.decision({ fenetre: true, dansFenetre: false, controleFixe: false }), 'fermer');
cas('clic dehors (même sur un autre bureau) : fermer seulement');

const els = {
  bulle: { id: 'bulle', hidden: false },
  classeur: { id: 'classeur', hidden: false }
};
const get = id => els[id] || null;
assert.strictEqual(F.fenetreDuDessus(get).id, 'bulle');
els.jukeboxPanneau = { id: 'jukeboxPanneau', hidden: false };
assert.strictEqual(F.fenetreDuDessus(get).id, 'jukeboxPanneau');
els.jukeboxPanneau.hidden = true;
els.carteSouhait = { id: 'carteSouhait', hidden: false };
assert.strictEqual(F.fenetreDuDessus(get).id, 'carteSouhait');
els.carteSouhait.hidden = true;
els.bulle.hidden = true;
assert.strictEqual(F.fenetreDuDessus(get).id, 'classeur');
els.classeur.hidden = true;
assert.strictEqual(F.fenetreDuDessus(get), null);
cas('ordre des fenêtres : jukebox, carte souhait, bulle, classeur, arbre');
els.arbre = { id: 'arbre', hidden: false }; els.visionneuse = { id: 'visionneuse', hidden: false };
assert.strictEqual(F.fenetreDuDessus(get).id, 'visionneuse');
els.visionneuse.hidden = true; assert.strictEqual(F.fenetreDuDessus(get).id, 'arbre'); els.arbre.hidden = true;
assert.ok(F.ORDRE_FENETRES.indexOf('visionneuse') < F.ORDRE_FENETRES.indexOf('arbre'));
cas('la visionneuse passe au-dessus de l\'arborescence : un clic dehors la ferme seule');

const cible = id => ({ closest: sel => sel.split(',').map(s => s.trim()).indexOf('#' + id) >= 0 ? { id: id } : null });
assert.strictEqual(F.estControleFixe(cible('coinActions'), { id: 'bulle' }), true);
assert.strictEqual(F.estControleFixe(cible('centreHaut'), { id: 'bulle' }), true);
assert.strictEqual(F.estControleFixe(cible('menusScene'), { id: 'bulle' }), true);
assert.strictEqual(F.estControleFixe(cible('wishlist'), { id: 'bulle' }), true);
assert.strictEqual(F.estControleFixe(cible('wishlist'), { id: 'carteSouhait' }), false);
assert.strictEqual(F.estControleFixe(cible('coinActions'), { id: 'carteSouhait' }), true);
assert.strictEqual(F.estControleFixe(cible('monde'), { id: 'bulle' }), false);
assert.strictEqual(F.estControleFixe(null, { id: 'bulle' }), false);
cas('contrôles fixes : mute, en-tête, menus, wishlist ; wishlist pas exempte sous la carte souhait');

const fen = { id: 'bulle', contains: el => el === 'dedans' };
assert.strictEqual(F.dansFenetre('dedans', fen), true);
assert.strictEqual(F.dansFenetre('dehors', fen), false);
assert.strictEqual(F.dansFenetre('dedans', null), false);
cas('dansFenetre : seulement si la cible est dans la fenêtre ouverte');

console.log(ok + ' cas ok');
