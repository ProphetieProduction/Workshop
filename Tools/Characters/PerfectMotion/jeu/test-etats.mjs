// node test-etats.mjs
import { ETAT, TABLE, CLIPS, ESSENTIELS, SAUT_PHYS, tempsEnAir, hauteurSaut, suivant, cadence, nouvelleMachine } from './etats.mjs';
import assert from 'node:assert/strict';
let n = 0; const ok = (t, f) => { f(); n++; console.log('ok  ' + t); };
const E = (o = {}) => Object.assign({ avance: false, course: false, saut: false, interagir: false, geste: false, fini: false, atterri: false, assisPossible: false, tEtat: 0 }, o);

ok('chaque état a un clip connu, un nom et une vitesse', () => { for (const [k, e] of Object.entries(TABLE)) { assert.ok(e.nom, k); assert.ok(CLIPS[e.cle], k + ' -> ' + e.cle); assert.equal(typeof e.vitesse, 'number', k); } });
ok('seuls des clips Tripo ; les clips essentiels existent et ne sont pas dynamiques', () => { for (const [k, c] of Object.entries(CLIPS)) assert.equal(c.source, 'tripo', k); for (const c of ESSENTIELS) { assert.ok(CLIPS[c], c); assert.ok(!CLIPS[c].dynamique, c); } });
ok('sans direction : repos ; direction : marche ; Maj : course', () => {
  assert.equal(suivant(ETAT.MARCHE, E()), ETAT.REPOS); assert.equal(suivant(ETAT.REPOS, E({ avance: true })), ETAT.MARCHE);
  assert.equal(suivant(ETAT.REPOS, E({ avance: true, course: true })), ETAT.COURSE); assert.equal(suivant(ETAT.COURSE, E({ avance: true })), ETAT.MARCHE);
});
ok('le saut a trois temps : élan (temps fixe) -> en l’air (jusqu’à l’atterrissage) -> réception (temps fixe) -> libre', () => {
  for (const s of [ETAT.REPOS, ETAT.MARCHE, ETAT.COURSE]) assert.equal(suivant(s, E({ saut: true })), ETAT.SAUT_DEBUT, s);
  assert.equal(suivant(ETAT.SAUT_DEBUT, E({ tEtat: 0.1 })), ETAT.SAUT_DEBUT); assert.equal(suivant(ETAT.SAUT_DEBUT, E({ tEtat: 0.2 })), ETAT.SAUT);
  assert.equal(suivant(ETAT.SAUT, E()), ETAT.SAUT); assert.equal(suivant(ETAT.SAUT, E({ saut: true })), ETAT.SAUT); assert.equal(suivant(ETAT.SAUT, E({ atterri: true })), ETAT.SAUT_FIN);
  assert.equal(suivant(ETAT.SAUT_FIN, E({ tEtat: 0.1 })), ETAT.SAUT_FIN); assert.equal(suivant(ETAT.SAUT_FIN, E({ tEtat: 0.2 })), ETAT.REPOS); assert.equal(suivant(ETAT.SAUT_FIN, E({ tEtat: 0.2, avance: true, course: true })), ETAT.COURSE);
});
ok('un appui de saut pendant l’élan, en l’air ou à la réception ne fait rien de plus', () => { for (const s of [ETAT.SAUT_DEBUT, ETAT.SAUT, ETAT.SAUT_FIN]) assert.equal(suivant(s, E({ saut: true, tEtat: 0.05 })), s); });
ok("s'asseoir : E près d'un siège seulement ; E ou une direction pour se lever", () => {
  const m = nouvelleMachine();
  let t = 0;
  const pas = (e, attendu) => { m.pas(E(e), t++); assert.equal(m.etat, attendu); };
  pas({ interagir: true }, ETAT.REPOS);
  pas({ interagir: true, assisPossible: true }, ETAT.APPROCHE);
  pas({ place: true }, ETAT.DESCENTE);
  pas({ pose: 0.4, interagir: true }, ETAT.LEVER);
  pas({ pose: 0.2, interagir: true }, ETAT.DESCENTE);
  pas({ pose: 1 }, ETAT.ASSIS);
  pas({}, ETAT.ASSIS);
  pas({ avance: true }, ETAT.LEVER);
  pas({ pose: 0 }, ETAT.SORTIE);
  pas({ sorti: true, avance: true }, ETAT.MARCHE);
  pas({ interagir: true, assisPossible: true }, ETAT.APPROCHE);
  pas({ interagir: true }, ETAT.SORTIE);
  pas({ sorti: true }, ETAT.REPOS);
});
ok('geste : demandé depuis un état libre ; va jusqu’au bout ; bouger l’interrompt', () => {
  for (const s of [ETAT.REPOS, ETAT.MARCHE, ETAT.COURSE]) assert.equal(suivant(s, E({ geste: true })), ETAT.GESTE, s);
  assert.equal(suivant(ETAT.GESTE, E()), ETAT.GESTE); assert.equal(suivant(ETAT.GESTE, E({ geste: true })), ETAT.GESTE);
  assert.equal(suivant(ETAT.GESTE, E({ fini: true })), ETAT.REPOS); assert.equal(suivant(ETAT.GESTE, E({ avance: true })), ETAT.MARCHE);
  assert.equal(suivant(ETAT.ASSIS, E({ geste: true })), ETAT.LEVER, 'geste plein corps : se lever avant de le jouer');
});
ok('état inconnu : erreur', () => assert.throws(() => suivant('vole', E())));
ok('trajectoire du saut : ~0,86 m de haut, 0,7 s en l’air (un vrai saut, pas un sautillement)', () => {
  assert.ok(Math.abs(hauteurSaut() - 0.86) < 0.02, String(hauteurSaut())); assert.ok(Math.abs(tempsEnAir() - 0.7) < 0.01);
  let y = 0, vy = SAUT_PHYS.vitesse, t = 0, max = 0; const dt = 1 / 240; while (t < 2) { vy -= SAUT_PHYS.gravite * dt; y += vy * dt; t += dt; max = Math.max(max, y); if (y <= 0) break; }
  assert.ok(Math.abs(max - hauteurSaut()) < 0.03 && Math.abs(t - tempsEnAir()) < 0.02, max + ' ' + t);   // la simulation pas à pas a une petite erreur d'intégration
});
ok('cadence : le pas suit la vitesse ; chaque morceau du saut remplit exactement le temps qui lui est donné', () => {
  assert.equal(cadence(ETAT.REPOS, 1.8), 1); const c = cadence(ETAT.MARCHE, 1.8); assert.ok(c > 1 && c < 1.5, String(c)); assert.ok(cadence(ETAT.MARCHE, 2.5) < cadence(ETAT.MARCHE, 1.3));
  const long = cle => CLIPS[cle].segment[1] - CLIPS[cle].segment[0];
  assert.ok(Math.abs(long('jump_start') / cadence(ETAT.SAUT_DEBUT, 1.8) - TABLE[ETAT.SAUT_DEBUT].duree) < 1e-9);
  assert.ok(Math.abs(long('jump_air') / cadence(ETAT.SAUT, 1.8) - tempsEnAir()) < 1e-9);
  assert.ok(Math.abs(long('jump_land') / cadence(ETAT.SAUT_FIN, 1.8) - TABLE[ETAT.SAUT_FIN].duree) < 1e-9);
});
ok('les trois morceaux du saut se suivent sans trou ni recouvrement dans le clip', () => { assert.equal(CLIPS.jump_start.segment[1], CLIPS.jump_air.segment[0]); assert.equal(CLIPS.jump_air.segment[1], CLIPS.jump_land.segment[0]); });
ok('machine : journal des transitions, sans doublon ; le saut s’enchaîne par le temps', () => {
  const m = nouvelleMachine(); assert.equal(m.pas(E(), 0), false);
  assert.equal(m.pas(E({ avance: true }), 1), true); assert.equal(m.pas(E({ avance: true }), 2), false);
  assert.equal(m.pas(E({ saut: true, avance: true }), 3), true); assert.equal(m.etat, ETAT.SAUT_DEBUT);
  assert.equal(m.pas(E({ avance: true }), 3.1), false); assert.equal(m.pas(E({ avance: true }), 3.25), true); assert.equal(m.etat, ETAT.SAUT);
  assert.equal(m.pas(E({ atterri: true }), 3.9), true); assert.equal(m.etat, ETAT.SAUT_FIN); assert.equal(m.pas(E(), 4.2), true); assert.equal(m.etat, ETAT.REPOS);
  assert.deepEqual(m.journal.map(j => j.vers), [ETAT.MARCHE, ETAT.SAUT_DEBUT, ETAT.SAUT, ETAT.SAUT_FIN, ETAT.REPOS]);
});
console.log(n + ' cas ok');
