// Accueil du Workshop : grand bureau pannable et zoomable (bureau.js), mode application, Classeur, statuts live, tiroir Wishlist. (rechargement tablettes 23 nov. 2026 : Babillard sur le mur, page unique #mur)
// Utilise workshop.js du noyau ($, esc, toast, api, memLire, memEcrire).
'use strict';
const FUSEAU = undefined; // fuseau de la machine (navigateur)
const HOTE = location.hostname;
const SUR_PC = HOTE === '127.0.0.1' || HOTE === 'localhost';
// Outils qui ne marchent pas à travers le relais : ouverts en direct sur le PC seulement (rempli après vérification).
const CASSE_RELAIS = {};
// Le Babillard n'est plus un iframe : outil 'babillard' (menus, zones) et action 'babillard' (liège du mur) ouvrent la page unique #mur.
const NOMS = { fabrication: 'Fabrication', jeu: 'Le jeu', catalogue: 'Catalogue', chantier: 'Chantier', soulforge: 'SoulForge', crazythreads: 'Crazy Threads', perfectmotion: 'Perfect Motion', voiceforge: 'Voice Forge', jukebox: 'Jukebox' };

// ---------- Bureau : clics, clavier, gestes (pincer / molette : bureau.js) ----------
function actionMonde(el) {
  el.classList.remove('boing'); void el.getBoundingClientRect(); el.classList.add('boing');
  setTimeout(() => el.classList.remove('boing'), 600);
  if (el.dataset.outil) return ouvrirOutil(el.dataset.outil);
  if (el.dataset.bot) return bulleBot(el.dataset.bot);
  const a = el.dataset.action;
  if (a === 'wishlist') ouvrirWishlist(true);
  else if (a === 'classeur') ouvrirClasseur(true);
  else if (a === 'vue') vueEnsemble();
  else if (a === 'aide') aide();
  else if (a === 'arborescence') ouvrirArbre(true);
  else if (a === 'rythme') ouvrirCadran(); // cadran de la scène (scene.js)
  else if (a === 'question') ouvrirQuestion(el.dataset.question); // bulle ❓ d'un bot (scene.js)
  else if (a === 'validation') ouvrirValidations(el.dataset.vbot); // sceau ✔ d'un bot (scene.js)
  else if (a === 'compte-rendu') ouvrirCompteScene(el); // bulle sous la tête (scene.js)
  else if (a === 'jukebox' && window.MUSIQUE) MUSIQUE.ouvrirPanneau(); // jukebox du bureau (scene.js, musique.js)
  else if (a === 'babillard') ouvrirMur(); // liège sur le mur de la scène (scene.js) : page unique du Babillard
}
document.addEventListener('keydown', e => {
  if (outilCourant) { if (e.key === 'Escape' && !e.defaultPrevented) retourWorkshop(); return; } // l'outil garde ses gestes
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const pas = 120;
  if (e.key === 'Escape') { if (fenetreDuDessus()) fermerFenetreDuDessus(); else ouvrirWishlist(false); }
  else if ((e.key === 'Enter' || e.key === ' ') && document.activeElement.closest && document.activeElement.closest('[data-outil],[data-action],[data-bot]') && document.activeElement.closest('#monde')) {
    e.preventDefault();
    if (fenetreDuDessus()) fermerFenetreDuDessus();
    else actionMonde(document.activeElement);
  }
  else if (e.key === 'ArrowLeft') { cam.x += pas; appliquer(); }
  else if (e.key === 'ArrowRight') { cam.x -= pas; appliquer(); }
  else if (e.key === 'ArrowUp') { cam.y += pas; appliquer(); }
  else if (e.key === 'ArrowDown') { cam.y -= pas; appliquer(); }
  else if (e.key === '+' || e.key === '=') zoomer(1.25);
  else if (e.key === '-') zoomer(0.8);
  else if (e.key === '0') vueEnsemble();
  else return;
  if (e.key.startsWith('Arrow')) e.preventDefault();
});
function aide() {
  const actuel = r => '<p><b>' + esc(tl('accueil.aide.rythmeActuel', { nom: typeof nomRythme === 'function' ? nomRythme(r) : r.nom })) + '</b>' + (r.note ? ' · ' + esc(r.note) : '') + (!SC && r.exceptions && r.exceptions.length ? '<br>' + esc(tl('accueil.rythme.exceptions', { liste: r.exceptions.join(', ') })) : '') + '</p>';
  const fin = '<div class="actions"><button class="bouton" onclick="fermerBulle()">' + esc(tl('accueil.fermer')) + '</button></div>';
  if (SC) return ouvrirBulle('<h3>❔ ' + esc(tl('accueil.aide.titre')) + '</h3>' + tl('accueil.aide.scene') +
    (bureauEtat && bureauEtat.rythme ? actuel(bureauEtat.rythme) : '') +
    '<p class="mention">' + esc(tl('accueil.aide.sceneNote')) + '</p>' + fin);
  ouvrirBulle('<h3>❔ ' + esc(tl('accueil.aide.titre')) + '</h3>' + tl('accueil.aide.bureau') +
    (bureauEtat && bureauEtat.rythme ? actuel(bureauEtat.rythme) : '') +
    '<p class="mention">' + esc(tl('accueil.aide.bureauNote')) + '</p>' + fin);
}

// ---------- Classeur (panneau ouvert par le meuble du spécialiste des archives) ----------
function ouvrirClasseur(oui) {
  const c = $('classeur');
  oui = oui === undefined ? c.hidden : oui;
  c.hidden = !oui;
}
$('fermerClasseur').onclick = () => ouvrirClasseur(false);

// ---------- Mode application : chaque outil s'affiche DANS l'accueil (un iframe par outil, gardé vivant) ----------
// Tout passe par le relais /outil/<id>/ (même origine). Adresse : #outil/<id> ; retour du navigateur = retour au Workshop.
const ICONES = { fabrication: '🖨️', jeu: '🎮', catalogue: '🗂️', chantier: '🏗️', soulforge: '🔥', crazythreads: '🧵', perfectmotion: '🎬', voiceforge: '🎙️', jukebox: '🎵' };
const cadres = new Map(); // id -> { id, box, f, chargements }
let outilCourant = null;
function ouvrirOutil(id) { if (id === 'babillard') return ouvrirMur(); allerOutil(id, true); }
function allerOutil(id, depuisWorkshop) {
  if (id === 'babillard') return ouvrirMur();
  if (!NOMS[id]) return;
  const st = history.state || {};
  if (!outilCourant && depuisWorkshop) history.pushState({ outil: id, entre: true }, '', '#outil/' + id);
  else history.replaceState({ outil: id, entre: !!st.entre }, '', '#outil/' + id);
  afficher(id);
}
function afficher(id) {
  outilCourant = id;
  document.body.classList.add('en-outil');
  $('vueOutil').classList.remove('cache');
  let c = cadres.get(id);
  if (!c) c = creerCadre(id); else verifier(c);
  cadres.forEach(x => x.box.classList.toggle('actif', x === c));
  majPastilles();
  document.title = NOMS[id] + ' · ' + tl('accueil.page.titre');
}
function cacherVue() {
  outilCourant = null;
  document.body.classList.remove('en-outil');
  $('vueOutil').classList.add('cache');
  cadres.forEach(x => x.box.classList.remove('actif'));
  document.title = tl('accueil.page.titre');
  majVoyants();
}
function retourWorkshop() {
  if ((history.state || {}).entre) history.back(); // l'entrée vient d'un clic dans le Workshop : on recule
  else { history.replaceState(null, '', location.pathname + location.search); cacherVue(); } // arrivé par un lien direct
}
window.addEventListener('popstate', lireAdresse);
function lireAdresse() {
  const m = /^#outil\/([a-z]+)$/.exec(location.hash);
  if (m && NOMS[m[1]]) afficher(m[1]); else cacherVue();
}
// Bulle ❓ d'un bot : simple pointeur vers la page unique du Babillard, posée sur cette question (surlignée en tête de la section).
function ouvrirQuestion(id) { ouvrirMur(id); }
// Sceau ✔ : l'outil s'ouvre DANS le Workshop (même cadre, même démarrage) sur l'élément : #element/<cible>&validation=<id>
// (lien profond du Catalogue et du Jukebox, barre ✔ ✖ ✎ de noyau/public/validation-barre.js). Plusieurs demandes : on choisit dans une bulle.
const liensEnAttente = {};
function ouvrirValidation(d) {
  if (!d || !NOMS[d.outil]) return toast('⚠️ ' + tl('accueil.val.outilInconnu', { outil: d && d.outil }));
  if (d.existe === false) toast('⚠️ ' + tl('accueil.val.cibleDisparue', { cible: d.cible }));
  const h = '#element/' + encodeURIComponent(d.cible) + '&validation=' + encodeURIComponent(d.id), c = cadres.get(d.outil);
  if (c) c.lien = h; else liensEnAttente[d.outil] = h;
  fermerBulle(); ouvrirOutil(d.outil);
}
// Un outil (dans son cadre, même origine) envoie Steve dans l'atelier du métier, sur l'objet : ex. le Catalogue -> Perfect Motion
// sur une animation (#fichier=<chemin sous Grok_Engine>). Même mécanique que la validation : lien posé au cadre, puis l'outil s'ouvre.
window.WORKSHOP_OUVRIR = (outil, h) => {
  if (!NOMS[outil]) return toast('⚠️ ' + tl('accueil.outilInconnu', { outil }));
  const c = cadres.get(outil); if (c) c.lien = h || ''; else liensEnAttente[outil] = h || '';
  ouvrirOutil(outil);
};
function ouvrirValidations(cle) {
  const s = statutDe(cle), l = s.validations || [], b = BOTS.get(cle) || { nom: cle };
  if (l.length === 1) return ouvrirValidation(l[0]);
  if (!l.length) return;
  ouvrirBulle('<h3>✔ ' + esc(tl('accueil.val.attend', { nom: b.nom })) + ' (' + (s.nValidations || l.length) + ')</h3><ul class="liste-conflits">' +
    l.map((d, k) => '<li><button class="bouton" data-val="' + k + '">' + (ICONES[d.outil] || '') + ' ' + esc(d.souhait) + ' · ' + esc(d.texte) + '</button>' + (d.existe === false ? ' <span class="mention">' + esc(tl('accueil.val.cibleAbsente')) + '</span>' : '') + '</li>').join('') +
    '</ul><div class="actions"><button class="bouton bouton-doux" data-fermer>' + esc(tl('accueil.fermer')) + '</button></div>');
  $('bulle').querySelectorAll('[data-val]').forEach(x => x.onclick = () => ouvrirValidation(l[+x.dataset.val]));
  $('bulle').querySelectorAll('[data-fermer]').forEach(x => x.onclick = () => fermerBulle());
}
function poserLien(c) {
  if (!c.lien) return; const h = c.lien; c.lien = '';
  try { const w = c.f.contentWindow; if (!c.chargements || w.location.href === 'about:blank') throw new Error('pas chargé'); w.location.replace(w.location.href.split('#')[0] + h); }
  catch (e) { c.f.setAttribute('src', c.f.getAttribute('src').split('#')[0] + h); }
}
function creerCadre(id) {
  const box = document.createElement('div'); box.className = 'cadre'; box.dataset.outil = id; box.dataset.chargements = '0';
  box.innerHTML = '<div class="chargement"><div class="rebond">' + ICONES[id] + '</div><p>' + esc(tl('accueil.outil.ouverture', { nom: NOMS[id] })) + '</p></div>';
  const f = document.createElement('iframe');
  f.title = NOMS[id]; f.setAttribute('allow', 'autoplay; fullscreen; microphone'); f.setAttribute('allowfullscreen', '');
  box.appendChild(f); $('cadres').appendChild(box);
  const c = { id, box, f, chargements: 0, lien: liensEnAttente[id] || '' }; delete liensEnAttente[id];
  f.addEventListener('load', () => { if (!f.getAttribute('src')) return; c.chargements++; box.dataset.chargements = c.chargements; box.classList.add('pret'); });
  cadres.set(id, c);
  demarrer(c);
  return c;
}
async function demarrer(c) {
  c.attente = true; annoncerMaj(c);
  try { const r = await api('/api/ouvrir/' + c.id, {}); c.attente = false; c.f.setAttribute('src', r.relais + (c.lien || '')); c.lien = ''; majVoyants(); if (r.avertissement) toast('⚠️ ' + r.avertissement, 6000); }
  catch (e) { c.attente = false; c.box.classList.add('erreur'); c.box.querySelector('.chargement p').textContent = NOMS[c.id] + ' : ' + e.message; }
}
// Passe OUTIL-A-JOUR : si le serveur va redémarrer l'outil (code plus récent que son processus), on le dit pendant l'attente.
// En parallèle de /api/ouvrir (même relevé côté serveur) : n'ajoute aucun délai.
function annoncerMaj(c) {
  return api('/api/fraicheur/' + c.id).then(r => {
    if (!r.perime || c.majVue || !c.attente) return false; // réponse arrivée après l'ouverture : on ne touche plus au cadre
    c.majVue = true; c.box.classList.remove('pret');
    c.box.querySelector('.chargement p').textContent = tl('accueil.outil.maj');
    return true;
  }, () => false);
}
// Au retour sur un outil : s'il s'est arrêté entre-temps (ex. tablette en veille), on le relance et on recharge son cadre ;
// s'il a été redémarré pour mise à jour (OUTIL-A-JOUR), on recharge aussi le cadre (lien profond en attente compris).
async function verifier(c) {
  if (!c.f.getAttribute('src')) { if (c.box.classList.contains('erreur')) { c.box.classList.remove('erreur'); demarrer(c); } return; }
  c.majVue = false; c.attente = true; const annonce = annoncerMaj(c);
  try {
    const r = await api('/api/ouvrir/' + c.id, {}); c.attente = false;
    if (r.demarre || r.misAJour) { c.box.classList.remove('pret'); c.f.setAttribute('src', r.relais + (c.lien || '')); c.lien = ''; }
    else if (await annonce) c.box.classList.add('pret'); // annoncé, mais pas redémarré : on réaffiche le cadre tel quel
    if (r.avertissement) toast('⚠️ ' + r.avertissement, 6000);
  } catch (e) { c.attente = false; if (await annonce) c.box.classList.add('pret'); }
  c.majVue = false; c.box.querySelector('.chargement p').textContent = tl('accueil.outil.ouverture', { nom: NOMS[c.id] });
  poserLien(c); // lien profond en attente (bulle de question) sur un cadre déjà chargé
}
function fermerOutil(id) {
  const c = cadres.get(id); if (!c) return;
  c.box.remove(); cadres.delete(id);
  if (outilCourant === id) { const reste = [...cadres.keys()]; if (reste.length) allerOutil(reste[reste.length - 1]); else retourWorkshop(); }
  else majPastilles();
}
function majPastilles() {
  $('pastillesOutils').innerHTML = [...cadres.keys()].map(id => '<span class="pastille' + (id === outilCourant ? ' actif' : '') + '" data-id="' + id + '">' +
    '<button class="aller" title="' + esc(NOMS[id]) + '">' + ICONES[id] + '<span class="nom">' + esc(NOMS[id]) + '</span></button>' +
    '<button class="fermer" title="' + esc(tl('accueil.outil.fermer', { nom: NOMS[id] })) + '" aria-label="' + esc(tl('accueil.outil.fermer', { nom: NOMS[id] })) + '">×</button></span>').join('');
  $('pastillesOutils').querySelectorAll('.pastille').forEach(p => {
    p.querySelector('.aller').onclick = () => allerOutil(p.dataset.id);
    p.querySelector('.fermer').onclick = () => fermerOutil(p.dataset.id);
  });
}
$('retourWorkshop').onclick = retourWorkshop;
async function majVoyants() {
  try {
    const r = await api('/api/outils');
    for (const o of r.outils) { if (o.id === 'jeu' && o.nom) NOMS.jeu = o.nom; const v = document.querySelector('[data-voyant="' + o.id + '"]'); if (v) { v.classList.toggle('en-ligne', o.en_ligne); v.innerHTML = '<title>' + esc(tl(o.en_ligne ? 'accueil.outil.enMarche' : 'accueil.outil.ferme', { nom: o.nom })) + '</title>'; } }
  } catch (e) { /* hors ligne */ }
}

