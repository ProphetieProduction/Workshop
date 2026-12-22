// Machine à états du personnage de Perfect Motion. Explicite : une énumération, une table, une fonction de transition (règle du studio : jamais d'état en booléens).
// Pur (aucune dépendance) : testable avec Node (test-etats.mjs).
// Pour ajouter un mouvement : une valeur dans ETAT, une ligne dans TABLE (le clip), une règle dans suivant(), un cas dans test-etats.mjs.
// segment = [début, fin] en secondes : on ne joue qu'un morceau du clip.
// Le saut a TROIS temps, tirés d'un seul sautillement du clip « jump » de Tripo (qui en contient 5 d'affilée, ~25 cm chacun) :
//   départ  (0,30 → 0,50 s) : on s'accroupit pour prendre l'élan ;  en l'air (0,50 → 0,95 s) : de l'accroupi du bas au suivant ;  réception (0,95 → 1,15 s) : on amortit.
// La hauteur vient d'une vraie trajectoire (SAUT_PHYS), pas du clip.
// « geste » : n'importe quelle animation du corps, choisie dans le menu des gestes (touche G) ; son nom est donné au jeu, pas écrit ici.
export const CLIPS = Object.freeze({
  idle:       { source: 'tripo', nom: 'idle' },
  walk:       { source: 'tripo', nom: 'walk' },
  run:        { source: 'tripo', nom: 'run' },
  jump_start: { source: 'tripo', nom: 'jump', segment: [0.30, 0.50] },
  jump_air:   { source: 'tripo', nom: 'jump', segment: [0.50, 0.95] },
  jump_land:  { source: 'tripo', nom: 'jump', segment: [0.95, 1.15] },
  sit:        { source: 'tripo', nom: 'sit' },
  geste:      { source: 'tripo', nom: '(choisi dans le menu)', dynamique: true },
});
export const ESSENTIELS = Object.freeze(['idle', 'walk', 'run', 'jump_start', 'jump_air', 'jump_land']);   // chargés avant de jouer ; le reste arrive en arrière-plan

export const ETAT = Object.freeze({ REPOS: 'repos', MARCHE: 'marche', COURSE: 'course', SAUT_DEBUT: 'saut_debut', SAUT: 'saut', SAUT_FIN: 'saut_fin', APPROCHE: 'approche', DESCENTE: 'descente', ASSIS: 'assis', LEVER: 'lever', SORTIE: 'sortie', GESTE: 'geste' });

// Trajectoire du saut : vitesse initiale vers le haut (m/s) et gravité (m/s², plus forte que la vraie pour un saut nerveux).
// Hauteur du sommet = v²/(2g) ; temps en l'air = 2v/g.
export const SAUT_PHYS = Object.freeze({ vitesse: 4.9, gravite: 14 });
export const tempsEnAir = () => 2 * SAUT_PHYS.vitesse / SAUT_PHYS.gravite;      // 0,7 s
export const hauteurSaut = () => SAUT_PHYS.vitesse ** 2 / (2 * SAUT_PHYS.gravite);   // 0,86 m
const longueur = cle => CLIPS[cle].segment[1] - CLIPS[cle].segment[0];

