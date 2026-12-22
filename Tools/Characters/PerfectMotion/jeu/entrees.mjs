// Lecture des touches d'après Input.json (gabarit studio §2 « Contrôles ») : aucune touche n'est écrite dans le code.
// Un nom de touche (« W », « SpaceBar », « LeftShift ») devient un test sur l'évènement clavier. Les lettres marchent par leur position physique
// (QWERTY) ET par leur lettre (AZERTY), comme les deux touches par défaut du gabarit.
const CODES = { SpaceBar: 'Space', LeftShift: 'ShiftLeft', RightShift: 'ShiftRight', LeftControl: 'ControlLeft', Tab: 'Tab', Escape: 'Escape', Enter: 'Enter', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight' };
export function testDeTouche(nom) {
  if (/^[A-Za-z]$/.test(nom)) { const L = nom.toLowerCase(), code = 'Key' + nom.toUpperCase(); return e => e.code === code || (e.key || '').toLowerCase() === L; }
  const code = CODES[nom] || nom; return e => e.code === code;
}

// rows = le tableau « rows » d'Input.json. actif() : faux quand une zone de saisie a le focus (rien n'est capté).
export function creerEntrees(rows, cible, actif = () => true) {
  const lignes = rows.filter(r => r.kb && r.kb.length).map(r => ({ id: r.id, maj: r.kb.includes('LeftShift') || r.kb.includes('RightShift'), tests: r.kb.map(testDeTouche) }));
  const bas = {}, appuis = new Set();
  const sur = (ev, f) => { cible.addEventListener(ev, f); return () => cible.removeEventListener(ev, f); };
  const syncMaj = e => { for (const l of lignes) if (l.maj) bas[l.id] = !!e.shiftKey; };   // Maj lue sur chaque évènement : jamais « coincée »
  const retirer = [
    sur('keydown', e => { syncMaj(e); if (!actif()) return; let pris = false; for (const l of lignes) if (!l.maj && l.tests.some(t => t(e))) { pris = true; if (!bas[l.id] && !e.repeat) appuis.add(l.id); bas[l.id] = true; } if (pris) e.preventDefault(); }),
    sur('keyup', e => { syncMaj(e); for (const l of lignes) if (!l.maj && l.tests.some(t => t(e))) bas[l.id] = false; }),
    sur('blur', () => { for (const k of Object.keys(bas)) bas[k] = false; appuis.clear(); }),
  ];
  return {
    tenu: id => !!bas[id],
    presse: id => appuis.has(id),          // appui survenu depuis la dernière image
    finImage: () => appuis.clear(),
    effacer: () => { for (const k of Object.keys(bas)) bas[k] = false; appuis.clear(); },
    lignes: rows,
    detruire: () => retirer.forEach(f => f()),
  };
}