// ---------- Classeur ----------
let tiroirCourant = null;
document.querySelectorAll('.tiroir').forEach(b => b.addEventListener('click', () => {
  $('meuble').classList.remove('secoue'); void $('meuble').offsetWidth; $('meuble').classList.add('secoue');
  document.querySelectorAll('.tiroir').forEach(t => t.classList.toggle('ouvert', t === b));
  if (b.dataset.tiroir === 'regles') ouvrirRegles(); else if (b.dataset.tiroir === 'personnages') ouvrirPersonnages(); else ouvrirTiroir(b.dataset.tiroir, '');
}));
$('fermerTiroir').onclick = () => { $('contenuTiroir').hidden = true; document.querySelectorAll('.tiroir').forEach(t => t.classList.remove('ouvert')); };
const taille = n => n < 1024 ? tl('accueil.taille.o', { n }) : n < 1048576 ? tl('accueil.taille.ko', { n: Math.round(n / 1024) }) : tl('accueil.taille.mo', { n: (n / 1048576).toFixed(1) });
const date = s => new Date(s).toLocaleDateString(LOC(), { day: 'numeric', month: 'short', year: 'numeric' });
const OUVERTURE = () => '<li>' + esc(tl('accueil.ouverture')) + '</li>';
async function ouvrirTiroir(id, sous) {
  tiroirCourant = id;
  const f = $('contenuTiroir'); f.hidden = false; $('listeTiroir').innerHTML = OUVERTURE(); $('listeTiroir').className = ''; mentionTiroir(MENTION_FICHIERS());
  try {
    const r = await api('/api/classeur/' + id + '?sous=' + encodeURIComponent(sous));
    r.titre = lib('accueil.page.tiroir.' + id, r.titre);
    $('titreTiroir').textContent = r.titre + (r.total !== undefined ? ' (' + r.total + ')' : '');
    const parts = sous ? sous.split('/').filter(Boolean) : [];
    $('filAriane').innerHTML = '<button data-s="">' + esc(r.titre) + '</button>' + parts.map((p, k) => ' › <button data-s="' + esc(parts.slice(0, k + 1).join('/')) + '">' + esc(p) + '</button>').join('');
    $('filAriane').querySelectorAll('button').forEach(b => b.onclick = () => ouvrirTiroir(id, b.dataset.s));
    if (!r.ok) { $('listeTiroir').innerHTML = '<li>' + esc(r.erreur) + '</li>'; return; }
    $('listeTiroir').innerHTML = r.entrees.length ? r.entrees.map(e => '<li class="' + (e.dossier ? 'dossier' : '') + '" data-nom="' + esc(e.nom) + '">' +
      '<span>' + (e.dossier ? '📁' : icone(e.nom)) + '</span><span class="nom" title="' + esc(e.nom) + '">' + esc(e.nom) + '</span>' +
      '<span class="meta">' + (e.dossier ? tl('accueil.tiroir.elements', { n: e.n }) : taille(e.taille)) + ' · ' + date(e.modifie) + '</span></li>').join('') : '<li>' + esc(tl('accueil.tiroir.vide')) + '</li>';
    $('listeTiroir').querySelectorAll('li.dossier').forEach(li => li.onclick = () => ouvrirTiroir(id, (sous ? sous + '/' : '') + li.dataset.nom));
  } catch (e) { $('listeTiroir').innerHTML = '<li>' + esc(e.message) + '</li>'; }
}
// Tiroir « Règles et décisions » : classeur.db en lecture seule (aucun bouton d'écriture ; les bots écrivent avec noyau/classeur.js).
const MENTION_FICHIERS = () => tl('accueil.page.mentionTiroir');
const MENTION_REGLES = () => tl('accueil.regles.mention');
function mentionTiroir(t) { const m = document.querySelector('#contenuTiroir .mention'); if (m) m.textContent = t; }
const filtresRegles = { bot: '', projet: '', enQuestion: false };
// Libellés des états (GET /api/etats = noyau/etats.js) : colonnes du tableau, règle « en question ». Ancien serveur (404) : ceux de la page.
let ETATS_WORKSHOP = null;
const nomEtat = (ent, code, defaut) => { const X = ETATS_WORKSHOP && ETATS_WORKSHOP.entites && ETATS_WORKSHOP.entites[ent], e = X && X.etats.find(x => x.code === code); return e ? e.nom : defaut; };
// Libellés des colonnes : en français, ceux du serveur (noyau/etats.js) ; sinon la clé accueil.col.<code> de la langue choisie.
function nommerColonnes() {
  const vals = ETATS_WORKSHOP ? (((ETATS_WORKSHOP.dimensions || {}).COLONNE_ACCUEIL || {}).valeurs || []) : ['afaire', 'encours', 'bloquees', 'avalider'].map(code => ({ code, nom: lib('accueil.col.' + code, code === 'bloquees' ? 'Blocked' : tl('accueil.col.' + code)) }));
  for (const v of vals) { const nom = Langue.code === 'fr' && v.nom ? v.nom : lib('accueil.col.' + v.code, v.code === 'bloquees' ? 'Blocked' : v.nom); document.querySelectorAll('button[data-col="' + v.code + '"], section.colonne[data-col="' + v.code + '"] > h3').forEach(n => { const txt = nom + (n.tagName === 'H3' ? ' ' : ''); if (n.firstChild && n.firstChild.nodeType === 3) n.firstChild.nodeValue = txt; else n.insertBefore(document.createTextNode(txt), n.firstChild); }); }
}
nommerColonnes();
setTimeout(() => { if (typeof api !== 'function') return; api('/api/etats').then(r => { ETATS_WORKSHOP = r; nommerColonnes(); }).catch(() => {}); }, 0);
const porteeRegle = r => r.portee === 'bot' ? '🤖 ' + r.bot + (r.projet ? ' · ' + r.projet : '') : r.portee === 'projet' ? '📁 ' + r.projet : '👥 ' + tl('accueil.regles.tous');
const sourceRegle = s => (s.fichier ? s.fichier + (s.ligne ? ':' + s.ligne + (s.fin ? '-' + s.fin : '') : '') : tl('accueil.regles.sansFichier')) + (s.extrait ? ' — « ' + s.extrait + ' »' : '') + (s.indication ? ' [' + s.indication + ']' : '');
async function ouvrirRegles() {
  tiroirCourant = 'regles';
  const f = $('contenuTiroir'), F = filtresRegles; f.hidden = false; $('listeTiroir').innerHTML = OUVERTURE(); $('listeTiroir').className = 'regles'; mentionTiroir(MENTION_REGLES());
  const q = new URLSearchParams(); if (F.bot) q.set('bot', F.bot); if (F.projet) q.set('projet', F.projet); if (F.enQuestion) q.set('etat', 'en-question');
  try {
    const r = await api('/api/classeur/regles?' + q);
    if (tiroirCourant !== 'regles') return;
    $('titreTiroir').textContent = tl('accueil.page.tiroir.regles') + ' (' + r.regles.length + (r.documents && r.documents.length ? ' · ' + tl('accueil.regles.docs', { n: r.documents.length }) : '') + ')';
    // valeur : échappement brut (esc() peut renommer à l'écran, scene.js) ; libellé : esc()
    const escV = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const choix = (l, v, tous) => '<option value="">' + tous + '</option>' + l.map(x => '<option value="' + escV(x) + '"' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
    $('filAriane').innerHTML = '<label>' + esc(tl('accueil.regles.bot')) + ' <select id="rgBot">' + choix(r.bots || [], F.bot, esc(tl('accueil.regles.tous'))) + '</select></label>' +
      '<label>' + esc(tl('accueil.regles.projet')) + ' <select id="rgProjet">' + choix(r.projets || [], F.projet, esc(tl('accueil.regles.tous'))) + '</select></label>' +
      '<label><input type="checkbox" id="rgQuestion"' + (F.enQuestion ? ' checked' : '') + '> ' + esc(tl('accueil.regles.enQuestionAussi')) + '</label>';
    $('rgBot').onchange = e => { F.bot = e.target.value; ouvrirRegles(); };
    $('rgProjet').onchange = e => { F.projet = e.target.value; ouvrirRegles(); };
    $('rgQuestion').onchange = e => { F.enQuestion = e.target.checked; ouvrirRegles(); };
    if (!r.ok) { $('listeTiroir').innerHTML = '<li>' + esc(r.erreur || tl('accueil.illisible')) + '</li>'; return; }
    $('listeTiroir').innerHTML = r.regles.length ? r.regles.map(x => '<li class="regle' + (x.etat === 'en-question' ? ' en-question' : '') + '">' +
      '<div class="regle-tete"><b>' + esc(x.id) + '</b><span class="portee">' + esc(porteeRegle(x)) + '</span>' + (x.etat === 'en-question' ? '<span class="portee question">' + esc(Langue.code === 'fr' ? nomEtat('REGLE', x.etat, 'en question') : tl('accueil.regles.enQuestion')) + (x.question ? ' · ' + esc(x.question) : '') + '</span>' : '') + '</div>' +
      '<p>' + esc(x.texte) + '</p>' +
      '<details><summary>' + esc(tl('accueil.regles.source')) + '</summary>' + (x.details ? '<div class="regle-details">' + esc(x.details) + '</div>' : '') +
      '<ul>' + (x.sources || []).map(s => '<li>' + esc(sourceRegle(s)) + '</li>').join('') + '</ul>' +
      '<div class="meta">' + tl('accueil.regles.auteur', { auteur: esc(x.auteur), par: esc(x.par) }) + ' · ' + esc(x.date) + '</div></details></li>').join('')
      : '<li>' + esc(tl(r.absente ? 'accueil.regles.absent' : 'accueil.regles.aucune')) + '</li>';
    if (r.documents && r.documents.length) {
      $('listeTiroir').innerHTML += r.documents.map(d => '<li class="document-historique">' +
        '<div class="regle-tete"><b>' + esc(d.id) + '</b><span class="portee ' + (d.sorte === 'note' ? 'note' : 'historique') + '">' + esc(tl(d.sorte === 'note' ? 'accueil.regles.note' : 'accueil.regles.historique')) + '</span>' + (d.date ? '<span class="meta">' + esc(d.date) + '</span>' : '') + '</div>' +
        '<p>' + esc(d.titre) + '</p>' +
        '<details><summary>' + esc(tl('accueil.regles.texteConserve')) + '</summary><div class="regle-details">' + esc(d.texte || '') + '</div>' +
        (d.provenance ? '<div class="meta">' + esc(d.provenance) + '</div>' : '') + '</details></li>').join('');
    }
  } catch (e) { $('listeTiroir').innerHTML = '<li>' + esc(e.message) + '</li>'; }
}

const MENTION_PERSONNAGES = () => tl('accueil.perso.mention');
async function ouvrirPersonnages() {
  tiroirCourant = 'personnages';
  const f = $('contenuTiroir'); f.hidden = false; $('listeTiroir').innerHTML = OUVERTURE(); $('listeTiroir').className = 'personnages'; mentionTiroir(MENTION_PERSONNAGES());
  $('filAriane').innerHTML = '';
  try {
    const r = await api('/api/classeur/personnages');
    if (tiroirCourant !== 'personnages') return;
    $('titreTiroir').textContent = tl('accueil.page.tiroir.personnages') + (r.personnages ? ' (' + r.personnages.length + ')' : '');
    if (!r.ok) { $('listeTiroir').innerHTML = '<li>' + esc(r.erreur || tl('accueil.illisible')) + '</li>'; return; }
    if (!r.personnages || !r.personnages.length) { $('listeTiroir').innerHTML = '<li>' + esc(tl(r.absente ? 'accueil.perso.aucun' : 'accueil.tiroir.vide')) + '</li>'; return; }
    rendreListePersonnages(r.personnages);
  } catch (e) { $('listeTiroir').innerHTML = '<li>' + esc(e.message) + '</li>'; }
}
function rendreListePersonnages(liste) {
  $('filAriane').innerHTML = '';
  $('listeTiroir').className = 'personnages';
  $('listeTiroir').innerHTML = liste.map(p =>
    '<li class="carte-perso" data-id="' + esc(p.id) + '">' +
      (p.portrait ? '<img class="portrait-perso" alt="" src="' + esc(p.portrait.url) + '">' : '<span class="initiales-perso">' + esc(p.initiales) + '</span>') +
      '<span class="nom">' + esc(p.nom) + '</span></li>').join('');
  $('listeTiroir').querySelectorAll('li.carte-perso').forEach(li => li.onclick = () => ouvrirFichePersonnage(li.dataset.id));
}
async function ouvrirFichePersonnage(id) {
  $('listeTiroir').innerHTML = OUVERTURE();
  try {
    const r = await api('/api/classeur/personnages/' + encodeURIComponent(id));
    if (tiroirCourant !== 'personnages') return;
    $('titreTiroir').textContent = r.nom || tl('accueil.perso.un');
    $('filAriane').innerHTML = '<button type="button">' + esc(tl('accueil.page.tiroir.personnages')) + '</button> › <span>' + esc(r.nom) + '</span>';
    $('filAriane').querySelector('button').onclick = () => ouvrirPersonnages();
    const intro = r.presentation ? '<div class="presentation-perso">' + esc(r.presentation) + '</div>' : '';
    const secs = (r.sections || []).map(s => s.cadenas
      ? '<li class="section-perso cadenasse" data-sid="' + esc(String(s.id)) + '"><button type="button" class="cadenas-perso" aria-expanded="false"><span aria-hidden="true">🔒</span> ' + esc(s.titre) + '</button><div class="corps-section" hidden></div></li>'
      : '<li class="section-perso"><details><summary>' + esc(s.titre) + '</summary><div class="corps-section">' + esc(s.texte || '') + '</div></details></li>').join('');
    $('listeTiroir').className = 'fiche-perso';
    $('listeTiroir').innerHTML = '<li class="fiche-corps">' + intro + '<ul class="sections-perso">' + (secs || '<li>' + esc(tl('accueil.perso.sansSections')) + '</li>') + '</ul></li>';
    $('listeTiroir').querySelectorAll('.cadenas-perso').forEach(b => b.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); revelerSection(id, b); });
  } catch (e) { $('listeTiroir').innerHTML = '<li>' + esc(e.message) + '</li>'; }
}
async function revelerSection(persoId, bouton) {
  const li = bouton.closest('.section-perso');
  const corps = li.querySelector('.corps-section');
  if (bouton.getAttribute('aria-expanded') === 'true') { bouton.setAttribute('aria-expanded', 'false'); corps.hidden = true; return; }
  if (corps.dataset.charge !== '1') {
    const r = await api('/api/classeur/personnages/' + encodeURIComponent(persoId) + '/sections/' + encodeURIComponent(li.dataset.sid));
    corps.textContent = r.texte || '';
    corps.dataset.charge = '1';
  }
  bouton.setAttribute('aria-expanded', 'true');
  corps.hidden = false;
}
function icone(n) { const x = n.split('.').pop().toLowerCase(); return { md: '📝', txt: '📄', json: '🧾', html: '🌐', png: '🖼️', jpg: '🖼️', glb: '🧊', fbx: '🧊', mp3: '🎵', ogg: '🎵', wav: '🎵', pdf: '📕' }[x] || '📄'; }