// vitesse = m/s voulus pour un humain de 1,8 m (en l'air : vitesse horizontale permise) ; natif = m/s du clip Tripo tel quel (~1 m de haut) : règle le pas pour que les pieds ne glissent pas ;
// lecture = cadence fixe quand il n'y a pas de natif ; boucle : le clip tourne en boucle ou se joue une fois ; fondu : durée du fondu d'entrée (s) ;
// duree : états qui durent un temps fixe (départ et réception du saut) : on en sort après ce temps.
export const TABLE = Object.freeze({
  [ETAT.REPOS]:      { nom: 'Repos',            cle: 'idle',       boucle: true,  vitesse: 0,   fondu: 0.25 },
  [ETAT.MARCHE]:     { nom: 'Marche',           cle: 'walk',       boucle: true,  vitesse: 1.5, natif: 0.65, fondu: 0.2 },
  [ETAT.COURSE]:     { nom: 'Course',           cle: 'run',        boucle: true,  vitesse: 4.5, natif: 2.3,  fondu: 0.2 },
  [ETAT.SAUT_DEBUT]: { nom: 'Saut (élan)',      cle: 'jump_start', boucle: false, vitesse: 1.5, duree: 0.2, lecture: longueur('jump_start') / 0.2, fondu: 0.08 },
  [ETAT.SAUT]:       { nom: 'Saut (en l\'air)', cle: 'jump_air',   boucle: false, vitesse: 3.5, lecture: longueur('jump_air') / (2 * SAUT_PHYS.vitesse / SAUT_PHYS.gravite), fondu: 0.05 },
  [ETAT.SAUT_FIN]:   { nom: 'Saut (réception)', cle: 'jump_land',  boucle: false, vitesse: 1.5, duree: 0.2, lecture: longueur('jump_land') / 0.2, fondu: 0.05 },
  [ETAT.APPROCHE]:   { nom: 'Approach', cle: 'walk', boucle: true, vitesse: 1.5, natif: 0.65, fondu: 0.16 },
  [ETAT.DESCENTE]:   { nom: 'Sitting down', cle: 'sit', boucle: true, vitesse: 0, duree: 1.15, fondu: 0 },
  [ETAT.LEVER]:      { nom: 'Standing up', cle: 'sit', boucle: true, vitesse: 0, duree: 1, fondu: 0 },
  [ETAT.SORTIE]:     { nom: 'Step away', cle: 'walk', boucle: true, vitesse: 1.5, natif: 0.65, fondu: 0.16 },
  [ETAT.ASSIS]:      { nom: 'Assis',            cle: 'sit',        boucle: true,  vitesse: 0,   fondu: 0.3 },
  [ETAT.GESTE]:      { nom: 'Geste',            cle: 'geste',      boucle: false, vitesse: 0,   fondu: 0.2 },
});

// entrée = { avance, course, saut (appui), interagir (appui), geste (un geste est demandé), fini (le clip à jouer une fois est terminé), atterri (les pieds touchent), assisPossible, tEtat }
const libre = e => e.avance ? (e.course ? ETAT.COURSE : ETAT.MARCHE) : ETAT.REPOS;
export function suivant(etat, e) {
  if (!TABLE[etat]) throw new Error('état inconnu : ' + etat);
  switch (etat) {
    case ETAT.SAUT_DEBUT: return e.tEtat >= TABLE[etat].duree ? ETAT.SAUT : etat;   // l'élan finit, on décolle
    case ETAT.SAUT: return e.atterri ? ETAT.SAUT_FIN : etat;
    case ETAT.SAUT_FIN: return e.tEtat >= TABLE[etat].duree ? libre(e) : etat;
    case ETAT.APPROCHE:
      if (e.interagir || e.avance || e.geste) return ETAT.SORTIE;
      return e.place ? ETAT.DESCENTE : etat;
    case ETAT.DESCENTE:
    case ETAT.ASSIS:
      if (e.interagir || e.avance || e.geste) return ETAT.LEVER;
      return e.pose === 1 ? ETAT.ASSIS : etat;
    case ETAT.LEVER:
      if (e.interagir && !e.geste) return ETAT.DESCENTE;
      return e.pose === 0 ? ETAT.SORTIE : etat;
    case ETAT.SORTIE: return e.sorti ? (e.geste ? ETAT.GESTE : libre(e)) : etat;
    case ETAT.GESTE: return (e.fini || e.avance) ? libre(e) : etat;   // un geste va jusqu'au bout ; bouger l'interrompt
    default:   // états libres : repos, marche, course
      if (e.saut) return ETAT.SAUT_DEBUT;
      if (e.geste) return ETAT.GESTE;
      if (e.interagir && e.assisPossible) return ETAT.APPROCHE;
      return libre(e);
  }
}

// Cadence de lecture d'un état pour un personnage de hauteur h (m).
export function cadence(etat, hauteur) {
  const e = TABLE[etat];
  if (e.natif) return e.vitesse / (e.natif * (hauteur / 1.0));
  return e.lecture || 1;
}

export function nouvelleMachine(etatInitial = ETAT.REPOS) {
  const m = { etat: etatInitial, depuis: 0, journal: [] };
  m.pas = (entree, t) => {
    const n = suivant(m.etat, Object.assign({}, entree, { tEtat: t - m.depuis }));
    if (n !== m.etat) { m.journal.push({ de: m.etat, vers: n, t }); if (m.journal.length > 60) m.journal.shift(); m.etat = n; m.depuis = t; return true; }
    return false;
  };
  return m;
}
