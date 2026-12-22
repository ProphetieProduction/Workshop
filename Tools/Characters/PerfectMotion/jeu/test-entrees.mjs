// node test-entrees.mjs : lecture d'Input.json, clavier QWERTY/AZERTY, Maj jamais coincée, correction d'un os.
import { creerEntrees, testDeTouche } from './entrees.mjs';
import { poids, appliquer } from './correction.mjs';
import * as THREE from '../../../../Workshop/Core/visionneuse/three/lib/three.core.min.js';
import fs from 'node:fs'; import assert from 'node:assert/strict';
let n = 0; const ok = (t, f) => { f(); n++; console.log('ok  ' + t); };
const rows = JSON.parse(fs.readFileSync(new URL('./Input.json', import.meta.url), 'utf8')).rows;
const cible = new EventTarget(); const clav = (type, props) => { const e = new Event(type, { cancelable: true }); Object.assign(e, { repeat: false, shiftKey: false, key: '', code: '' }, props); cible.dispatchEvent(e); return e; };
const en = creerEntrees(rows, cible);
ok('Input.json : les actions du gabarit sont là', () => { const ids = rows.map(r => r.id); for (const i of ['MoveForward', 'MoveBack', 'MoveLeft', 'MoveRight', 'Jump', 'Run', 'Gestures', 'Interact', 'Pause', 'Heroes']) assert.ok(ids.includes(i), i); assert.ok(!rows.some(r => r.kb.includes('LeftControl')), 'Ctrl ferme la fenêtre avec W'); });
ok('W (QWERTY) et Z (AZERTY) avancent ; relâcher arrête', () => {
  clav('keydown', { code: 'KeyW', key: 'w' }); assert.ok(en.tenu('MoveForward')); clav('keyup', { code: 'KeyW', key: 'w' }); assert.ok(!en.tenu('MoveForward'));
  clav('keydown', { code: 'KeyZ', key: 'z' }); assert.ok(en.tenu('MoveForward')); clav('keyup', { code: 'KeyZ', key: 'z' });
  clav('keydown', { code: 'KeyW', key: 'z' }); assert.ok(en.tenu('MoveForward'), 'clavier AZERTY : la touche W porte la lettre Z'); clav('keyup', { code: 'KeyW', key: 'z' });
});
ok('appui = une seule fois (pas de répétition) ; effacé en fin d’image', () => {
  clav('keydown', { code: 'Space', key: ' ' }); clav('keydown', { code: 'Space', key: ' ', repeat: true }); assert.ok(en.presse('Jump')); en.finImage(); assert.ok(!en.presse('Jump')); assert.ok(en.tenu('Jump')); clav('keyup', { code: 'Space' });
});
ok('Maj suit toujours l’état réel : on ne reste jamais « en train de courir »', () => {
  clav('keydown', { code: 'ShiftLeft', key: 'Shift', shiftKey: true }); assert.ok(en.tenu('Run'));
  clav('keydown', { code: 'KeyW', key: 'W', shiftKey: true }); assert.ok(en.tenu('Run') && en.tenu('MoveForward'));
  clav('keyup', { code: 'KeyW', key: 'w', shiftKey: false }); assert.ok(!en.tenu('Run'), 'Maj relâchée sans évènement propre : la lecture de shiftKey suffit'); assert.ok(!en.tenu('MoveForward'));
});
ok('perdre le focus relâche tout', () => { clav('keydown', { code: 'KeyD', key: 'd' }); assert.ok(en.tenu('MoveRight')); cible.dispatchEvent(new Event('blur')); assert.ok(!en.tenu('MoveRight')); });
ok('retire la touche preventDefault seulement si captée', () => { const e = clav('keydown', { code: 'KeyP', key: 'p' }); assert.ok(e.defaultPrevented); clav('keyup', { code: 'KeyP' }); const e2 = clav('keydown', { code: 'F5', key: 'F5' }); assert.ok(!e2.defaultPrevented); });
ok('poids : 1 dans la zone, 0 loin, fondu autour', () => {
  const c = { portee: 'ici', ici: 1 }; assert.equal(poids(c, 1, 3), 1); assert.equal(poids(c, 1.3, 3), 1); assert.equal(poids(c, 2, 3), 0); const f = poids(c, 1.4, 3); assert.ok(f > 0 && f < 1);
  assert.equal(poids({ portee: 'tout' }, 2, 3), 1); assert.equal(poids({ portee: 'plage', t0: 1, t1: 2 }, 1.5, 3), 1); assert.equal(poids({ portee: 'plage', t0: 2, t1: 1 }, 0, 3), 0);
});
ok('appliquer : tourne l’os pendant la zone seulement', () => {
  const t = new THREE.QuaternionKeyframeTrack('calf_l.quaternion', [0, 1, 2, 3], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]); const clip = new THREE.AnimationClip('c', 3, [t]);
  appliquer(THREE, clip, [{ os: 'calf_l', rx: 90, ry: 0, rz: 0, portee: 'ici', ici: 1 }]);
  const v = clip.tracks[0].values, q1 = new THREE.Quaternion().fromArray(v, 4), q3 = new THREE.Quaternion().fromArray(v, 12);
  assert.ok(Math.abs(2 * Math.acos(Math.min(1, Math.abs(q1.w))) * 180 / Math.PI - 90) < 0.5, 'tourné de 90° à t=1'); assert.ok(Math.abs(q3.w - 1) < 1e-6, 'intact à t=3');
});
console.log(n + ' cas ok');