// ---------- Statuts live des bots : /api/bureau et /api/flux (état = taches.db seulement, noyau/statut-bots.js) + rythme (taches.db) ----------
const BOTS = new Map();
if (SC) SC.elements.forEach(e => { if (e.bot) BOTS.set(e.id, Object.assign({ poste: null, scene: e }, e.bot, { cle: e.id })); }); // scène : un bot par ligne de postes.js « scene »
else { P.postes.forEach(p => { if (p.bot) BOTS.set(p.bot.cle, Object.assign({ poste: p }, p.bot)); });
  (P.itinerants || []).forEach(it => BOTS.set(it.cle, Object.assign({ poste: null, itinerant: true }, it))); }
// Modes de test (documentés dans LISEZMOI) : ?itinerant=actif|balai (montre les bots itinérants sans signal réel),
// ?etat=<bot>:<travail|sommeil|attente>[,<bot>:<…>] (force l'état affiché d'un bot ; « tous » = chaque bot).
const TEST = (() => {
  const q = new URLSearchParams(location.search), etats = {};
  for (const x of (q.get('etat') || '').split(',')) { const [b, e] = x.split(':'); const m = { travail: 'travaille', sommeil: 'repos', attente: 'attente' }[(e || '').trim()]; if (b && m) etats[b.trim().toLowerCase()] = m; }
  const c = (q.get('itinerant') || '').toLowerCase();
  return { etats, itinerant: c === 'actif' ? 'coffre' : c === 'balai' ? 'balai' : c === 'coffre' ? 'coffre' : '' };
})();
function statutDe(cle) {
  const vide = { etat: 'repos', enCours: [], bloquees: [], questions: [], finies: [], nEnCours: 0, nBloquees: 0, nQuestions: 0, actif: false, sources: [] };
  const s = Object.assign({}, vide, ((bureauEtat || {}).bots || {})[cle] || {});
  const f = TEST.etats[cle] || TEST.etats.tous;
  if (f) {
    s.etat = f; s.test = true;
    if (f === 'travaille' && !s.enCours.length) { s.enCours = [{ id: '', texte: '(test) Tâche en cours pour voir l\'animation' }]; s.nEnCours = 1; }
    if (f === 'attente' && !s.questions.length && !s.finies.length) { s.questions = [{ id: '', texte: '(test) Une question attend la réponse de Steve' }]; s.nQuestions = 1; }
  }
  if (TEST.itinerant && (BOTS.get(cle) || {}).itinerant) { s.actif = true; s.test = true; s.etat = 'travaille'; s.variante = TEST.itinerant;
    if (!s.sources.length) s.sources = [{ source: 'test', texte: TEST.itinerant === 'balai' ? '(test) Ménage et rangement des docs' : '(test) Maintenance de l\'accueil' }]; }
  return s;
}
const PARAM_BOTS = [...BOTS.values()].map(b => b.cle + ':' + (b.alias || [b.nom]).join('|')).join(',');
let bureauEtat = null;
async function majBureau() { // secours (HTTP) quand le flux SSE est coupé
  try { bureauEtat = await api('/api/bureau?bots=' + encodeURIComponent(PARAM_BOTS)); } catch (e) { bureauEtat = { ok: false, erreur: e.message, bots: {}, rythme: null }; }
  rendreBureau();
}
function rendreBureau() {
  if (!bureauEtat) return;
  for (const [cle, b] of BOTS) {
    const s = statutDe(cle);
    if (b.itinerant) { const titre = (s.sources[0] || {}).texte || ''; majItinerant(cle, s.actif, titre, s.variante); }
    if (b.itinerant && s.actif && !s.enCours.length && s.sources.length) { s.enCours = s.sources.map(x => ({ id: x.id || '', texte: x.texte })); s.nEnCours = s.enCours.length; }
    if (b.poste) { const pg = document.querySelector('.poste[data-poste="' + b.poste.id + '"]'); if (pg) pg.dataset.etat = s.etat; }
    document.querySelectorAll('.bot[data-bot="' + cle + '"]').forEach(g => {
      g.classList.remove('travaille', 'attente', 'repos', 'absent'); g.classList.add(s.etat);
      const t0 = s.enCours[0];
      const t = s.etat === 'travaille' ? '⚙️ ' + (t0 ? (t0.id ? t0.id + ' ' : '') + t0.texte.replace(t0.id || '¤', '').trim() : tl('accueil.bot.horsTache'))
        : s.etat === 'attente' ? '⏳ ' + (s.questions.length ? tl('accueil.bot.attendReponse', { texte: s.questions[0].texte }) : s.bloquees.length ? tl('accueil.bot.bloquee', { texte: s.bloquees[0].texte }) : tl('accueil.bot.enAttente'))
        : s.etat === 'absent' ? tl('accueil.etat.absent') : '💤 ' + tl('accueil.bot.auRepos');
      g.querySelector('title').textContent = b.nom + ' · ' + t;
      let bu = g.querySelector('.bulle-tache');
      if (s.etat === 'travaille') {
        const txt = t.slice(3, 40) + (t.length > 40 ? '…' : '');
        if (!bu) { bu = document.createElementNS('http://www.w3.org/2000/svg', 'g'); bu.setAttribute('class', 'bulle-tache'); g.appendChild(bu); }
        const l = Math.min(420, txt.length * 9 + 30);
        bu.innerHTML = '<rect x="' + (-l / 2) + '" y="-318" width="' + l + '" height="40" rx="14"/><path d="M-8 -279 l8 14 l8 -14z"/><text x="0" y="-292">' + esc(txt) + '</text>' + (s.nEnCours > 1 ? '<text class="plus-n" x="' + (l / 2 + 8) + '" y="-292">+' + (s.nEnCours - 1) + '</text>' : '');
      } else if (bu) bu.remove();
      let un = g.querySelector('.urgent-n'); // compte « ⚡ n » des tâches urgentes (priorité 1), au-dessus de la bulle
      if (s.nUrgentes) {
        if (!un) { un = document.createElementNS('http://www.w3.org/2000/svg', 'text'); un.setAttribute('class', 'urgent-n'); un.setAttribute('x', '0'); un.setAttribute('y', '-326'); g.appendChild(un); }
        un.textContent = '⚡ ' + s.nUrgentes;
      } else if (un) un.remove();
    });
  }
  const r = bureauEtat.rythme;
  document.querySelectorAll('.rythme').forEach(g => {
    g.querySelector('circle').setAttribute('fill', r ? r.couleur : '#bbb');
    g.querySelector('text').textContent = tl('accueil.rythme.libelle', { nom: r ? (typeof nomRythme === 'function' ? nomRythme(r) : r.nom) : '?' }) + (r && r.exceptions && r.exceptions.length ? ' (' + tl(r.exceptions.length > 1 ? 'accueil.rythme.nExceptions' : 'accueil.rythme.uneException', { n: r.exceptions.length }) + ')' : '');
    g.dataset.titre = r ? (r.note || '') + (r.exceptions.length ? ' · ' + r.exceptions.join(', ') : '') : '';
  });
  if (!$('bulle').hidden && $('bulle').dataset.bot) bulleBot($('bulle').dataset.bot, true);
  if (SC) majScene(); // scene.js : travail / sommeil, voyants du cadran
}
function bulleBot(cle, rafraichir) {
  const b = BOTS.get(cle); if (!b) return;
  // Relevé automatique (20 s, flux) pendant que Steve écrit une demande : on ne refait pas la bulle (rien de tapé ne se perd).
  const fd = document.getElementById('formDemande');
  if (rafraichir === true && fd && fd.contains(document.activeElement)) return;
  const s = statutDe(cle);

  const urg = new Set((s.urgentes || []).map(x => x.id)); // tâches de priorité 1 : marqueur ⚡
  const li = x => '<li>' + (x.id && urg.has(x.id) ? '<span class="urgent">⚡</span> ' : '') + (x.id ? '<b>' + esc(x.id) + '</b> ' : '') + esc(x.texte.replace(x.id || '¤', '').trim()) + '</li>';
  // Aucun bouton de réveil : l'horloge de Genie (serveur) envoie seule les tâches aux bots.
  const etat = { travaille: '<span class="etat-bot travaille">● ' + esc(tl(s.enCours.length ? 'accueil.etat.travail' : 'accueil.etat.travailHorsTache')) + '</span>', attente: '<span class="etat-bot attente">⏳ ' + esc(tl('accueil.bot.enAttente')) + '</span>',
    repos: '<span class="etat-bot repos">💤 ' + esc(tl('accueil.bot.auRepos')) + '</span>',
    absent: '<span class="etat-bot repos">' + esc(tl('accueil.etat.absent')) + '</span>' }[s.etat];
  const outils = ((b.poste && b.poste.objets) || []).filter(o => o.outil).map(o => '<button class="bouton" data-ouvre="' + o.outil + '">' + (ICONES[o.outil] || '') + ' ' + esc(NOMS[o.outil]) + '</button>').join('');
  ouvrirBulle('<h3>' + esc(b.nom) + ' ' + etat + '</h3><div>' + esc(b.role ? lib('accueil.role.' + String(cle).replace(/_/g, '-'), b.role) : '') + '</div>' +
    (s.nUrgentes ? '<p class="urgent"><b>⚡ ' + esc(tl('accueil.bot.urgent', { n: s.nUrgentes })) + '</b></p><ul>' + s.urgentes.map(li).join('') + '</ul>' : '') +
    (s.enCours.length ? '<p><b>' + esc(tl('accueil.bot.enCours', { n: s.nEnCours })) + '</b></p><ul>' + s.enCours.slice(0, 6).map(li).join('') + '</ul>' : '') +
    (s.bloquees.length ? '<p><b>⚠️ ' + esc(tl('accueil.bot.bloquees', { n: s.nBloquees })) + '</b></p><ul>' + s.bloquees.slice(0, 4).map(li).join('') + '</ul>' : '') +
    (s.questions.length ? '<p><b>' + esc(tl('accueil.bot.questions', { n: s.nQuestions })) + '</b></p><ul>' + s.questions.slice(0, 4).map(li).join('') + '</ul>' : '') +
    (s.finies.length ? '<p><b>' + esc(tl('accueil.bot.finies')) + '</b></p><ul class="finies">' + s.finies.slice(0, 4).map(x => '<li>' + (x.id ? '<b>' + esc(x.id) + '</b> ' : '') + esc(x.texte.replace(x.id || '¤', '').trim()) +
      (x.id ? ' <button class="bouton valider-tache" type="button" data-valider="' + esc(x.id) + '" title="' + esc(tl('accueil.bot.vuValide')) + '" aria-label="' + esc(tl('accueil.bot.valider', { id: x.id })) + '">✓</button>' : '') + '</li>').join('') + '</ul>' : '') +
    (s.etat === 'repos' ? '<p>' + esc(tl('accueil.bot.rien')) + '</p>' : '') +
    (b.itinerant ? '<p class="mention">' + esc(tl('accueil.bot.itinerant', { sources: s.sources.map(x => (['passe', 'prise', 'tache', 'wishlist', 'test'].includes(x.source) ? tl('accueil.bot.source.' + x.source) : x.source)).filter((v, i, a) => a.indexOf(v) === i).join(', ') || tl('accueil.bot.aucunSignal') })) + '</p>' : '') +
    (s.test ? '<p class="mention">🧪 ' + esc(tl('accueil.bot.modeTest')) + '</p>' : '') + (SC ? noteScene(cle) : '') +
    (bureauEtat && !bureauEtat.ok ? '<p class="mention">⚠️ ' + esc(bureauEtat.erreur || tl('accueil.bot.injoignable')) + '</p>' : '') +
    '<div class="actions">' + outils + '<button class="bouton" type="button" data-demande="' + esc(cle) + '"' + (DEMANDE.ouvert === cle ? ' aria-expanded="true"' : '') + '>📝 ' + esc(tl('accueil.demande.bouton')) + '</button></div>' +
    (DEMANDE.ouvert === cle ? formDemande(cle) : '') +
    '<div class="actions"><button class="bouton" onclick="fermerBulle()">' + esc(tl('accueil.fermer')) + '</button></div>', cle);
  $('bulle').querySelectorAll('[data-ouvre]').forEach(x => x.onclick = () => { fermerBulle(); ouvrirOutil(x.dataset.ouvre); });
  $('bulle').querySelectorAll('[data-valider]').forEach(x => x.onclick = () => validerTache(cle, x.dataset.valider, x));
  $('bulle').querySelectorAll('[data-demande]').forEach(x => x.onclick = () => { DEMANDE.ouvert = DEMANDE.ouvert === cle ? '' : cle; DEMANDE.msg = ''; DEMANDE.pour = ''; bulleBot(cle, 'force'); if (DEMANDE.ouvert) { chargerProjets(cle); const t = $('demandeTitre'); if (t) t.focus(); } });
  const f = $('formDemande');
  if (f) { f.onsubmit = e => { e.preventDefault(); envoyerDemande(cle); };
    f.oninput = () => { DEMANDE.titre = $('demandeTitre').value; DEMANDE.projet = $('demandeProjet').value; DEMANDE.pour = $('demandePour').value; DEMANDE.urgent = $('demandeUrgent').checked; }; }
}
// ---------- Panneau d'un bot : ✓ sur une tâche finie, « Envoyer une demande » (taches.db, routes /api/taches de l'Accueil) ----------
// ✓ : la tâche passe à « validee » (au nom de Steve), sort de la liste ; sans rien d'autre, le bot retourne au repos.
async function validerTache(cle, id, bouton) {
  bouton.disabled = true;
  try {
    await api('/api/taches/' + encodeURIComponent(id) + '/valider', { appareil: appareil() });
    const s = ((bureauEtat || {}).bots || {})[cle];
    if (s) { s.finies = (s.finies || []).filter(x => x.id !== id); if (s.etat === 'attente' && !s.finies.length && !(s.questions || []).length) s.etat = (s.enCours || []).length ? 'travaille' : 'repos'; }
    toast('✅ ' + tl('accueil.bot.valide', { id }));
    rendreBureau(); bulleBot(cle, 'force');
    majBureau(); if (typeof chargerWishlist === 'function') chargerWishlist(true).catch(() => {});
  } catch (e) { bouton.disabled = false; toast('⚠️ ' + e.message, 5000); }
}
var DEMANDE = DEMANDE || { ouvert: '', projets: null, msg: '', erreur: false, envoi: false, titre: '', projet: '', pour: '', urgent: false };
async function chargerProjets(cle) {
  if (DEMANDE.projets) return;
  try { DEMANDE.projets = ((await api('/api/taches/projets')).projets || []).map(p => p.projet); } catch (e) { DEMANDE.projets = null; } // projets : la table projects (serveur) ; aucune liste en dur
  if (DEMANDE.ouvert === cle) bulleBot(cle, 'force');
}
function formDemande(cle) {
  const projets = DEMANDE.projets || [];
  const choix = DEMANDE.projet && projets.includes(DEMANDE.projet) ? DEMANDE.projet : '';
  const bots = [...BOTS.values()].map(b => '<option value="' + esc(b.cle) + '"' + (b.cle === (DEMANDE.pour || cle) ? ' selected' : '') + '>' + esc(b.nom) + '</option>').join('');
  return '<form id="formDemande" class="demande" autocomplete="off">' +
    '<label>' + esc(tl('accueil.demande.demande')) + '<input id="demandeTitre" maxlength="20000" required placeholder="' + esc(tl('accueil.demande.placeholder')) + '" value="' + esc(DEMANDE.titre) + '"></label>' +
    '<div class="ligne"><label>' + esc(tl('accueil.regles.projet')) + '<select id="demandeProjet"><option value="">—</option>' + projets.map(p => '<option' + (p === choix ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</select></label>' +
    '<label>' + esc(tl('accueil.demande.pour')) + '<select id="demandePour">' + bots + '</select></label>' +
    '<label class="case-urgent" title="' + esc(tl('accueil.demande.urgentTitre')) + '"><input type="checkbox" id="demandeUrgent"' + (DEMANDE.urgent ? ' checked' : '') + '> ⚡ ' + esc(tl('accueil.demande.urgent')) + '</label></div>' +
    '<div class="actions"><button class="bouton" type="submit"' + (DEMANDE.envoi ? ' disabled' : '') + '>📨 ' + esc(tl('accueil.demande.envoyer')) + '</button>' +
    (DEMANDE.msg ? '<span class="msg-etat' + (DEMANDE.erreur ? ' erreur' : '') + '" role="status">' + esc(DEMANDE.msg) + '</span>' : '') + '</div></form>';
}
async function envoyerDemande(cle) {
  const titre = $('demandeTitre').value.trim(), projet = $('demandeProjet').value, pour = $('demandePour').value, urgent = !!$('demandeUrgent').checked;
  Object.assign(DEMANDE, { titre, projet, pour, urgent });
  if (!titre) { DEMANDE.msg = tl('accueil.demande.vide'); DEMANDE.erreur = true; return bulleBot(cle, 'force'); }
  DEMANDE.envoi = true; DEMANDE.msg = tl('accueil.envoi'); DEMANDE.erreur = false; bulleBot(cle, 'force');
  try {
    const r = await api('/api/taches', { titre, projet, pour, urgent });
    Object.assign(DEMANDE, { envoi: false, titre: '', urgent: false, msg: r.question ? r.phrase : '✅ ' + tl(urgent ? 'accueil.demande.recueUrgente' : 'accueil.demande.recue', { id: (urgent ? '⚡ ' : '') + r.tache.id, projet, pour: (BOTS.get(pour) || {}).nom || pour }), erreur: false });
    toast('📨 ' + tl(urgent ? 'accueil.demande.envoyeeUrgente' : 'accueil.demande.envoyee', { id: r.tache.id }));
  } catch (e) { Object.assign(DEMANDE, { envoi: false, msg: '⚠️ ' + e.message, erreur: true }); }
  if ($('bulle').dataset.bot === cle) bulleBot(cle, 'force');
}
function poserX(el, fermer) {
  if (!el) return;
  let x = el.querySelector(':scope > .fermer-fenetre');
  if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'rond fermer-fenetre'; x.setAttribute('aria-label', tl('accueil.fermer')); x.textContent = '\u2715'; el.insertBefore(x, el.firstChild); }
  x.onclick = fermer;
}
function fenetreDuDessus() { return (typeof FENETRE_CLIC !== 'undefined') ? FENETRE_CLIC.fenetreDuDessus() : null; }
function fermerFenetreDuDessus() {
  const el = fenetreDuDessus(); if (!el) return;
  if (el.id === 'bulle') fermerBulle();
  else if (el.id === 'mur') fermerMur();
  else if (el.id === 'classeur') ouvrirClasseur(false);
  else if (el.id === 'visionneuse') fermerVisionneuse();
  else if (el.id === 'arbre') ouvrirArbre(false);
  else if (el.id === 'jukeboxPanneau' && window.MUSIQUE) MUSIQUE.fermerPanneau();
  else if (el.id === 'carteSouhait') fermerCarteSouhait();
}
function ouvrirBulle(html, bot) {
  const b = $('bulle'); b.innerHTML = html; b.hidden = false; b.dataset.bot = bot || ''; b.dataset.cadran = '';
  poserX(b, fermerBulle);
}
function fermerBulle() { $('bulle').hidden = true; $('bulle').dataset.bot = ''; $('bulle').dataset.cadran = ''; }
// Clic dehors : on ferme la fenêtre seulement (le même geste n'ouvre pas l'objet dessous). Un glisser sur la scène n'est pas un clic : la fenêtre reste, le panorama marche.
let gesteFermeSeul = false;
function acteFenetre(cible) {
  const F = typeof FENETRE_CLIC !== 'undefined' ? FENETRE_CLIC : null;
  if (!F) return 'libre';
  const fenetre = F.fenetreDuDessus();
  return F.decision({ fenetre: fenetre, dansFenetre: F.dansFenetre(cible, fenetre), controleFixe: F.estControleFixe(cible, fenetre) });
}
document.addEventListener('pointerdown', e => {
  if (e.button > 0 || document.body.classList.contains('en-outil')) { gesteFermeSeul = false; return; }
  if (acteFenetre(e.target) !== 'fermer') { gesteFermeSeul = false; return; }
  gesteFermeSeul = true;
  if (!(e.target.closest && e.target.closest('#monde'))) fermerFenetreDuDessus();
});
function consommerTapFenetre() {
  if (!gesteFermeSeul) return false;
  gesteFermeSeul = false;
  fermerFenetreDuDessus();
  return true;
}
function annulerGesteFenetre() { gesteFermeSeul = false; }
// Numéro affiché sur une carte (T-000646) : l'identifiant propre (W-226, T-000640…) ; une ligne de la wishlist sans identifiant propre montre le nom de la base (sa clé, ex. t22da54b4f4) plutôt que rien.
function numeroCarte(i) { return String((i && (i.id || i.cle)) || ''); }
function nColonne(c) { // ce que la colonne montre vraiment (les déjà triées sont cachées)
  const l = (donneesWl && donneesWl.colonnes && donneesWl.colonnes[c]) || [];
  return c === 'encours' || c === 'bloquees' ? l.length : l.filter(i => !triable(i) || !decidee(i)).length;
}
function majCompteWl() {
  majMur(); // section « À valider » du Babillard et pastille du liège : même compte que la colonne
  const d = donneesWl; if (!d || !d.ok) return;
  document.querySelectorAll('.compte-wl').forEach(t => { t.textContent = nColonne('afaire') + ' · ' + nColonne('encours') + ' · ' + nColonne('avalider'); });
}

// ---------- Tiroir Wishlist ----------
const wl = $('wishlist');
let donneesWl = null, limites = { afaire: 40, encours: 40, bloquees: 40, avalider: 40 }, wlT = 0;
function ouvrirWishlist(oui) {
  oui = oui === undefined ? !wl.classList.contains('ouvert') : oui;
  wl.classList.toggle('ouvert', oui); $('poigneeWl').setAttribute('aria-expanded', oui);
  if (oui) chargerWishlist();
}
let dragWl = null;
$('poigneeWl').addEventListener('pointerdown', e => { dragWl = { y: e.clientY, ouvert: wl.classList.contains('ouvert'), bouge: false }; $('poigneeWl').setPointerCapture(e.pointerId); });
$('poigneeWl').addEventListener('pointermove', e => {
  if (!dragWl) return; const dy = e.clientY - dragWl.y;
  if (Math.abs(dy) > 6) dragWl.bouge = true;
  if (dragWl.bouge) { wl.classList.add('glisse'); const h = wl.offsetHeight - 56; const base = dragWl.ouvert ? 0 : h; wl.style.transform = 'translateY(' + Math.max(0, Math.min(h, base + dy)) + 'px)'; }
});
$('poigneeWl').addEventListener('pointerup', e => {
  if (!dragWl) return; const dy = e.clientY - dragWl.y;
  wl.classList.remove('glisse'); wl.style.transform = '';
  if (!dragWl.bouge) ouvrirWishlist(); else ouvrirWishlist(dragWl.ouvert ? dy < 60 : dy < -60);
  dragWl = null;
});
document.querySelectorAll('#ongletsWl button').forEach(b => b.onclick = () => montrerColonne(b.dataset.col));
function montrerColonne(c) {
  document.querySelectorAll('#ongletsWl button').forEach(b => b.classList.toggle('actif', b.dataset.col === c));
  document.querySelectorAll('.colonne').forEach(s => s.classList.toggle('visible', s.dataset.col === c));
  memEcrire('accueil_colonne', c);
}
montrerColonne(memLire('accueil_colonne', 'afaire'));
$('rechercheWl').addEventListener('input', () => rendreWishlist());
async function chargerWishlist(force) {
  if (!force && donneesWl && Date.now() - wlT < 15000) return rendreWishlist();
  try { donneesWl = await api('/api/wishlist'); wlT = Date.now(); } catch (e) { donneesWl = { ok: false, erreur: e.message, colonnes: { afaire: [], encours: [], bloquees: [], avalider: [] } }; }
  rendreWishlist();
}
// Tri par Steve : PC = crochet sur la carte ; tactile = swipe (droite/gauche, et haut après un appui court qui soulève la carte).
// Une carte triée sort tout de suite (optimiste) ; le serveur écrit le geste dans taches.db.
const GESTE_ICONE = { valider: '✅', garder: '👍', 'plus-tard': '⏳', jeter: '🗑️', annuler: '↶' };
const GESTE_TXT = new Proxy({}, { get: (o, a) => (GESTE_ICONE[a] ? GESTE_ICONE[a] + ' ' + tl('accueil.geste.' + a) : undefined) });
const MOINS_ANIM = matchMedia('(prefers-reduced-motion: reduce)');
const pileAnnuler = []; // n° des gestes faits depuis cet appareil (le plus récent à la fin)
const envoisTri = new Map(); // cle -> action envoyée, pas encore confirmée
let resteAvant = null;
function appareil() {
  const u = navigator.userAgent;
  if (/iPhone/.test(u)) return 'iPhone';
  if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(u)) return /Mobile/.test(u) ? 'Android (téléphone)' : 'Android (tablette)';
  return 'PC' + (/Windows/.test(u) ? ' (Windows)' : /Mac/.test(u) ? ' (Mac)' : '');
}
const triable = i => !!(i.cle || i.id); // wishlist ou tâche de bot : le geste (/api/wishlist/geste) écrit dans taches.db
const decidee = i => !!(i.decision || envoisTri.has(i.cle));
function compterTri() {
  const C = donneesWl.colonnes; let reste = 0, tries = 0;
  for (const c of ['afaire', 'avalider']) for (const i of C[c]) if (triable(i)) { if (decidee(i)) tries++; else reste++; }
  return { reste, tries };
}
function rendreWishlist() {
  majCompteWl();
  const d = donneesWl; if (!d) return;
  const C = Object.assign({ bloquees: [] }, d.colonnes), T = compterTri();
  $('resumeWl').textContent = d.ok ? tl('accueil.wl.resume', { a: nColonne('afaire'), e: nColonne('encours'), v: nColonne('avalider') }) : '(' + tl('accueil.wl.injoignable') + ')';
  const r = $('resteTri'); r.textContent = d.ok ? T.reste : '–';
  if (resteAvant !== null && T.reste < resteAvant && !MOINS_ANIM.matches) { r.classList.remove('descend'); void r.offsetWidth; r.classList.add('descend'); }
  resteAvant = T.reste;
  const bt = $('ajouterSouhait'); bt.disabled = !d.ecriture; bt.title = d.ecriture_note || '';
  const amb = d.tri && d.tri.ambigues ? d.tri.ambigues.length : 0; // décisions du journal qui ne retrouvent pas sûrement leur souhait : jamais appliquées
  $('noteEcriture').textContent = (d.ok ? '' : '⚠️ ' + d.erreur + ' · ') + (d.tri && !d.tri.ok ? '⚠️ ' + d.tri.erreur + ' · ' : '') + (amb ? '⚠️ ' + tl(amb > 1 ? 'accueil.wl.ambigues' : 'accueil.wl.ambigue', { n: amb }) + ' · ' : '') + (d.ecriture ? '' : tl('accueil.wl.ajouterNote', { note: d.ecriture_note || tl('accueil.wl.pasBranche') }));
  majAnnuler();
  const q = $('rechercheWl').value.trim().toLowerCase();
  for (const c of ['afaire', 'encours', 'bloquees', 'avalider']) {
    const sec = document.querySelector('.colonne[data-col="' + c + '"]');
    if (!sec) continue; // ancienne page sans colonne Bloquées
    const tous = C[c].filter(i => !q || (i.id + ' ' + i.texte + ' ' + i.bot + ' ' + i.responsable + ' ' + i.section).toLowerCase().includes(q));
    const tri = c !== 'encours' && c !== 'bloquees'; // « En cours » et « Bloquées » : en lecture, pas de tri par Steve
    const l = tri ? tous.filter(i => !triable(i) || !decidee(i)) : tous;
    sec.querySelector('h3 b').textContent = l.length;
    // Progrès par section (souhaits triables de cette colonne, recherche comprise).
    const prog = {}; if (tri) for (const i of tous) if (triable(i)) { const p = prog[i.section] = prog[i.section] || { t: 0, f: 0 }; p.t++; if (decidee(i)) p.f++; }
    let html = '', secCour = null;
    for (const i of l.slice(0, limites[c])) {
      if (tri && i.section !== secCour) {
        secCour = i.section; const p = prog[i.section];
        if (p) html += '<li class="entete-sec"><span>' + esc(i.section) + '</span><b>' + p.f + '/' + p.t + '</b><i class="barre-prog"><i style="width:' + Math.round(100 * p.f / p.t) + '%"></i></i></li>';
      }
      const ok = tri && triable(i);
      html += '<li' + (ok ? ' class="carte-wl" data-cle="' + esc(i.cle) + '" data-col="' + c + '"' : '') + ' title="' + esc(i.texte) + '"><div class="txt">' + (numeroCarte(i) ? '<span class="id">' + esc(numeroCarte(i)) + '</span>' : '') + esc(i.texte.replace(i.id, '').trim()) + '</div>' +
        (i.bot ? '<span class="qui">🔒 ' + esc(i.bot) + '</span>' : '') + '<span class="sec">' + esc(i.section) + '</span>' +
        (ok ? '<button class="crochet" aria-label="' + esc(tl(c === 'avalider' ? 'accueil.wl.crochetValiderAria' : 'accueil.wl.crochetTrierAria')) + '" title="' + esc(tl(c === 'avalider' ? 'accueil.wl.crochetValider' : 'accueil.wl.crochetTrier')) + '">✓</button>' +
          (c === 'afaire' ? '<div class="choix" hidden><button data-g="garder">👍 ' + esc(tl('accueil.wl.garder')) + '</button><button data-g="plus-tard">⏳ ' + esc(tl('accueil.geste.plus-tard')) + '</button><button data-g="jeter">🗑️ ' + esc(tl('accueil.wl.jeter')) + '</button></div>' : '') +
          '<span class="indice"></span>' : '') + '</li>';
    }
    if (l.length > limites[c]) html += '<li style="border:0;background:none;padding:0"><button class="plus" data-c="' + c + '">' + esc(tl('accueil.wl.voirPlus', { n: Math.min(40, l.length - limites[c]), reste: l.length - limites[c] })) + '</button></li>';
    if (!l.length) html += '<li style="opacity:.6">' + (tri && tous.length ? '🎉 ' + esc(tl('accueil.wl.toutTrie')) : esc(tl('accueil.wl.rienIci'))) + '</li>';
    sec.querySelector('ul').innerHTML = html;
    const p = sec.querySelector('.plus'); if (p) p.onclick = () => { limites[c] += 40; rendreWishlist(); };
  }
  if (!$('archivesWl').hidden) chargerArchives();
}
function itemDe(cle) { for (const c of ['afaire', 'avalider']) { const i = donneesWl.colonnes[c].find(x => x.cle === cle); if (i) return i; } return null; }
function majAnnuler() {
  const b = $('annulerTri'), g = donneesWl && donneesWl.tri ? donneesWl.tri.gestes : 0;
  b.disabled = !pileAnnuler.length && !g;
  b.title = pileAnnuler.length ? tl('accueil.wl.annulerMien', { n: pileAnnuler[pileAnnuler.length - 1] }) : tl('accueil.wl.annulerJournal');
}
// Départ animé de la carte, puis envoi. dir : droite | gauche | haut.
function trier(el, action, dir) {
  const cle = el.dataset.cle, i = itemDe(cle); if (!i || decidee(i)) return;
  const fin = () => envoyerGeste(i, action);
  if (MOINS_ANIM.matches) return fin();
  const tx = dir === 'droite' ? '115%' : dir === 'gauche' ? '-115%' : '0', ty = dir === 'haut' ? '-160%' : '0';
  el.style.transition = 'transform .26s ease-in, opacity .26s ease-in';
  el.style.transform = 'translate(' + tx + ',' + ty + ') rotate(' + (dir === 'droite' ? 8 : dir === 'gauche' ? -8 : 0) + 'deg)';
  el.style.opacity = '0'; el.classList.add('part');
  setTimeout(fin, 240);
}
async function envoyerGeste(i, action) {
  envoisTri.set(i.cle, action); rendreWishlist();
  try {
    const r = await api('/api/wishlist/geste', { action, id: i.cle, appareil: appareil() });
    i.decision = { action, le: r.entree.le, n: r.entree.n, appareil: r.entree.appareil };
    pileAnnuler.push(r.entree.n); if (donneesWl.tri) donneesWl.tri.gestes++;
    toast(GESTE_TXT[action] + ' : ' + (numeroCarte(i) || i.texte.slice(0, 40)));
  } catch (e) { toast('⚠️ ' + tl('accueil.wl.gesteKo', { m: e.message }), 5000); chargerWishlist(true); }
  finally { envoisTri.delete(i.cle); rendreWishlist(); }
}
$('annulerTri').onclick = async () => {
  const b = $('annulerTri'); b.disabled = true;
  try {
    const r = await api('/api/wishlist/geste', { action: 'annuler', annule: pileAnnuler.length ? pileAnnuler[pileAnnuler.length - 1] : undefined, appareil: appareil() });
    const k = pileAnnuler.lastIndexOf(r.entree.annule); if (k >= 0) pileAnnuler.splice(k, 1);
    toast('↶ ' + tl('accueil.wl.annule', { geste: GESTE_TXT[r.entree.geste_annule] || r.entree.geste_annule }) + ' · ' + (r.entree.id || ''));
  } catch (e) { toast('⚠️ ' + e.message, 5000); if (/déjà annulée|annuler/.test(e.message)) pileAnnuler.pop(); }
  await chargerWishlist(true);
};
// PC (et repli au doigt) : crochet, puis Garder / Plus tard / Jeter pour une carte à faire.
$('colonnes').addEventListener('click', e => {
  const el = e.target.closest('.carte-wl'); if (!el || el.classList.contains('part')) return;
  if (e.target.closest('.crochet')) {
    if (el.dataset.col === 'avalider') return trier(el, 'valider', 'droite');
    const ch = el.querySelector('.choix'); document.querySelectorAll('.carte-wl .choix').forEach(x => { if (x !== ch) x.hidden = true; });
    ch.hidden = !ch.hidden; return;
  }
  const g = e.target.closest('.choix button'); if (g) trier(el, g.dataset.g, g.dataset.g === 'garder' ? 'droite' : g.dataset.g === 'jeter' ? 'gauche' : 'haut');
});
// Tactile : le défilement vertical reste natif (touch-action: pan-y). Un geste devient un swipe seulement si :
//  - il part horizontalement (|dx| > 1,4 |dy| au-delà de 12 px) : droite / gauche ;
//  - ou après un appui immobile de 0,22 s sur la carte (elle se soulève) : alors haut aussi (Plus tard).
// Seuils de déclenchement : 33 % de la largeur (min. 90 px) en horizontal, 90 px vers le haut. Sinon la carte revient.
const SWIPE = { appui: 220, immobile: 8, depart: 12, ratio: 1.4, h: 0.33, hMin: 90, haut: 90 };
let sw = null;
function finSwipe(retour) {
  if (!sw) return; clearTimeout(sw.minuterie);
  const el = sw.el; el.classList.remove('levee', 'vers-droite', 'vers-gauche', 'vers-haut');
  if (retour) { el.style.transition = 'transform .2s'; el.style.transform = ''; setTimeout(() => { el.style.transition = ''; }, 220); }
  sw = null;
}
$('colonnes').addEventListener('touchstart', e => {
  const el = e.target.closest('.carte-wl'); if (!el || e.touches.length > 1 || e.target.closest('button') || el.classList.contains('part')) return;
  const t = e.touches[0];
  sw = { el, x0: t.clientX, y0: t.clientY, dx: 0, dy: 0, mode: null, t0: Date.now() };
  sw.minuterie = setTimeout(() => { if (sw && !sw.mode) { sw.mode = 'levee'; el.classList.add('levee'); if (navigator.vibrate) navigator.vibrate(8); } }, SWIPE.appui);
}, { passive: true });
$('colonnes').addEventListener('touchmove', e => {
  if (!sw) return; const t = e.touches[0]; sw.dx = t.clientX - sw.x0; sw.dy = t.clientY - sw.y0;
  const dist = Math.hypot(sw.dx, sw.dy);
  if (!sw.mode) {
    if (dist < SWIPE.depart) { if (dist > SWIPE.immobile) clearTimeout(sw.minuterie); return; }
    clearTimeout(sw.minuterie);
    if (Math.abs(sw.dx) > SWIPE.ratio * Math.abs(sw.dy)) sw.mode = 'h'; else { sw = null; return; } // défilement : on laisse faire
  }
  if (e.cancelable) e.preventDefault();
  const dy = sw.mode === 'levee' ? Math.min(0, sw.dy) : 0;
  sw.el.style.transition = 'none';
  sw.el.style.transform = 'translate(' + sw.dx + 'px,' + dy + 'px) rotate(' + (sw.dx / 24).toFixed(2) + 'deg)';
  const dir = directionSwipe();
  sw.el.classList.toggle('vers-droite', dir === 'droite'); sw.el.classList.toggle('vers-gauche', dir === 'gauche'); sw.el.classList.toggle('vers-haut', dir === 'haut');
}, { passive: false });
function directionSwipe() {
  const w = sw.el.offsetWidth, sh = Math.max(SWIPE.hMin, w * SWIPE.h), col = sw.el.dataset.col;
  if (sw.mode === 'levee' && -sw.dy >= SWIPE.haut && -sw.dy > Math.abs(sw.dx)) return col === 'afaire' ? 'haut' : '';
  if (sw.dx >= sh) return 'droite';
  if (sw.dx <= -sh) return col === 'afaire' ? 'gauche' : '';
  return '';
}
function relacherSwipe() {
  if (!sw) return; if (!sw.mode) return finSwipe(false);
  const el = sw.el, dir = directionSwipe(), col = el.dataset.col;
  finSwipe(!dir); if (!dir) return;
  trier(el, col === 'avalider' ? 'valider' : dir === 'droite' ? 'garder' : dir === 'gauche' ? 'jeter' : 'plus-tard', dir);
}
$('colonnes').addEventListener('touchend', relacherSwipe);
$('colonnes').addEventListener('touchcancel', () => finSwipe(true));
$('colonnes').addEventListener('contextmenu', e => { if (e.target.closest('.carte-wl')) e.preventDefault(); });
const majAideTri = () => { $('aideTri').textContent = tl(matchMedia('(pointer: coarse)').matches ? 'accueil.wl.aideTactile' : 'accueil.wl.aidePC'); };
majAideTri();
// Archives : le journal complet (le plus récent en haut) ; « Remettre en tri » = une annulation de plus.
// Où la décision s'applique aujourd'hui (résolution du journal sur la wishlist actuelle, noyau/cle-wishlist.js).
const RESO_TXT = r => r.statut === 'resolue' ? tl('accueil.arch.carte', { cle: r.cle }) + (r.via && r.via !== 'id' && r.via !== 'cle_v2' ? ' (' + tl('accueil.arch.via', { via: r.via }) + ')' : '')
  : r.statut === 'archivee' ? tl('accueil.arch.sorti') : r.statut === 'annulee' ? '' : '⚠️ ' + tl('accueil.arch.ambigue', { raison: r.raison });
function montrerArchives(oui) {
  $('archivesWl').hidden = !oui; $('colonnes').hidden = oui; $('ongletsWl').classList.toggle('cache-archives', oui);
  $('voirArchives').setAttribute('aria-pressed', oui); $('voirArchives').textContent = oui ? '📋 ' + tl('accueil.arch.retour') : '🗄️ ' + tl('accueil.page.tiroir.archives');
  if (oui) chargerArchives();
}
$('voirArchives').onclick = () => montrerArchives($('archivesWl').hidden);
let archivesT = 0;
async function chargerArchives(force) {
  if (!force && Date.now() - archivesT < 800) return; archivesT = Date.now();
  let j; try { j = await api('/api/wishlist/journal'); } catch (e) { $('listeArchives').innerHTML = '<li>⚠️ ' + esc(e.message) + '</li>'; return; }
  $('fichierJournal').textContent = '(' + j.fichier + ')';
  const n = {}; for (const e of j.entrees) if (e.action !== 'annuler' && !e.annulee_par) n[e.action] = (n[e.action] || 0) + 1;
  $('resumeArchives').textContent = ['valider', 'garder', 'plus-tard', 'jeter'].map(a => GESTE_TXT[a] + ' ' + (n[a] || 0)).join(' · ');
  const quand = s => { try { return new Date(s).toLocaleString(LOC(), { timeZone: FUSEAU, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return s; } };
  $('listeArchives').innerHTML = (j.ok ? '' : '<li>⚠️ ' + esc(j.erreur) + '</li>') + (j.entrees.length ? j.entrees.map(e =>
    '<li class="arch' + (e.annulee_par ? ' annulee' : '') + (e.resolution && /ambigue|introuvable/.test(e.resolution.statut) ? ' ambigue' : '') + (e.action === 'annuler' ? ' annulation' : '') + '"><b>n° ' + e.n + ' · ' + (GESTE_TXT[e.action] || esc(e.action)) + (e.action === 'annuler' ? ' ' + esc(tl('accueil.arch.duN', { n: e.annule })) : '') + '</b> ' +
    (e.id && !/^h[0-9a-f]{10}$/.test(e.id) ? '<span class="id">' + esc(e.id) + '</span> ' : '') + esc(e.titre || '') + '<span class="sec">' + esc(e.section || '') + ' · ' + esc(quand(e.le)) + ' · ' + esc(e.appareil || '') + ' · ' + esc(e.auteur || '') +
    (e.annulee_par ? ' · ' + esc(tl('accueil.arch.annulePar', { n: e.annulee_par })) : '') + (e.resolution ? ' · ' + esc(RESO_TXT(e.resolution)) : '') + '</span>' +
    (e.action !== 'annuler' && !e.annulee_par ? '<button class="remettre" data-n="' + e.n + '">↩︎ ' + esc(tl('accueil.arch.remettre')) + '</button>' : '') + '</li>').join('') : '<li style="opacity:.6">' + esc(tl('accueil.arch.aucun')) + '</li>');
}
$('listeArchives').addEventListener('click', async e => {
  const b = e.target.closest('.remettre'); if (!b) return; b.disabled = true;
  try { const r = await api('/api/wishlist/geste', { action: 'annuler', annule: +b.dataset.n, appareil: appareil() }); const k = pileAnnuler.indexOf(r.entree.annule); if (k >= 0) pileAnnuler.splice(k, 1); toast('↩︎ ' + tl('accueil.arch.remis', { id: r.entree.id || '' })); }
  catch (x) { toast('⚠️ ' + x.message, 5000); }
  await chargerWishlist(true); chargerArchives(true);
});
setInterval(() => { if (wl.classList.contains('ouvert') && document.visibilityState === 'visible') chargerWishlist(true); }, 20000);

// ---------- Flux en direct (SSE /api/flux) et alertes des registres ----------
// Le serveur observe les registres (fs.watch + ronde de 500 ms) et pousse seulement ce qui change ; si le flux tombe,
// la page revient au relevé HTTP toutes les 20 s (majBureau, /api/conflits) jusqu'à ce qu'il revienne.
let conflitsServeur = [], idsVus = null, flux = null, fluxOk = false;
window.__flux = { n: 0, dernier: null }; // pour les tests (latence)
function appliquerFlux(d) {
  if (d.complet || !bureauEtat || !bureauEtat.bots) bureauEtat = { ok: !d.erreur, erreur: d.erreur || '', bots: d.bots || {}, rythme: d.rythme || null, questionsOuvertes: d.questionsOuvertes || 0, cli: d.cli || {}, comptesRendus: d.comptesRendus || [] };
  else {
    if (d.cli) bureauEtat.cli = d.cli; // marqueur CLI (scene.js)
    if (d.bots) Object.assign(bureauEtat.bots, d.bots);
    if (d.rythme) bureauEtat.rythme = d.rythme;
    if (d.questionsOuvertes !== undefined) bureauEtat.questionsOuvertes = d.questionsOuvertes;
    if (d.erreur !== undefined) { bureauEtat.erreur = d.erreur; bureauEtat.ok = !d.erreur; }
    if (d.comptesRendus) bureauEtat.comptesRendus = d.comptesRendus;
  }
  rendreBureau();
  if (d.wishlist) {
    // Les totaux du serveur incluent les cartes déjà triées : on compte ce que la page montre vraiment.
    if (wl.classList.contains('ouvert') && !d.complet) chargerWishlist(true);
    else if (donneesWl) majCompteWl();
    else chargerWishlist(true).then(majCompteWl);
  }
  window.__flux.n++; window.__flux.dernier = { le: d.le, cause: d.cause, recu: Date.now(), bots: Object.keys(d.bots || {}) };
}
function demarrerFlux() {
  if (!window.EventSource || flux) return;
  flux = new EventSource('/api/flux');
  flux.addEventListener('bureau', e => { fluxOk = true; try { appliquerFlux(JSON.parse(e.data)); } catch (x) { /* message illisible : ignoré */ } });
  flux.addEventListener('conflits', e => { try { const d = JSON.parse(e.data); conflitsServeur = d.conflits || []; rendreConflits(); } catch (x) { /* ignoré */ } });
  flux.addEventListener('tri', () => { majQuestions(); if (MUR.ouvert) majJournal(); if (wl.classList.contains('ouvert')) chargerWishlist(true); else chargerWishlist(true).then(majCompteWl); if (!$('archivesWl').hidden) chargerArchives(true); });
  flux.onerror = () => { fluxOk = false; }; // EventSource se reconnecte seul (retry 2 s)
}
function arreterFlux() { if (flux) { flux.close(); flux = null; fluxOk = false; } }
async function verifierCode() {
  if (!window.WORKSHOP_CODE) return;
  try {
    const r = await fetch('/api/version', { cache: 'no-store' });
    const d = await r.json();
    if (d && d.code && d.code !== window.WORKSHOP_CODE) location.reload();
  } catch (e) { /* hors ligne : on garde la page ouverte */ }
}

// ---------- Écran allumé tant que l'Accueil est ouverte ----------
// Sur http://192.168.x.x le verrou natif (wakeLock) est souvent refusé : on passe alors
// par une petite vidéo muette en boucle, lancée au premier toucher (exigence des navigateurs).
let verrouEcran = null, etatVeille = 'off';

function majGardeEcran() {
  const b = $('gardeEcran');
  if (!b) return;
  b.classList.toggle('allume', etatVeille === 'on');
  b.classList.toggle('besoin', etatVeille === 'toucher');
  const invite = etatVeille === 'toucher';
  b.setAttribute('aria-label', tl(invite ? 'accueil.page.gardeEcran.aria' : 'accueil.gardeEcran.allume'));
  const t = b.querySelector('.invite');
  if (t) t.hidden = !invite;
}

async function demanderVerrouEcran() {
  if (document.visibilityState !== 'visible') return;
  if (navigator.wakeLock && navigator.wakeLock.request) {
    try {
      if (verrouEcran) { etatVeille = 'on'; majGardeEcran(); return; }
      verrouEcran = await navigator.wakeLock.request('screen');
      verrouEcran.addEventListener('release', () => {
        verrouEcran = null;
        if (document.visibilityState === 'visible') demanderVerrouEcran();
      });
      etatVeille = 'on';
      majGardeEcran();
      return;
    } catch (e) { verrouEcran = null; }
  }
  const v = $('videoVeille');
  if (v && !v.paused && !v.ended) { etatVeille = 'on'; majGardeEcran(); return; }
  etatVeille = 'toucher';
  majGardeEcran();
}

function relacherVerrouEcran() {
  if (verrouEcran) { try { verrouEcran.release(); } catch (e) { /* rien */ } verrouEcran = null; }
  const v = $('videoVeille');
  if (v && !v.paused) { try { v.pause(); } catch (e) { /* rien */ } }
  etatVeille = 'off';
  majGardeEcran();
}

function lancerVideoVeille() {
  const v = $('videoVeille');
  if (!v) return;
  v.muted = true;
  v.defaultMuted = true;
  v.volume = 0;
  v.playsInline = true;
  const p = v.play();
  if (p && p.then) {
    p.then(() => { etatVeille = 'on'; majGardeEcran(); }).catch(() => { if (!verrouEcran) { etatVeille = 'toucher'; majGardeEcran(); } });
  }
}

function reprendreGardeEcran() {
  demanderVerrouEcran();
  const v = $('videoVeille');
  if (v && v.played && v.played.length) lancerVideoVeille();
}

function preparerGardeEcran() {
  const v = $('videoVeille');
  if (v) {
    v.muted = true;
    v.defaultMuted = true;
    v.volume = 0;
    v.playsInline = true;
    v.loop = true;
    if (v.disablePictureInPicture !== undefined) v.disablePictureInPicture = true;
    if (v.disableRemotePlayback !== undefined) v.disableRemotePlayback = true;
  }
  const b = $('gardeEcran');
  if (b) b.addEventListener('click', ev => { ev.preventDefault(); lancerVideoVeille(); demanderVerrouEcran(); });
  document.addEventListener('pointerdown', () => {
    if (document.visibilityState !== 'visible') return;
    if (verrouEcran) return;
    const v2 = $('videoVeille');
    if (v2 && !v2.paused && !v2.ended && etatVeille === 'on') return;
    lancerVideoVeille();
    demanderVerrouEcran();
  }, { passive: true });
  window.addEventListener('pageshow', () => { if (document.visibilityState === 'visible') reprendreGardeEcran(); });
  demanderVerrouEcran();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { demarrerFlux(); verifierCode(); reprendreGardeEcran(); }
  else { arreterFlux(); relacherVerrouEcran(); }
}); // pile de la tablette
async function majConflits() { try { const r = await api('/api/conflits'); conflitsServeur = r.conflits || []; rendreConflits(); } catch (e) { /* hors ligne */ } }

const ICONES_CONFLIT = { 'hors-arborescence': '📂', 'nom-non-conforme': '🏷️', 'asset-mal-place': '🧊', 'prise-sans-souhait': '🧷', 'prise-sur-fait': '🧷', 'bot-inconnu': '❓', 'cours-sans-prise': '⏳',
  'reference-absente': '📄', 'reference-illisible': '📄' };
// Règles des conflits : écrites en français par l'observateur (conflits.json) ; affichées dans la langue de l'interface.
// Une règle inconnue en mode anglais : on n'affiche que son type (jamais de français à l'écran).
const REGLES_CONFLIT = [[/^Dossier absent de la photo de référence \(structure figée\) : créé après la photo$/, 'absentPhoto', () => ({})],
  [/^Aucune entrée « permis » du papier ne couvre ce chemin$/, 'horsPermis', () => ({})], [/^Les assets (\S+) vont dans : (.*)$/, 'assets', m => ({ x: m[1], d: m[2] })],
  [/^Une prise doit viser un souhait existant de la base \(id (.*) introuvable\)$/, 'priseSansSouhait', m => ({ id: m[1] })], [/^Prise sur un souhait déjà coché \[x\] \((.*)\)$/, 'priseSurFait', m => ({ id: m[1] })],
  [/^Bot « (.*) » inconnu \((.*)\)$/, 'botInconnu', m => ({ bot: m[1], x: m[2] })], [/^Papier « arborescence » introuvable : rien à valider\. Chemins essayés : (.*)$/, 'refAbsente', m => ({ x: m[1] })],
  [/^Papier « arborescence » illisible : (.*)$/, 'refIllisible', m => ({ e: m[1] })]];
function regleTxt(s, type) {
  s = String(s || ''); if (Langue.code === 'fr') return s;
  for (const [re, k, v] of REGLES_CONFLIT) { const m = re.exec(s); if (m) return tl('accueil.conflit.r.' + k, v(m)); }
  return /[À-ÿ«»]/.test(s) ? (type && ICONES_CONFLIT[type] ? tl('accueil.conflit.' + type) : '') : s;
}
const TYPES_CONFLIT = new Proxy({}, { get: (o, k) => (ICONES_CONFLIT[k] ? ICONES_CONFLIT[k] + ' ' + tl('accueil.conflit.' + k) : undefined) });
function conflitsAffiches() { return conflitsServeur; }
const niveauDe = c => c.niveau === 'jaune' || c.niveau === 'avertissement' ? c.niveau : 'rouge';
// Conflits : plus de pastille en haut ; ils vivent dans la section « Conflits » du Babillard (#mur) et la pastille du liège.
function rendreConflits() {
  const l = conflitsAffiches();
  const ids = new Set(l.map(c => c.id));
  if (idsVus) { const neufs = l.filter(c => !idsVus.has(c.id) && c.niveau !== 'jaune'); if (neufs.length) toast(tl('accueil.conflit.toast', { quoi: niveauDe(neufs[0]) === 'avertissement' ? '⚠️ ' + (TYPES_CONFLIT[neufs[0].type] || tl('accueil.conflit.avertissement')) : '⛔ ' + tl('accueil.conflit.nouveau'), chemin: neufs[0].chemin })); }
  idsVus = ids;
  majMur();
}
$('badgeRef').onclick = () => ouvrirArbre(true);

// ---------- Panneau « Arborescence » : structure réelle du disque, lecture seule ----------
async function ouvrirArbre(oui) {
  const p = $('arbre');
  if (!oui) { fermerVisionneuse(); p.hidden = true; return; }
  fermerBulle(); ouvrirClasseur(false); fermerMur(); p.hidden = false;
  $('refArbre').hidden = true;
  await deplier($('racineArbre'), '');
}
async function deplier(ul, sous) {
  ul.innerHTML = '<li class="vide">' + esc(tl('accueil.lecture')) + '</li>';
  let d; try { d = await api('/api/arbre?sous=' + encodeURIComponent(sous)); } catch (e) { ul.innerHTML = '<li class="vide">' + esc(e.message) + '</li>'; return; }
  if (!d.ok) { ul.innerHTML = '<li class="vide">' + esc(d.erreur) + '</li>'; return; }
  if (!sous) $('titreArbre').textContent = '🗂️ ' + (d.racine.split(/[\\/]/).pop() || tl('accueil.arbre.racine'));
  ul.innerHTML = d.entrees.map(e => e.dossier
    ? '<li class="dossier' + (e.ignore ? ' ignore' : '') + '"><button data-sous="' + esc(e.chemin) + '" aria-expanded="false"' +
      (e.ignore ? ' disabled title="' + esc(tl('accueil.arbre.fermeTitre')) + '"' : '') + '><span class="fl">▸</span> 📁 ' + esc(e.nom) + '</button><ul hidden></ul></li>'
    : '<li class="fichier ouvrable" data-chemin="' + esc(e.chemin) + '" role="button" tabindex="0" title="' + esc(e.chemin) + '">' +
      icone(e.nom) + ' ' + esc(e.nom) + ' <small>' + taille(e.taille) + '</small></li>').join('') +
    (d.total > d.entrees.length ? '<li class="vide">' + esc(tl('accueil.arbre.etPlus', { n: d.total - d.entrees.length })) + '</li>' : '') || '<li class="vide">(' + esc(tl('accueil.vide')) + ')</li>';
  ul.querySelectorAll(':scope > li.fichier[data-chemin]').forEach(li => { li.onclick = () => { if (gesteFermeSeul) { annulerGesteFenetre(); return; } ouvrirVisionneuse(li.dataset.chemin); }; li.onkeydown = ev => { if (ev.key === 'Enter') ouvrirVisionneuse(li.dataset.chemin); }; });
  ul.querySelectorAll(':scope > li > button[data-sous]').forEach(b => b.onclick = () => {
    const sub = b.parentElement.querySelector(':scope > ul'), ouvert = b.getAttribute('aria-expanded') === 'true';
    b.setAttribute('aria-expanded', String(!ouvert)); b.querySelector('.fl').textContent = ouvert ? '▸' : '▾'; sub.hidden = ouvert;
    if (!ouvert && !sub.dataset.lu) { sub.dataset.lu = '1'; deplier(sub, b.dataset.sous); }
  });
}
$('fermerArbre').onclick = () => ouvrirArbre(false);

// ---------- Visionneuse : un clic sur un fichier de l'arborescence l'ouvre ici (noyau/visionneuse, lecture seule) ----------
// 3D (.glb, .fbx animé, squelette UE5 sur le mannequin Tripo), images, sons, textes, .zip (lus en mémoire), autres : nom, taille, date, « Montrer dans l'explorateur ».
function ouvrirVisionneuse(chemin) {
  if (typeof VISIONNEUSE === 'undefined') return;
  const v = $('visionneuse');
  $('titreVisionneuse').textContent = '👁️ ' + String(chemin).split('/').pop();
  $('titreVisionneuse').title = chemin;
  v.hidden = false; poserX(v, fermerVisionneuse);
  VISIONNEUSE.afficher($('corpsVisionneuse'), chemin);
  if (location.hash !== '#voir/' + chemin) history.replaceState(history.state, '', '#voir/' + chemin);
}
function fermerVisionneuse() {
  const v = $('visionneuse'); if (!v || v.hidden) return;
  if (typeof VISIONNEUSE !== 'undefined') VISIONNEUSE.arreter($('corpsVisionneuse'));
  $('corpsVisionneuse').innerHTML = ''; v.hidden = true;
  if (/^#voir\//.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
}

// ---------- Horloge et démarrage ----------
function horloge() { $('horloge').textContent = new Date().toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }); }
horloge(); setInterval(horloge, 30000);
dessinerMonde();
demarrerCamera();
majVoyants(); setInterval(() => { if (document.visibilityState === 'visible' && !outilCourant) majVoyants(); }, 10000);
majBureau(); majConflits(); rendreConflits(); demarrerFlux(); preparerGardeEcran();
setInterval(() => { if (document.visibilityState === 'visible' && !fluxOk) { majBureau(); majConflits(); } }, 20000); // secours si le flux est coupé
setInterval(() => { if (document.visibilityState === 'visible') verifierCode(); }, 60000);
chargerWishlist(true).then(majCompteWl);
setInterval(() => { if (document.visibilityState === 'visible' && !fluxOk && !wl.classList.contains('ouvert')) chargerWishlist(true).then(majCompteWl); }, 60000);
// Lien direct vers le tiroir : #wishlist (tri), #wishlist/archives ; #outil/wishlist marche aussi.
function lienWishlist() { const m = /^#(?:outil\/)?wishlist(\/archives)?$/.exec(location.hash); if (!m) return false; ouvrirWishlist(true); montrerArchives(!!m[1]); return true; }
window.addEventListener('hashchange', lienWishlist);
if (/^#voir\//.test(location.hash)) { const c = decodeURIComponent(location.hash.slice(6)); setTimeout(() => ouvrirVisionneuse(c)); } // lien direct : #voir/Outils/Tripo/LISEZ-MOI_Tripo.txt
else if (lienWishlist()) { /* tiroir ouvert */ } else if (/^#(outil\/)?babillard$/.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => ouvrirMur()); } // ancien lien : la page unique (après la fin du script)
else if (/^#outil\//.test(location.hash)) { const id = location.hash.slice(7); if (NOMS[id]) { history.replaceState({ outil: id, entre: false }, '', '#outil/' + id); afficher(id); } }

// ---------- Une seule fenêtre : un 2e onglet du Workshop (même navigateur, même adresse) le signale, sans rien fermer ----------
// Canal « workshop » : la nouvelle page demande « qui ? » ; les autres répondent « ici » -> bandeau doux. « Utiliser celui-ci » le retire ici et l'affiche chez les autres.
(function uneSeuleFenetre() {
  if (!('BroadcastChannel' in window)) return;
  const moi = Math.random().toString(36).slice(2), canal = new BroadcastChannel('workshop');
  let bandeau = null;
  function montrer(oui) {
    if (!oui) { if (bandeau) bandeau.hidden = true; return; }
    if (!bandeau) {
      bandeau = document.createElement('div'); bandeau.id = 'dejaOuvert'; bandeau.setAttribute('role', 'status');
      bandeau.innerHTML = '<span data-i18n="accueil.deja.texte">' + esc(tl('accueil.deja.texte')) + '</span><button class="bouton" data-i18n="accueil.deja.utiliser">' + esc(tl('accueil.deja.utiliser')) + '</button><button class="rond" data-i18n-attr="aria-label:accueil.deja.masquer" aria-label="' + esc(tl('accueil.deja.masquer')) + '">✕</button>';
      bandeau.querySelector('.bouton').onclick = () => { montrer(false); canal.postMessage({ t: 'pris', de: moi }); };
      bandeau.querySelector('.rond').onclick = () => montrer(false);
      document.body.appendChild(bandeau);
    }
    bandeau.hidden = false;
  }
  canal.onmessage = e => {
    const m = e.data || {}; if (m.de === moi) return;
    if (m.t === 'qui') canal.postMessage({ t: 'ici', de: moi });
    else if (m.t === 'ici') montrer(true);
    else if (m.t === 'pris') montrer(true);
  };
  canal.postMessage({ t: 'qui', de: moi });
})();

// ---------- Babillard du mur (passe BABILLARD-MUR, Steve 23 nov. 2026) : UNE page, cinq sections, AUCUN défilement ----------
// Le liège de la scène (postes.js « babillard »), l'outil « babillard » des menus et les bulles ❓ ouvrent #mur.
// Données : routes déjà en place seulement (aucune nouvelle API, aucun fichier de données) :
//   Questions  GET /api/questions ; réponse POST /api/questions/<Q-…>/repondre { choix | texte }      (compte = questions.length)
//   Conflits   GET /api/conflits + flux SSE « conflits » (observateur ; lecture seule, un conflit part quand la cause est réglée)
//   À valider  colonne « À valider » du tiroir (GET /api/wishlist) ; gestes POST /api/wishlist/geste valider | jeter (compte = nColonne)
//   Journal    GET /api/wishlist/journal (gestes de Steve dans taches.db, le plus récent en haut)
//   Sommeil    statuts du bureau (/api/bureau + flux, taches.db) et le rythme de taches.db (lecture seule : le cadran de la scène change le mode)
// Trop d'items : ajusterMur retire les derniers de la section et écrit « +N » (jamais de barre de défilement).
var MUR = { questions: [], journal: [], vise: '', ouvert: false, attente: 0 };
const ICONES_QUESTION = { doublon: '🔁', contradiction: '⚖️', projet: '📁', destinataire: '🤖' };
const TYPE_QUESTION = new Proxy({}, { get: (o, k) => (ICONES_QUESTION[k] ? ICONES_QUESTION[k] + ' ' + tl('accueil.question.' + k) : undefined) });
async function majQuestions() {
  try { MUR.questions = ((await api('/api/questions')).questions || []).filter(q => !q.signal); } catch (e) { return; } // T-000643 : les signaux de l'observateur ne sont pas des questions pour Steve ; ils restent dans la section Conflits
  majMur();
}
async function majJournal() {
  try { MUR.journal = (await api('/api/wishlist/journal')).entrees || []; } catch (e) { return; }
  majMur();
}
function aValider() { // exactement ce que montre la colonne « À valider » du tiroir (cartes déjà triées cachées)
  const l = (donneesWl && donneesWl.colonnes && donneesWl.colonnes.avalider) || [];
  return l.filter(i => !triable(i) || !decidee(i));
}
function comptesMur() {
  return { questions: MUR.questions.length, conflits: conflitsAffiches().length, avalider: donneesWl && donneesWl.ok ? nColonne('avalider') : 0 };
}
// Pastille du liège (T-000643, Steve, 28 nov. 2026) : elle compte, et devient rouge, SEULEMENT ce qui attend Steve = les validations et les vraies questions.
// Les conflits de l'observateur restent visibles dans leur section du Babillard mais ne comptent plus (l'observateur reste un pur observateur).
function pastilleMur(n) { const total = n.questions + n.avalider; return { total, rouge: total > 0 }; }
function majMur() {
  if (typeof MUR === 'undefined' || !MUR) return; // appelé pendant le chargement du script
  const n = comptesMur(), p = pastilleMur(n), tot = p.total;
  document.querySelectorAll('.bb-compte').forEach(g => {
    g.style.display = tot ? '' : 'none'; g.classList.toggle('rouge', p.rouge);
    g.querySelector('text').textContent = tot > 99 ? '99+' : String(tot);
  });
  if (MUR.ouvert && !MUR.attente) MUR.attente = requestAnimationFrame(() => { MUR.attente = 0; rendreMur(); });
}
function ouvrirMur(vise) {
  fermerBulle(); ouvrirClasseur(false); ouvrirArbre(false); ouvrirWishlist(false);
  MUR.vise = vise || ''; MUR.ouvert = true; $('mur').hidden = false;
  rendreMur();
  majQuestions(); majJournal(); majConflits(); chargerWishlist(true);
}
function fermerMur() { MUR.ouvert = false; MUR.vise = ''; const m = $('mur'); if (m) m.hidden = true; }
$('fermerMur').onclick = fermerMur;
$('murArbre').onclick = () => { fermerMur(); ouvrirArbre(true); };
window.addEventListener('resize', () => { if (MUR.ouvert) rendreMur(); });

function liQuestion(q) {
  const bot = q.type === 'bot', vise = q.id === MUR.vise;
  const titre = bot ? '❓ ' + (q.de || q.bot || tl('accueil.mur.unBot')) : (TYPE_QUESTION[q.type] || q.type);
  const texte = bot ? q.texte : '« ' + ((q.souhait && q.souhait.idee) || '') + ' » ' + (q.texte || '');
  return '<li data-id="' + esc(q.id) + '"' + (vise ? ' class="vise"' : '') + ' title="' + esc(texte + (q.contexte ? '\n\n' + q.contexte : '')) + '">' +
    '<div><b>' + esc(titre) + '</b> <small>' + esc(q.id) + (q.tache ? ' · ' + esc(q.tache) : '') + ' · ' + esc(heureCourte(q.quand)) + '</small></div>' +
    '<div class="txt">' + esc(texte) + '</div><div class="gestes">' +
    (q.choix || []).map(c => '<button class="bouton" type="button" data-q="' + esc(q.id) + '" data-choix="' + esc(c.cle) + '">' + esc(c.libelle) + '</button>').join('') +
    (bot ? '<input type="text" data-q="' + esc(q.id) + '" maxlength="4000" placeholder="' + esc(tl((q.choix || []).length ? 'accueil.mur.ouTesMots' : 'accueil.mur.taReponse')) + '" aria-label="' + esc(tl('accueil.mur.reponseA', { id: q.id })) + '">' +
      '<button class="bouton" type="button" data-q="' + esc(q.id) + '" data-libre="1">' + esc(tl('accueil.mur.repondre')) + '</button>' : '') + '</div></li>';
}
function liConflit(c) {
  return '<li class="' + niveauDe(c) + '" title="' + esc(regleTxt(c.regle, c.type) + (c.bot ? ' · ' + tl('accueil.mur.botProbable', { bot: c.bot }) : '') + ' · id ' + c.id) + '"><b>' + esc(TYPES_CONFLIT[c.type] || c.type) + '</b>' + (c.test ? ' <small>(test)</small>' : '') +
    '<div><code>' + esc(c.chemin) + '</code></div><small>' + (c.bot ? esc(c.bot) + ' · ' : '') + esc(tl('accueil.cli.depuis', { heure: heureCourte(c.depuis) })) + '</small></li>';
}
function liValider(i) {
  const ok = triable(i);
  return '<li title="' + esc(i.texte) + '"><div class="txt">' + (numeroCarte(i) ? '<small>' + esc(numeroCarte(i)) + '</small> ' : '') + esc(i.texte.replace(i.id, '').trim()) + '</div>' +
    (ok ? '<div class="gestes"><button class="bouton" type="button" data-cle="' + esc(i.cle) + '" data-geste="valider">✓ ' + esc(tl('accueil.mur.valider')) + '</button><button class="bouton bouton-doux" type="button" data-cle="' + esc(i.cle) + '" data-geste="jeter">🗑️ ' + esc(tl('accueil.wl.jeter')) + '</button>' +
      (i.bot ? '<small>🔒 ' + esc(i.bot) + '</small>' : '') + '</div>' : '') + '</li>';
}
function liJournal(e) {
  return '<li' + (e.annulee_par ? ' class="annule"' : '') + ' title="' + esc((e.titre || '') + ' · ' + (e.appareil || '')) + '">' + esc(GESTE_TXT[e.action] || e.action) + ' · <b>' + esc(e.id || '') + '</b> ' +
    esc(e.titre || '') + ' <small>' + esc(heureCourte(e.le)) + '</small></li>';
}
const heureCourte = iso => { try { return new Date(iso).toLocaleString(LOC(), { timeZone: FUSEAU, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso || ''; } };
function rendreMur() {
  const m = $('mur'); if (!m || m.hidden) return;
  // Réponses en cours de frappe : gardées d'un rendu à l'autre ; on ne redessine pas sous le doigt.
  const saisies = {}; m.querySelectorAll('input[data-q]').forEach(x => { if (x.value) saisies[x.dataset.q] = x.value; });
  const focus = m.querySelector('input[data-q]:focus');
  if (focus) return;
  const n = comptesMur(), sec = s => m.querySelector('.mur-sec[data-sec="' + s + '"]');
  const remplir = (s, nombre, items, li, vide) => {
    const el = sec(s), b = el.querySelector('h3 .n');
    if (b) { b.textContent = nombre; b.classList.toggle('zero', !nombre); }
    const ul = el.querySelector('ul');
    ul.innerHTML = items.length ? items.slice(0, 40).map(li).join('') : '<li class="vide">' + vide + '</li>';
    ul.dataset.reste = Math.max(0, items.length - 40);
  };
  const qs = MUR.questions.slice().sort((a, c) => (c.id === MUR.vise) - (a.id === MUR.vise)); // la question visée par une bulle ❓ en tête
  remplir('questions', n.questions, qs, liQuestion, esc(tl('accueil.mur.aucuneQuestion')));
  const cf = conflitsAffiches().slice().sort((a, c) => ({ rouge: 0, avertissement: 1, jaune: 2 }[niveauDe(a)] - { rouge: 0, avertissement: 1, jaune: 2 }[niveauDe(c)]));
  remplir('conflits', n.conflits, cf, liConflit, esc(tl('accueil.mur.aucunConflit')));
  remplir('avalider', n.avalider, donneesWl && donneesWl.ok ? aValider() : [], liValider, donneesWl && !donneesWl.ok ? '⚠️ ' + esc(donneesWl.erreur || tl('accueil.wl.injoignable')) : esc(tl('accueil.mur.rienAValider')));
  remplir('journal', 0, MUR.journal, liJournal, esc(tl('accueil.mur.aucunGeste')));
  // Sommeil : état de chaque bot (même source que la scène), le rythme en tête de page.
  const ordre = { pris: 0, attente: 1, travaille: 2, repos: 3, absent: 4 }, bots = [...BOTS.values()].map(b => ({ b, s: statutDe(b.cle) })).sort((x, y) => (ordre[x.s.etat] ?? 9) - (ordre[y.s.etat] ?? 9));
  const dorment = bots.filter(x => x.s.etat === 'repos' || x.s.etat === 'absent').length;
  remplir('sommeil', dorment, bots, x => '<li class="' + x.s.etat + '" title="' + esc(x.b.nom + ' · ' + tl('accueil.mur.etat.' + x.s.etat)) + '">' +
    ({ travaille: '⚙️', attente: '⏳', repos: '💤', pris: '⚠️', absent: '·' })[x.s.etat] + ' ' + esc(x.b.nom) + '</li>', esc(tl('accueil.mur.aucunBot')));
  sec('sommeil').querySelector('h3 .n').title = tl('accueil.mur.dorment', { n: dorment, total: bots.length });
  const r = bureauEtat && bureauEtat.rythme, vit = r && SC && SC.hochement ? SC.hochement[r.mode || String(r.nom || '').toLowerCase()] : null;
  $('murRythme').innerHTML = r ? '<i style="background:' + esc(r.couleur || '#bbb') + '"></i>' + esc(tl('accueil.mur.rythme')) + ' <b>' + esc(typeof nomRythme === 'function' ? nomRythme(r) : r.nom) + '</b>' + (vit ? ' · ' + esc(tl('accueil.mur.hochement', { s: Langue.code === 'fr' ? String(vit).replace('.', ',') : String(vit) })) : '') +
    (r.note ? ' · ' + esc(r.note) : '') + (r.exceptions && r.exceptions.length ? ' · ' + esc(tl('accueil.mur.exceptions', { liste: r.exceptions.join(', ') })) : '') : esc(tl('accueil.rythme.libelle', { nom: '?' }));
  $('murRythme').title = $('murRythme').textContent + ' ' + tl('accueil.mur.rythmeTitre');
  for (const [q, v] of Object.entries(saisies)) { const x = m.querySelector('input[data-q="' + q + '"]'); if (x) x.value = v; }
  brancherMur(m);
  ajusterMur(m);
}
// Aucune barre de défilement : chaque liste perd ses derniers items jusqu'à tenir, et le compte des retirés s'affiche « +N ».
function ajusterMur(m) {
  m.querySelectorAll('.mur-sec').forEach(s => {
    const ul = s.querySelector('ul'), p = s.querySelector('.mur-plus');
    let caches = +ul.dataset.reste || 0;
    const lis = [...ul.children].filter(li => !li.classList.contains('vide'));
    p.hidden = false; p.textContent = '+0';
    while (lis.length > 1 && ul.scrollHeight > ul.clientHeight + 1) { const li = lis.pop(); if (li.classList.contains('vise')) { lis.unshift(li); continue; } li.remove(); caches++; }
    if (caches) p.textContent = tl('accueil.mur.plus', { n: caches }); else p.hidden = true;
  });
}
function brancherMur(m) {
  m.querySelectorAll('[data-choix]').forEach(x => x.onclick = () => repondreQuestion(x.dataset.q, { choix: x.dataset.choix }));
  m.querySelectorAll('[data-libre]').forEach(x => x.onclick = () => {
    const t = m.querySelector('input[data-q="' + x.dataset.q + '"]'), v = t ? t.value.trim() : '';
    if (!v) { toast(tl('accueil.mur.reponseVide'), 3000); if (t) t.focus(); return; }
    repondreQuestion(x.dataset.q, { texte: v });
  });
  m.querySelectorAll('input[data-q]').forEach(x => { x.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const b = m.querySelector('[data-libre][data-q="' + x.dataset.q + '"]'); if (b) b.click(); } }; x.onblur = () => setTimeout(majMur, 0); });
  m.querySelectorAll('[data-geste]').forEach(x => x.onclick = () => {
    const i = aValider().find(y => y.cle === x.dataset.cle); if (!i) return;
    x.disabled = true; envoyerGeste(i, x.dataset.geste); // même geste que le tiroir : POST /api/wishlist/geste, écrit dans taches.db
  });
}
async function repondreQuestion(id, corps) {
  $('mur').querySelectorAll('[data-q="' + id + '"]').forEach(x => { x.disabled = true; });
  try {
    const r = await api('/api/questions/' + encodeURIComponent(id) + '/repondre', corps);
    toast('✅ ' + id + ' : ' + r.phrase, 5000);
    const x = $('mur').querySelector('input[data-q="' + id + '"]'); if (x) x.value = '';
    if (MUR.vise === id) MUR.vise = '';
    await majQuestions(); majBureau(); chargerWishlist(true).catch(() => {});
  } catch (e) { $('mur').querySelectorAll('[data-q="' + id + '"]').forEach(x => { x.disabled = false; }); toast('⚠️ ' + e.message, 5000); }
}
majQuestions();
setInterval(() => { if (document.visibilityState === 'visible') { majQuestions(); if (MUR.ouvert) majJournal(); } }, 30000);

// ---------- « ＋ Ajouter un souhait » (tiroir de la wishlist, t229e6e51d0, 22 nov. 2026) ----------
// Même carte que la règle du souhait (dans le classeur : classeur.js chercher souhait) : on écrit l'idée, puis la carte la montre (idée, bot, projet) avec
// ✨ Wish, ⚡ Wish urgent, ✏️ Corriger (retour au texte) et Pas une tâche (rien n'est écrit). Seuls ✨ et ⚡ écrivent : POST /api/souhait,
// qui passe par Genie (jamais ajouter) ; l'horloge de Genie envoie ensuite la tâche au bot. La réponse de Genie s'affiche en une phrase.
const SOUHAIT = { vue: 'edition', idee: '', details: '', projet: '', pour: '', envoi: false, msg: '', erreur: false, projets: null };
function cleBase(k) { return String(k || '').replace(/_/g, '-'); } // clé de la scène (mon_bot) -> clé de la base (mon-bot)
async function ouvrirCarteSouhait() {
  Object.assign(SOUHAIT, { vue: 'edition', msg: '', erreur: false, envoi: false });
  if (!SOUHAIT.projets) { try { SOUHAIT.projets = ((await api('/api/taches/projets')).projets || []).map(p => p.projet); } catch (e) { SOUHAIT.projets = null; } }
  rendreCarteSouhait();
}
function fermerCarteSouhait() { const c = $('carteSouhait'); if (c) c.remove(); const b = $('ajouterSouhait'); if (b) b.focus(); }
function lireChampsSouhait() {
  const v = id => ($(id) ? $(id).value : '');
  if ($('souhaitIdee')) Object.assign(SOUHAIT, { idee: v('souhaitIdee').trim(), details: v('souhaitDetails').trim(), projet: v('souhaitProjet'), pour: v('souhaitPour') });
}
function rendreCarteSouhait() {
  let c = $('carteSouhait');
  if (!c) { c = document.createElement('div'); c.id = 'carteSouhait'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true'); c.setAttribute('aria-labelledby', 'carteSouhaitTitre'); document.body.appendChild(c); }
  const projets = SOUHAIT.projets || [], projet = projets.includes(SOUHAIT.projet) ? SOUHAIT.projet : projets[0];
  const nomDe = k => { const b = [...BOTS.values()].find(x => cleBase(x.cle) === k); return b ? b.nom : k; };
  const msg = SOUHAIT.msg ? '<p class="msg-etat' + (SOUHAIT.erreur ? ' erreur' : '') + '" role="status">' + esc(SOUHAIT.msg) + '</p>' : '';
  if (SOUHAIT.vue === 'edition') {
    const bots = '<option value="">' + esc(tl('accueil.souhait.genieDemandera')) + '</option>' + [...BOTS.values()].map(b => '<option value="' + esc(cleBase(b.cle)) + '"' + (cleBase(b.cle) === SOUHAIT.pour ? ' selected' : '') + '>' + esc(b.nom) + '</option>').join('');
    c.innerHTML = '<h3 id="carteSouhaitTitre">' + esc(tl('accueil.page.ajouterSouhait')) + '</h3><form id="formSouhait" class="demande" autocomplete="off">' +
      '<label>' + esc(tl('accueil.souhait.idee')) + '<input id="souhaitIdee" maxlength="20000" required placeholder="' + esc(tl('accueil.souhait.ideePh')) + '" value="' + esc(SOUHAIT.idee) + '"></label>' +
      '<label>' + esc(tl('accueil.souhait.details')) + '<textarea id="souhaitDetails" rows="3" placeholder="' + esc(tl('accueil.souhait.detailsPh')) + '">' + esc(SOUHAIT.details) + '</textarea></label>' +
      '<div class="ligne"><label>' + esc(tl('accueil.regles.projet')) + '<select id="souhaitProjet">' + projets.map(p => '<option' + (p === projet ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</select></label>' +
      '<label>' + esc(tl('accueil.demande.pour')) + '<select id="souhaitPour">' + bots + '</select></label></div>' +
      '<div class="actions"><button class="bouton" type="submit">' + esc(tl('accueil.souhait.voirCarte')) + '</button><button class="bouton" type="button" data-s="fermer">' + esc(tl('accueil.fermer')) + '</button></div></form>' + msg;
    $('formSouhait').onsubmit = e => { e.preventDefault(); lireChampsSouhait(); if (!SOUHAIT.idee) { SOUHAIT.msg = tl('accueil.souhait.ideeVide'); SOUHAIT.erreur = true; return rendreCarteSouhait(); } Object.assign(SOUHAIT, { vue: 'carte', msg: '', erreur: false }); rendreCarteSouhait(); };
    setTimeout(() => { const i = $('souhaitIdee'); if (i) i.focus(); }, 0);
  } else {
    const fait = SOUHAIT.vue === 'fait';
    c.innerHTML = '<h3 id="carteSouhaitTitre">' + (fait ? '🧞 ' + esc(tl('accueil.souhait.reponseGenie')) : esc(tl('accueil.souhait.taCarte'))) + '</h3>' +
      '<div class="carte-souhait-corps"><p class="idee">' + esc(SOUHAIT.idee) + '</p>' + (SOUHAIT.details ? '<p class="mention">' + esc(SOUHAIT.details) + '</p>' : '') +
      '<p class="mention">' + esc(tl('accueil.souhait.pour')) + ' <b>' + esc(SOUHAIT.pour ? nomDe(SOUHAIT.pour) : tl('accueil.souhait.genieDemandera')) + '</b> · ' + esc(tl('accueil.souhait.projet')) + ' <b>' + esc(SOUHAIT.projet || projet) + '</b></p></div>' + msg +
      (fait ? '<div class="actions"><button class="bouton" type="button" data-s="nouveau">＋ ' + esc(tl('accueil.souhait.autre')) + '</button><button class="bouton" type="button" data-s="fermer">' + esc(tl('accueil.fermer')) + '</button></div>'
        : '<div class="actions">' +
          '<button class="bouton" type="button" data-s="wish"' + (SOUHAIT.envoi ? ' disabled' : '') + '>✨ Wish</button>' +
          '<button class="bouton" type="button" data-s="urgent"' + (SOUHAIT.envoi ? ' disabled' : '') + '>⚡ ' + esc(tl('accueil.souhait.urgent')) + '</button>' +
          '<button class="bouton" type="button" data-s="corriger"' + (SOUHAIT.envoi ? ' disabled' : '') + '>✏️ ' + esc(tl('accueil.souhait.corriger')) + '</button>' +
          '<button class="bouton" type="button" data-s="pas"' + (SOUHAIT.envoi ? ' disabled' : '') + '>' + esc(tl('accueil.souhait.pas')) + '</button></div>');
  }
  c.querySelectorAll('[data-s]').forEach(b => b.onclick = () => gesteSouhait(b.dataset.s));
  poserX(c, fermerCarteSouhait);
  c.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); fermerCarteSouhait(); } };
}
async function gesteSouhait(g) {
  if (g === 'fermer') return fermerCarteSouhait();
  if (g === 'corriger') { Object.assign(SOUHAIT, { vue: 'edition', msg: '', erreur: false }); return rendreCarteSouhait(); }
  if (g === 'pas') { Object.assign(SOUHAIT, { idee: '', details: '' }); toast(tl('accueil.souhait.pasToast')); return fermerCarteSouhait(); }
  if (g === 'nouveau') { Object.assign(SOUHAIT, { vue: 'edition', idee: '', details: '', msg: '', erreur: false }); return rendreCarteSouhait(); }
  if (g !== 'wish' && g !== 'urgent') return;
  Object.assign(SOUHAIT, { envoi: true, msg: tl('accueil.souhait.reflechit'), erreur: false }); rendreCarteSouhait();
  try {
    const r = await api('/api/souhait', { geste: g, idee: SOUHAIT.idee, details: SOUHAIT.details, projet: SOUHAIT.projet || (SOUHAIT.projets || [])[0], pour: SOUHAIT.pour });
    const res = r.resultat || {}, quoi = tl(['nouvelle', 'fusionnee', 'ajoutee', 'question'].includes(res.resultat) ? 'accueil.souhait.res.' + res.resultat : 'accueil.souhait.res.fait');
    Object.assign(SOUHAIT, { vue: 'fait', envoi: false, erreur: false, msg: (g === 'urgent' ? '⚡ ' + tl('accueil.demande.urgent') + ' · ' : '') + quoi });
    toast('🧞 ' + quoi);
    if (typeof chargerWishlist === 'function') chargerWishlist(true).then(() => { if (typeof majCompteWl === 'function') majCompteWl(); }).catch(() => {});
  } catch (e) { Object.assign(SOUHAIT, { envoi: false, msg: '⚠️ ' + e.message, erreur: true }); }
  rendreCarteSouhait();
}
if ($('ajouterSouhait')) $('ajouterSouhait').onclick = () => { if (!$('ajouterSouhait').disabled) ouvrirCarteSouhait(); };

// ---------- Langue de l'interface (noyau/langue) : tout ce qui est construit en JS se redessine au changement ----------
// Le sélecteur 🌐 EN | FR est en haut à droite (index.html #choixLangue) ; le choix est commun à tous les outils (noyau/langue/choix.json).
Langue.surChangement(() => {
  document.title = outilCourant ? NOMS[outilCourant] + ' · ' + tl('accueil.page.titre') : tl('accueil.page.titre');
  try { dessinerMonde(); } catch (e) { console.error(e); } // étiquettes des postes, zones, objets et menus (bureau.js, scene.js)
  nommerColonnes(); majAideTri(); horloge(); majGardeEcran(); majPastilles(); majVoyants();
  if (!$('archivesWl').hidden) montrerArchives(true); else $('voirArchives').textContent = '🗄️ ' + tl('accueil.page.tiroir.archives');
  rendreBureau(); rendreWishlist(); majMur();
  if (!$('bulle').hidden && $('bulle').dataset.bot) bulleBot($('bulle').dataset.bot, 'force'); else if (!$('bulle').hidden) fermerBulle();
  if ($('carteSouhait')) rendreCarteSouhait();
  if (!$('contenuTiroir').hidden && tiroirCourant) { if (tiroirCourant === 'regles') ouvrirRegles(); else if (tiroirCourant === 'personnages') ouvrirPersonnages(); else ouvrirTiroir(tiroirCourant, ''); }
  if (!$('arbre').hidden) ouvrirArbre(true);
});