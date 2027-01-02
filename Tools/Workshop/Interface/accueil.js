// Accueil du Workshop : grand bureau pannable et zoomable (bureau.js), mode application, Classeur, statuts live, tiroir Wishlist. (rechargement tablettes 23 nov. 2026 : Babillard sur le mur, page unique #mur)
// Utilise workshop.js du noyau ($, esc, toast, api, memLire, memEcrire).
'use strict';
const HOTE = location.hostname;
const SUR_PC = HOTE === '127.0.0.1' || HOTE === 'localhost' || HOTE === '[::1]';
// Outils qui ne marchent pas à travers le relais : ouverts en direct sur le PC seulement (rempli après vérification).
const CASSE_RELAIS = {};
const texteAccueil = (fr, en) => LOC() === 'fr-CA' ? fr : en;
// Les clés et les textes saisis ne doivent pas subir les renommages du décor (scene.js).
const brutAccueil = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function dateActivite(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(+d) ? '' : d.toLocaleString(LOC(), { dateStyle: 'medium', timeStyle: 'short' });
}
function nomAgent(cle) {
  if (!cle) return '';
  return BOTS.get(cle)?.nom || [...BOTS.values()].find(b => cleBase(b.cle) === cle)?.nom || cle;
}
function destination(cle) {
  return cle ? texteAccueil('Réservé à ', 'Reserved for ') + nomAgent(cle) : texteAccueil('File partagée', 'Shared queue');
}
function optionsAgents(cle) {
  return '<option value="">' + destination('') + '</option>' + [...BOTS.values()].map(b => {
    const k = cleBase(b.cle);
    return '<option value="' + brutAccueil(k) + '"' + (k === cle ? ' selected' : '') + '>' + brutAccueil(destination(k)) + '</option>';
  }).join('');
}
// Même contenu réessayé après une coupure = même reçu. Un succès ou un changement de contenu ouvre une nouvelle tentative.
function avecDemandeId(formulaire, corps) {
  const contenu = JSON.stringify(corps);
  if (formulaire.tentative?.contenu !== contenu) {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    formulaire.tentative = { contenu, id };
  }
  return { ...corps, demandeId: formulaire.tentative.id };
}
function erreurEnvoi(e) {
  if (/tâche a changé|a bougé depuis ce geste/i.test(e.message)) return texteAccueil('Cette tâche a changé.', 'This task has changed.');
  if (LOC() !== 'fr-CA' && /attend sa validation/i.test(e.message)) return 'A review is pending. Approve the delivery in the associated tool.';
  if (/--[a-z]|ENOENT|[A-Z]:[\\/]/i.test(e.message)) return texteAccueil('Vérifie le projet, le destinataire et le texte de la demande.', 'Check the project, recipient and request text.');
  if (e instanceof TypeError || /^HTTP 5/.test(e.message)) return texteAccueil('Envoi non confirmé. Réessaie sans modifier la demande.', 'Delivery unconfirmed. Retry without editing the request.');
  return e.message;
}
// Le Babillard n'est plus un iframe : outil 'babillard' (menus, zones) et action 'babillard' (liège du mur) ouvrent la page unique #mur.
const NOMS = { fabrication: 'Fabrication', catalogue: 'Catalogue', soulforge: 'SoulForge', crazythreads: 'Crazy Threads', perfectmotion: 'Perfect Motion', voiceforge: 'Voice Forge', jukebox: 'Jukebox' };

// ---------- Bureau : clics, clavier, gestes (pincer / molette : bureau.js) ----------
function actionMonde(el) {
  if (monde.contains(el)) el.focus({ preventScroll: true });
  el.classList.remove('boing'); void el.getBoundingClientRect(); el.classList.add('boing');
  setTimeout(() => el.classList.remove('boing'), 600);
  if (el.dataset.outil) return ouvrirOutil(el.dataset.outil);
  if (el.dataset.local) return ouvrirLocal(el.dataset.local);
  if (el.dataset.bot) return bulleBot(el.dataset.bot);
  const a = el.dataset.action;
  if (a === 'wishlist') ouvrirWishlist(true);
  else if (a === 'classeur') ouvrirClasseur(true);
  else if (a === 'vue') vueEnsemble();
  else if (a === 'aide') aide();
  else if (a === 'recettes') ouvrirRecettes();
  else if (a === 'launcher-outils') window.GrokExperience?.context();
  else if (a === 'outils-suite') ouvrirOutilsSuite();
  else if (a === 'launcher-reglages') window.GrokExperience?.settings();
  else if (a === 'rythme') ouvrirCadran(); // cadran de la scène (scene.js)
  else if (a === 'question') ouvrirQuestion(el.dataset.question); // bulle ❓ d'un bot (scene.js)
  else if (a === 'validation') ouvrirValidations(el.dataset.vbot); // sceau ✔ d'un bot (scene.js)
  else if (a === 'compte-rendu') ouvrirCompteScene(el); // bulle sous la tête (scene.js)
  else if (a === 'jukebox' && window.MUSIQUE) MUSIQUE.ouvrirPanneau(); // jukebox du bureau (scene.js, musique.js)
  else if (a === 'babillard') ouvrirMur(); // liège sur le mur de la scène (scene.js) : page unique du Babillard
}
document.addEventListener('keydown', e => {
  if (e.target.closest?.('dialog[open]')) return;
  if (outilCourant) { if (e.key === 'Escape' && !e.defaultPrevented) retourWorkshop(); return; } // l'outil garde ses gestes
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
  if (e.key !== 'Escape' && document.activeElement.closest('input,textarea,select,#wishlist.ouvert,.panneau,#bulle,#mur,#classeur,#carteSouhait')) return;
  const pas = 120;
  if (e.key === 'Escape') { if (fenetreDuDessus()) fermerFenetreDuDessus(); else ouvrirWishlist(false); }
  else if ((e.key === 'Enter' || e.key === ' ') && document.activeElement.closest && document.activeElement.closest('[data-outil],[data-local],[data-action],[data-bot]') && document.activeElement.closest('#monde')) {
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
async function ouvrirRecettes() {
  ouvrirBulle('<h3>🔄 ' + esc(tl('accueil.lien.recettes')) + '</h3><div id="recettes" aria-live="polite">…</div>');
  const panel = $('recettes');
  try {
    const { recettes } = await api('/api/recettes');
    const date = new Intl.DateTimeFormat(document.documentElement.lang || 'en', { dateStyle: 'medium' });
    panel.innerHTML = recettes.sort((a,b) => a.prochaine.localeCompare(b.prochaine)).map(r => {
      const status = r.etat === 'jetee' ? esc(tl('accueil.recettes.suspendue', { id: r.tache })) : r.tache
        ? '<button class="bouton" data-task="' + esc(r.tache) + '">' + esc(tl('accueil.recettes.tache', { id: r.tache })) + '</button>'
        : esc(tl('accueil.recettes.date', { date: date.format(new Date(r.prochaine)) }));
      return '<article><strong>' + esc(r.id) + ' · ' + esc(r.version) + '</strong><div>' +
        esc(tl('accueil.recettes.credit', { nom: r.auteur })) + ' · ' + esc(r.projet) + '</div>' + status + '</article>';
    }).join('') || esc(tl('accueil.recettes.vide'));
    panel.onclick = e => {
      const task = e.target.closest('[data-task]');
      if (!task) return;
      fermerBulle();
      $('rechercheWl').value = task.dataset.task;
      montrerArchives(false);
      ouvrirWishlist(true);
    };
  } catch (e) { panel.textContent = e.message; }
}

function blocTutoAgents() {
  const url = location.origin + '/agents';
  const phrase = texteAccueil(
    'Lis ' + url + ', inscris-toi si nécessaire, puis consulte la file. Indique les numéros visibles et attends mon accord avant de prendre une tâche.',
    'Read ' + url + ', register if necessary, then check the queue. Report the visible task IDs and wait for my approval before claiming a task.');
  return '<div class="aide-agents"><p><b>' + texteAccueil('Tester la connexion', 'Test the connection') + '</b> · <a href="/agents" target="_blank" rel="noopener">/agents</a></p>' +
    '<p>' + texteAccueil('Inscrire un assistant lui donne un accès. Pour vérifier qu’il consulte la file, envoie-lui ce message et compare sa réponse à la Wishlist.',
      'Registration gives an assistant access. To check whether it reads the queue, send it this message and compare its reply with the Wishlist.') + '</p>' +
    '<code tabindex="0">' + brutAccueil(phrase) + '</code> <button type="button" class="b bouton" data-copier>' + texteAccueil('Copier', 'Copy') +
    '</button><div role="status"></div></div>';
}
async function copierAide(b) {
  const code = b.previousElementSibling, statut = b.nextElementSibling;
  b.disabled = true;
  try {
    await navigator.clipboard.writeText(code.textContent);
    statut.textContent = texteAccueil('Copié !', 'Copied!');
  } catch {
    code.focus();
    const plage = document.createRange(); plage.selectNodeContents(code);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(plage);
    statut.textContent = texteAccueil('Copie automatique impossible. Copie le texte sélectionné avec le menu ou Ctrl/Cmd+C.',
      'Automatic copy failed. Copy the selected text using the menu or Ctrl/Cmd+C.');
  } finally { b.disabled = false; }
}
function porteeRythme() {
  return texteAccueil('La pause laisse passer les urgences du propriétaire. Le cadenas limite les dépôts des agents. Les demandes du propriétaire et le travail en cours peuvent continuer.',
    'Pause allows urgent owner requests. The lock limits submissions by agents. Owner requests and work in progress can continue.');
}
function aide() {
  const contacts = [...BOTS.values()].map(b => ({ nom: b.nom, date: dateActivite(statutDe(b.cle).contact) })).filter(b => b.date);
  const lignes = [
    $('monde') && texteAccueil('Glisse pour déplacer le bureau. Zoome avec la molette ou deux doigts. La touche 0 rétablit la vue d’ensemble.',
      'Drag to move around the office. Zoom with the wheel or two fingers. Press 0 to reset the view.'),
    $('ajouterSouhait') && texteAccueil('Dans la Wishlist, ajoute un souhait à la file partagée ou réserve-le à un assistant. Ouvre sa fiche pour relire le rendu.',
      'Add a wish to the shared queue or reserve it for an assistant in the Wishlist. Open the task to review the delivery.'),
    document.querySelector('[data-action="babillard"]') && texteAccueil('Sur le Babillard, fais défiler les questions pour répondre à chacune.',
      'On the bulletin board, scroll through the questions to answer each one.'),
    document.querySelector('[data-action="rythme"]') && porteeRythme()
  ];
  ouvrirBulle('<h3>❔ ' + esc(tl('accueil.aide.titre')) + '</h3><ul>' + lignes.filter(Boolean).map(t => '<li>' + t + '</li>').join('') +
    '</ul>' + (contacts.length ? '<b>' + texteAccueil('Derniers contacts', 'Last contacts') + '</b><ul>' +
      contacts.map(b => '<li>' + brutAccueil(b.nom + ' · ' + b.date) + '</li>').join('') + '</ul>' :
      '<p>' + texteAccueil('Aucun contact d’assistant enregistré.', 'No assistant contact recorded.') + '</p>') +
    blocTutoAgents() + '<div class="actions"><button class="bouton" data-fermer>' + esc(tl('accueil.fermer')) + '</button></div>');
  const b = $('bulle').querySelector('[data-copier]');
  b.onclick = () => copierAide(b);
  $('bulle').querySelector('[data-fermer]').onclick = fermerBulle;
}
function presenceAgent(s) {
  const contact = dateActivite(s.contact);
  const info = contact ? texteAccueil('Dernier contact le ', 'Last contact on ') + contact : texteAccueil('Aucun contact enregistré', 'No recorded contact');
  const passes = (s.passes || []).map(p => {
    const debut = dateActivite(p.debut), fin = dateActivite(p.bail);
    const duree = Math.round((new Date(p.bail) - new Date(p.debut)) / 60000);
    return '<li>' + brutAccueil([p.tache, debut && texteAccueil('depuis ', 'since ') + debut,
      fin && texteAccueil('échéance ', 'expires ') + fin, duree > 0 && duree + ' min'].filter(Boolean).join(' · ')) + '</li>';
  }).join('');
  return '<p class="presence-agent">' + brutAccueil(info) +
    (s.inactif ? '<br>' + texteAccueil('Aucun contact depuis au moins 15 min. L’avancement reste à vérifier.', 'No contact for at least 15 min. Progress is unconfirmed.') : '') +
    '</p>' + (passes ? '<b>' + texteAccueil('Réservations', 'Reservations') + '</b><ul>' + passes + '</ul>' : '');
}
// ---------- Classeur (panneau ouvert par le meuble du spécialiste des archives) ----------
function ouvrirClasseur(oui) {
  const c = $('classeur');
  oui = oui === undefined ? c.hidden : oui;
  afficherPanneau(c, oui, $('fermerClasseur'));
}
$('fermerClasseur').onclick = () => ouvrirClasseur(false);

// ---------- Mode application : chaque outil s'affiche DANS l'accueil (un iframe par outil, gardé vivant) ----------
// Tout passe par le relais /outil/<id>/ (même origine). Adresse : #outil/<id> ; retour du navigateur = retour au Workshop.
const ICONES = { fabrication: '🖨️', catalogue: '🗂️', soulforge: '🔥', crazythreads: '🧵', perfectmotion: '🎬', voiceforge: '🎙️', jukebox: '🎵' };
const pcLabel = () => LOC() === 'fr-CA' ? 'PC seulement' : 'PC only';
const pcNotice = () => LOC() === 'fr-CA' ? 'Cet outil fonctionne sur le PC du studio. Ouvre-le depuis le Launcher sur ce PC.' : 'This tool runs on the studio PC. Open it from the Launcher on that computer.';
const browserRooms={'perfect-motion':'perfectmotion',auditions:'auditions',casting:'casting',library:'library','living-catalogue':'livingcatalogue','story-room':'storyroom'};
const outilsWorkshop = window.POSTES.zones.find(z => z.id === 'outils')?.liens || [];
// Only a loopback page can ask the desktop launcher to open a native window.
// A LAN browser uses the mounted module, including for direct bookmarks.
for (const link of outilsWorkshop) {
  if (!SUR_PC && browserRooms[link.local]) {
    link.outil = browserRooms[link.local];
    delete link.local;
  } else if (!SUR_PC && link.local) {
    link.etiquette += ' · ' + pcLabel();
  }
  if (link.outil && !NOMS[link.outil]) {
    NOMS[link.outil] = link.etiquette;
    ICONES[link.outil] = link.icone;
  }
}
const cadres = new Map(); // id -> { id, box, f, chargements }
let outilCourant = null;
window.GrokExperience?.configure({
  context:'Tools',
  onClose: () => appliquerMouvement(),
  quitFrame(frame){
    for(const [id,entry] of cadres)if(entry.f===frame)return fermerOutil(id);
  },
  quit(){
    if(outilCourant)return fermerOutil(outilCourant);
    window.close();
    if(history.length>1)history.back();else location.replace('about:blank');
  },
  blocked:()=>!!outilCourant || !!fenetreDuDessus() || wl.classList.contains('ouvert') || location.hash==='#mur',
  actions:()=>outilsWorkshop
    .filter(link=>link.outil || link.local)
    .map(link=>({label:link.etiquette,run:()=>link.local?ouvrirLocal(link.local):ouvrirOutil(link.outil)})),
  controls:panel=>rendreReglagesDossiers(panel),
  music:window.MUSIQUE && {get:()=>MUSIQUE.etat.volume,set:value=>MUSIQUE.setVolume(value)}
});
function rendreReglagesDossiers(panel) {
  const fr = () => (window.Langue ? window.Langue.code === 'fr' : document.documentElement.lang.startsWith('fr'));
  const details = document.createElement('details');
  details.className = 'folders-box';
  const sum = document.createElement('summary');
  sum.textContent = fr() ? 'Dossiers du Workshop' : 'Workshop folders';
  const note = document.createElement('p');
  note.className = 'folder-note';
  const list = document.createElement('div');
  const msg = document.createElement('p');
  msg.className = 'folder-msg';
  details.append(sum, note, list, msg);
  panel.append(details);
  const badgeText = src => src === 'personnalise' ? (fr() ? 'Personnalisé' : 'Custom') : src === 'launcher' ? (fr() ? 'Défaut Launcher' : 'Launcher default') : (fr() ? 'Défaut local' : 'Local default');
  const draw = data => {
    if (!data || !Array.isArray(data.dossiers)) return;
    note.textContent = data.mode === 'launcher'
      ? (fr() ? 'Hérités du Launcher par défaut. Tu peux personnaliser chaque dossier pour le Workshop.' : 'Inherited from the Launcher by default. You can override any folder for Workshop.')
      : (fr() ? 'Mode autonome : dossiers locaux par défaut. Tu peux les rediriger ici.' : 'Standalone mode: local default folders. You can point them anywhere here.');
    list.replaceChildren();
    for (const d of data.dossiers) {
      const row = document.createElement('div'); row.className = 'folder-row';
      const head = document.createElement('div'); head.className = 'folder-head';
      const name = document.createElement('strong'); name.textContent = d.key;
      const badge = document.createElement('span');
      badge.className = 'folder-badge' + (d.source === 'personnalise' ? ' custom' : '');
      badge.textContent = badgeText(d.source);
      head.append(name, badge);
      const input = document.createElement('input');
      input.className = 'folder-input'; input.type = 'text'; input.value = d.path || ''; input.setAttribute('aria-label', d.key);
      const btns = document.createElement('div'); btns.className = 'folder-btns';
      const post = async body => {
        msg.textContent = '';
        try {
          const r = await fetch('/api/dossiers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const res = await r.json();
          if (!r.ok || !res.ok) throw new Error(res.erreur || 'Erreur');
          draw(res);
        } catch (e) { msg.textContent = e.message; }
      };
      const bSave = document.createElement('button'); bSave.type = 'button'; bSave.textContent = fr() ? 'Appliquer' : 'Apply';
      bSave.onclick = () => post({ action: 'definir', key: d.key, path: input.value.trim() });
      const bPick = document.createElement('button'); bPick.type = 'button'; bPick.textContent = fr() ? 'Choisir…' : 'Browse…';
      bPick.onclick = () => post({ action: 'choisir', key: d.key });
      btns.append(bPick, bSave);
      if (d.source === 'personnalise') {
        const bReset = document.createElement('button'); bReset.type = 'button'; bReset.textContent = fr() ? 'Par défaut' : 'Reset';
        bReset.onclick = () => post({ action: 'reinitialiser', key: d.key });
        btns.append(bReset);
      }
      row.append(head, input, btns);
      list.append(row);
    }
  };
  let loaded = false;
  const load = () => {
    if (loaded) return; loaded = true;
    fetch('/api/dossiers', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => { if (d && d.ok) draw(d); else msg.textContent = fr() ? 'Réglages disponibles sur le PC local.' : 'Folder settings are available on the local PC.'; }).catch(() => {});
  };
  details.addEventListener('toggle', () => { if (details.open) load(); });
  if (window._ouvrirDossiersReglages) { window._ouvrirDossiersReglages = false; details.open = true; load(); }
}
function ouvrirOutilsSuite() {
  const fr = window.Langue ? window.Langue.code === 'fr' : document.documentElement.lang.startsWith('fr');
  let dlg = document.getElementById('dialogueOutilsSuite');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dialogueOutilsSuite';
    dlg.style.cssText = 'max-width:520px;width:92vw;padding:24px;border:1px solid #435052;border-top:3px solid #edc383;border-radius:12px;background:#131c20;color:#eff5ef;font:15px/1.5 system-ui;box-shadow:0 22px 85px #0008';
    document.body.append(dlg);
  }
  const installed = (outilsWorkshop || []).filter(l => l.outil || l.local);
  const urlSuite = fr ? 'https://prophetieproduction.com/fr/engine/' : 'https://prophetieproduction.com/en/engine/';
  const titre = fr ? 'Suite Prophecy Engine' : 'Prophecy Engine Suite';
  const intro = installed.length
    ? (fr ? 'Outils disponibles dans cette installation :' : 'Tools available in this installation:')
    : (fr ? 'Workshop tourne ici en mode autonome : base locale SQLite, zéro nuage, zéro compte requis.' : 'Workshop is running standalone here: local SQLite database, zero cloud, no account required.');
  const suiteDesc = fr
    ? 'Le Launcher Prophecy Engine rassemble toute la suite (Workshop, Project Manager et les outils de studio), définit tes dossiers par défaut pour tout le groupe (Catalog, Sources, Productions, Databases) et gère les mises à jour automatiques.'
    : 'The Prophecy Engine Launcher brings together the full tool suite (Workshop, Project Manager, and studio tools), sets shared default folders for the whole group (Catalog, Sources, Productions, Databases), and handles automatic updates.';
  const listHtml = installed.length
    ? '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 16px">' + installed.map((l, i) => '<button type="button" data-suite-idx="' + i + '" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5e62;background:#1b282d;color:#eff5ef;cursor:pointer;font-weight:600">' + esc((l.icone || '🧰') + ' ' + l.etiquette) + '</button>').join('') + '</div>'
    : '';
  dlg.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h2 style="margin:0;font-size:20px;color:#edc383">🧰 ' + esc(titre) + '</h2><button type="button" data-fermer-suite style="background:none;border:none;color:#9eb3b8;font-size:20px;cursor:pointer" aria-label="Fermer">✕</button></div>' +
    '<p style="margin:6px 0 10px;color:#d6e4e0">' + esc(intro) + '</p>' + listHtml +
    '<div style="padding:14px;border-radius:10px;background:#0d1519;border:1px solid #2b3a3d;margin:12px 0">' +
    '<strong style="display:block;margin-bottom:6px;color:#eff5ef">' + esc(fr ? 'Envie de la suite complète ?' : 'Want the full suite?') + '</strong>' +
    '<p style="margin:0 0 12px;font-size:14px;color:#a9bec2">' + esc(suiteDesc) + '</p>' +
    '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
    '<a href="' + urlSuite + '" target="_blank" rel="noopener" style="display:inline-block;padding:8px 14px;border-radius:8px;background:#edc383;color:#131c20;text-decoration:none;font-weight:700">' + esc(fr ? 'Découvrir Prophecy Engine ↗' : 'Explore Prophecy Engine ↗') + '</a>' +
    '<button type="button" data-ouvrir-dossiers style="padding:8px 14px;border-radius:8px;border:1px solid #4a5e62;background:#1b282d;color:#eff5ef;cursor:pointer;font-weight:600">' + esc(fr ? 'Réglages des dossiers' : 'Folder settings') + '</button>' +
    '</div></div>';
  dlg.querySelector('[data-fermer-suite]').onclick = () => dlg.close();
  dlg.querySelector('[data-ouvrir-dossiers]').onclick = () => { dlg.close(); window._ouvrirDossiersReglages = true; window.GrokExperience?.settings(); };
  dlg.querySelectorAll('[data-suite-idx]').forEach(b => {
    const link = installed[Number(b.dataset.suiteIdx)];
    b.onclick = () => { dlg.close(); if (link.local) ouvrirLocal(link.local); else ouvrirOutil(link.outil); };
  });
  if (!dlg.open) dlg.showModal();
}
// Offline views (Casting, Library…) open as their own window on this computer, like from the launcher.
async function ouvrirLocal(id) {
  const unavailable = LOC() === 'fr-CA' ? "Ouverture impossible. Vérifie que l’outil est installé dans le Launcher du PC du studio." : "Unable to open this tool. Check that it is installed in the Launcher on the studio PC.";
  if (!SUR_PC) {
    if (browserRooms[id]) return ouvrirOutil(browserRooms[id]);
    return toast(pcNotice(), 6000);
  }
  try {
    const r = await fetch('/api/local/' + encodeURIComponent(id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) toast(r.status === 403 ? pcNotice() : unavailable, 6000);
  } catch { toast(unavailable, 6000); }
}
function ouvrirOutil(id) { if (id === 'babillard') return ouvrirMur(); allerOutil(id, true); }
function allerOutil(id, depuisWorkshop) {
  if (id === 'babillard') return ouvrirMur();
  if (!NOMS[id]) return;
  const st = history.state || {};
  if (!outilCourant && depuisWorkshop) history.pushState({ outil: id, entre: true }, '', '#outil/' + id);
  else history.replaceState({ outil: id, entre: !!st.entre }, '', '#outil/' + id);
  afficher(id);
}
// Comme craft-host, garder le document ouvert et suspendre ses écoutes de travail.
function pauseEcoutes(frame) {
  const doc = frame?.contentDocument;
  if (!doc) return;
  try { frame.contentWindow.pauseCraft?.(); } catch (e) { console.warn('pauseCraft', e); }
  doc.querySelectorAll('audio,video').forEach(media => { if (!media.paused) media.pause(); });
  doc.querySelectorAll('iframe').forEach(pauseEcoutes);
}
const themeOutil=document.querySelector('meta[name="theme-color"]');
const themeAccueil=themeOutil?.content;
function afficher(id) {
  if (outilCourant !== id) pauseEcoutes(cadres.get(outilCourant)?.f);
  outilCourant = id;
  window.MUSIQUE?.ambiance?.(id);
  document.body.classList.add('en-outil');
  $('vueOutil').classList.remove('cache');
  let c = cadres.get(id);
  if (!c) c = creerCadre(id); else verifier(c);
  cadres.forEach(x => x.box.classList.toggle('actif', x === c));
  majPastilles();
  document.title = NOMS[id] + ' · ' + tl('accueil.page.titre');
}
function cacherVue() {
  pauseEcoutes(cadres.get(outilCourant)?.f);
  outilCourant = null;
  if(themeOutil)themeOutil.content=themeAccueil;
  window.MUSIQUE?.ambiance?.(null);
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
// Un outil (dans son cadre, même origine) envoie Proprietaire dans l'atelier du métier, sur l'objet : ex. le Catalogue -> Perfect Motion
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
  c.route = !SUR_PC && c.id==='perfectmotion' && !c.lien ? 'motionlab' : c.id;
  c.attente = true; annoncerMaj(c);
  try { const r = await api('/api/ouvrir/' + c.route, {}); c.attente = false; c.f.setAttribute('src', r.relais + (c.lien || '')); c.lien = ''; majVoyants(); if (r.avertissement) toast('⚠️ ' + r.avertissement, 6000); }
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
    const r = await api('/api/ouvrir/' + c.route, {}); c.attente = false;
    if (r.demarre || r.misAJour) { c.box.classList.remove('pret'); c.f.setAttribute('src', r.relais + (c.lien || '')); c.lien = ''; }
    else if (await annonce) c.box.classList.add('pret'); // annoncé, mais pas redémarré : on réaffiche le cadre tel quel
    if (r.avertissement) toast('⚠️ ' + r.avertissement, 6000);
  } catch (e) { c.attente = false; if (await annonce) c.box.classList.add('pret'); }
  c.majVue = false; c.box.querySelector('.chargement p').textContent = tl('accueil.outil.ouverture', { nom: NOMS[c.id] });
  poserLien(c); // lien profond en attente (bulle de question) sur un cadre déjà chargé
}
function fermerOutil(id) {
  const c = cadres.get(id); if (!c) return;
  pauseEcoutes(c.f);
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
    for (const o of r.outils) { const v = document.querySelector('[data-voyant="' + o.id + '"]'); if (v) { v.classList.toggle('en-ligne', o.en_ligne); v.innerHTML = '<title>' + esc(tl(o.en_ligne ? 'accueil.outil.enMarche' : 'accueil.outil.ferme', { nom: o.nom })) + '</title>'; } }
  } catch (e) { /* hors ligne */ }
}

// ---------- Classeur ----------
let tiroirCourant = null, lectureTiroir = 0;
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
  const numero = ++lectureTiroir;
  tiroirCourant = id;
  const f = $('contenuTiroir'); f.hidden = false; $('listeTiroir').innerHTML = OUVERTURE(); $('listeTiroir').className = ''; mentionTiroir(MENTION_FICHIERS());
  try {
    const r = await api('/api/classeur/' + id + '?sous=' + encodeURIComponent(sous));
    if (numero !== lectureTiroir || tiroirCourant !== id) return;
    r.titre = lib('accueil.page.tiroir.' + id, r.titre);
    $('titreTiroir').textContent = r.titre + (r.total !== undefined ? ' (' + r.total + ')' : '');
    const parts = sous ? sous.split('/').filter(Boolean) : [];
    $('filAriane').innerHTML = '<button data-s="">' + esc(r.titre) + '</button>' + parts.map((p, k) => ' › <button data-s="' + esc(parts.slice(0, k + 1).join('/')) + '">' + esc(p) + '</button>').join('');
    $('filAriane').querySelectorAll('button').forEach(b => b.onclick = () => ouvrirTiroir(id, b.dataset.s));
    if (!r.ok) { erreurTiroir(r.erreur); return; }
    $('listeTiroir').innerHTML = r.entrees.length ? r.entrees.map(e => '<li class="' + (e.dossier ? 'dossier' : '') + '" data-nom="' + esc(e.nom) + '">' +
      '<span>' + (e.dossier ? '📁' : icone(e.nom)) + '</span><span class="nom" title="' + esc(e.nom) + '">' + esc(e.nom) + '</span>' +
      '<span class="meta">' + (e.dossier ? tl('accueil.tiroir.elements', { n: e.n }) : taille(e.taille)) + ' · ' + date(e.modifie) + '</span></li>').join('') : '<li>' + esc(tl('accueil.tiroir.vide')) + '</li>';
    $('listeTiroir').querySelectorAll('li.dossier').forEach(li => li.onclick = () => ouvrirTiroir(id, (sous ? sous + '/' : '') + li.dataset.nom));
  } catch (e) { if (numero === lectureTiroir && tiroirCourant === id) erreurTiroir(e.message); }
}
function erreurTiroir(message) {
  const absent = /ENOENT|no such file|introuvable|dossier absent/i.test(message);
  $('listeTiroir').innerHTML = '<li>' + (absent
    ? texteAccueil('Ce tiroir est vide. Les fichiers apparaîtront ici dès que son dossier sera configuré.', 'This drawer is empty. Files will appear here once its folder is set up.')
    : texteAccueil('Impossible de lire ce dossier. Vérifie son accès.', 'Unable to read this folder. Check its permissions.')) + '</li>';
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
if (SC) SC.elements.forEach(e => { if (e.bot && e.occupe !== false) { const cle = e.bot.cle || e.id; BOTS.set(cle, Object.assign({ poste: null, scene: e }, e.bot, { cle })); } });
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
    if (f === 'attente' && !s.questions.length && !s.finies.length) { s.questions = [{ id: '', texte: '(test) Une question attend la réponse de Proprietaire' }]; s.nQuestions = 1; }
  }
  if (TEST.itinerant && (BOTS.get(cle) || {}).itinerant) { s.actif = true; s.test = true; s.etat = 'travaille'; s.variante = TEST.itinerant;
    if (!s.sources.length) s.sources = [{ source: 'test', texte: TEST.itinerant === 'balai' ? '(test) Ménage et rangement des docs' : '(test) Maintenance de l\'accueil' }]; }
  return s;
}
let bureauEtat = null, lectureBureau = 0, lectureAgents = 0;
async function majAgents() {
  const numero = ++lectureAgents;
  try {
    const r = await api('/api/agents');
    if (numero !== lectureAgents || !Array.isArray(r.employes)) return;
    let modifie = false;
    for (const agent of r.employes) {
      if (!agent.nom || BOTS.has(agent.nom)) continue;
      const scene = SC?.elements.find(e => e.bot && e.id === agent.bureau);
      if (scene?.occupe && scene.bot.cle !== agent.nom) continue;
      const nom = agent.affiche || agent.nom.split(/[-_ ]+/).map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
      const bot = { cle: agent.nom, nom, alias: [nom, agent.nom], role: agent.role, palier: agent.palier };
      if (scene) {
        Object.assign(scene.bot, bot);
        scene.occupe = true; scene.apparence = agent.apparence;
      }
      BOTS.set(agent.nom, { ...bot, scene, poste: null }); modifie = true;
      for (const id of ['demandePour', 'souhaitPour']) {
        const select = $(id);
        if (select) select.add(new Option(destination(agent.nom), agent.nom));
      }
    }
    if (modifie) { dessinerMonde(); rendreBureau(); majMur(); majBureau(); }
  } catch { /* L'inscription sera reprise à la prochaine connexion. */ }
}
async function majBureau() {
  const numero = ++lectureBureau;
  const bots = [...BOTS.values()].map(b => b.cle + ':' + (b.alias || [b.nom]).join('|')).join(',');
  try {
    const d = await api('/api/bureau?bots=' + encodeURIComponent(bots));
    if (numero !== lectureBureau) return;
    bureauEtat = d;
  } catch (e) {
    if (numero !== lectureBureau) return;
    bureauEtat = { ok: false, erreur: e.message, bots: {}, rythme: null };
  }
  rendreBureau();
}
function rendreBureau() {
  if (!bureauEtat) return;
  for (const [cle, b] of BOTS) {
    const s = statutDe(cle);
    if (b.itinerant && s.actif && !s.enCours.length && s.sources.length) { s.enCours = s.sources.map(x => ({ id: x.id || '', texte: x.texte })); s.nEnCours = s.enCours.length; }
    if (b.poste) { const pg = document.querySelector('.poste[data-poste="' + b.poste.id + '"]'); if (pg) pg.dataset.etat = s.etat; }
    document.querySelectorAll('.bot[data-bot="' + cle + '"]').forEach(g => {
      g.classList.remove('travaille', 'attente', 'repos', 'absent'); g.classList.add(s.etat);
      const t0 = s.enCours[0];
      const reservee = ['reservation', 'reception'].includes(s.phase);
      const t = reservee ? '📨 ' + s.phaseLibelle + (t0 ? ' · ' + (t0.id ? t0.id + ' ' : '') + t0.texte.replace(t0.id || '¤', '').trim() : '')
        : s.etat === 'travaille' ? '⚙️ ' + (t0 ? (t0.id ? t0.id + ' ' : '') + t0.texte.replace(t0.id || '¤', '').trim() : tl('accueil.bot.horsTache'))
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
  if (MUR?.ouvert) majMur();
  if (SC) majScene(); // scene.js : travail / sommeil, voyants du cadran
}
function bulleBot(cle, rafraichir) {
  const b = BOTS.get(cle); if (!b) return;
  // Relevé automatique (20 s, flux) pendant que Proprietaire écrit une demande : on ne refait pas la bulle (rien de tapé ne se perd).
  const fd = document.getElementById('formDemande');
  if (rafraichir === true && ((fd && fd.contains(document.activeElement)) || $('ficheTache'))) return;
  const s = statutDe(cle);

  const urg = new Set((s.urgentes || []).map(x => x.id)); // tâches de priorité 1 : marqueur ⚡
  const li = (x, revue = false) => {
    const carte = itemDe(x.id);
    return '<li>' + (x.id && urg.has(x.id) ? '<span class="urgent">⚡</span> ' : '') +
      (x.id ? '<b>' + brutAccueil(x.id) + '</b> ' : '') + brutAccueil(x.texte.replace(x.id || '¤', '').trim()) +
      extraitNote(x.note ? x : carte || x) + ' ' + boutonFiche(x.id, revue, revue ? ' data-valider="' + brutAccueil(x.id) + '"' : '') + '</li>';
  };
  const question = x => '<li>' + (x.id ? '<button class="bouton bouton-doux" data-question-bot="' + brutAccueil(x.id) + '">' + brutAccueil(x.id) + '</button> ' : '') + brutAccueil(x.texte) + '</li>';
  const etat = ['reservation', 'reception'].includes(s.phase) ? '<span class="etat-bot attente">📨 ' + esc(s.phase === 'reservation' ? texteAccueil('Réservation', 'Reserved') : texteAccueil('Reçue', 'Received')) + '</span>' : ({ travaille: '<span class="etat-bot travaille">● ' + esc(tl(s.enCours.length ? 'accueil.etat.travail' : 'accueil.etat.travailHorsTache')) + '</span>', attente: '<span class="etat-bot attente">⏳ ' + esc(tl('accueil.bot.enAttente')) + '</span>',
    repos: '<span class="etat-bot repos">💤 ' + esc(tl('accueil.bot.auRepos')) + '</span>',
    absent: '<span class="etat-bot repos">' + esc(tl('accueil.etat.absent')) + '</span>' })[s.etat];
  const outils = ((b.poste && b.poste.objets) || []).filter(o => o.outil).map(o => '<button class="bouton" data-ouvre="' + o.outil + '">' + (ICONES[o.outil] || '') + ' ' + esc(NOMS[o.outil]) + '</button>').join('');
  ouvrirBulle('<h3>' + esc(b.nom) + ' ' + etat + '</h3><div>' + esc(b.role ? lib('accueil.role.' + String(cle).replace(/_/g, '-'), b.role) : '') + '</div>' + presenceAgent(s) +
    (s.nUrgentes ? '<p class="urgent"><b>⚡ ' + esc(tl('accueil.bot.urgent', { n: s.nUrgentes })) + '</b></p>' +
      s.urgentes.filter(x => ![...s.enCours, ...s.bloquees, ...s.finies].some(y => y.id === x.id)).map(x => '<ul>' + li(x) + '</ul>').join('') : '') +
    (s.enCours.length ? '<p><b>' + esc(tl('accueil.bot.enCours', { n: s.nEnCours })) + '</b></p><ul>' + s.enCours.map(x => li(x)).join('') + '</ul>' : '') +
    (s.bloquees.length ? '<p><b>⚠️ ' + esc(tl('accueil.bot.bloquees', { n: s.nBloquees })) + '</b></p><ul>' + s.bloquees.map(x => li(x)).join('') + '</ul>' : '') +
    (s.questions.length ? '<p><b>' + esc(tl('accueil.bot.questions', { n: s.nQuestions })) + '</b></p><ul>' + s.questions.map(question).join('') + '</ul>' : '') +
    (s.finies.length ? '<p><b>' + esc(tl('accueil.bot.finies')) + '</b></p><ul class="finies">' + s.finies.map(x => li(x, true)).join('') + '</ul>' : '') +
    (s.etat === 'repos' ? '<p>' + esc(tl('accueil.bot.rien')) + '</p>' : '') +
    (b.itinerant ? '<p class="mention">' + esc(tl('accueil.bot.itinerant', { sources: s.sources.map(x => (['passe', 'prise', 'tache', 'wishlist', 'test'].includes(x.source) ? tl('accueil.bot.source.' + x.source) : x.source)).filter((v, i, a) => a.indexOf(v) === i).join(', ') || tl('accueil.bot.aucunSignal') })) + '</p>' : '') +
    (s.test ? '<p class="mention">🧪 ' + esc(tl('accueil.bot.modeTest')) + '</p>' : '') + (SC ? noteScene(cle) : '') +
    (bureauEtat && !bureauEtat.ok ? '<p class="mention">⚠️ ' + esc(bureauEtat.erreur || tl('accueil.bot.injoignable')) + '</p>' : '') +
    '<div class="actions">' + outils + '<button class="bouton" type="button" data-demande="' + esc(cle) + '"' + (DEMANDE.ouvert === cle ? ' aria-expanded="true"' : '') + '>📝 ' + esc(tl('accueil.demande.bouton')) + '</button></div>' +
    (DEMANDE.ouvert === cle ? formDemande(cle) : '') +
    '<div class="actions"><button class="bouton" onclick="fermerBulle()">' + esc(tl('accueil.fermer')) + '</button></div>', cle);
  $('bulle').querySelectorAll('[data-ouvre]').forEach(x => x.onclick = () => { fermerBulle(); ouvrirOutil(x.dataset.ouvre); });
  $('bulle').querySelectorAll('[data-question-bot]').forEach(x => x.onclick = () => ouvrirQuestion(x.dataset.questionBot));
  $('bulle').querySelectorAll('[data-demande]').forEach(x => x.onclick = () => {
    if (DEMANDE.envoi) return;
    DEMANDE.ouvert = DEMANDE.ouvert === cle ? '' : cle; DEMANDE.msg = '';
    if (!DEMANDE.titre) DEMANDE.pour = cleBase(cle);
    bulleBot(cle, 'force');
    if (DEMANDE.ouvert) { chargerProjets(cle); $('demandeTitre').focus(); }
  });
  const f = $('formDemande');
  if (f) {
    f.onsubmit = e => { e.preventDefault(); envoyerDemande(cle); };
    f.oninput = f.onchange = lireDemande;
    if (DEMANDE.envoi) for (const champ of f.elements) champ.disabled = true;
  }
}
// Une seule fiche de lecture et de décision depuis le bureau, la Wishlist et le Babillard.
function boutonFiche(id, revue = false, attributs = '') {
  if (!id) return '';
  const texte = revue ? texteAccueil('Examiner', 'Review') : texteAccueil('Détails', 'Details');
  return '<button type="button" class="bouton bouton-doux ouvrir-fiche' + (revue ? ' valider-tache' : '') +
    '" data-fiche="' + brutAccueil(id) + '" aria-haspopup="dialog" aria-label="' + texte + ' · ' + brutAccueil(id) + '"' + attributs + '>' + texte + '</button>';
}
function etatFiche(code) {
  return ({ envoyee: tl('accueil.col.afaire'), recue: texteAccueil('Reçue', 'Received'), 'en-cours': tl('accueil.col.encours'),
    bloquee: texteAccueil('Bloquée', 'Blocked'), finie: tl('accueil.col.avalider'), validee: texteAccueil('Validée', 'Approved'),
    jetee: texteAccueil('Jetée', 'Discarded'), fusionnee: texteAccueil('Fusionnée', 'Merged') })[code] || code || '';
}
function texteNote(note) {
  return typeof note === 'string' ? note : note?.note || '';
}
function extraitNote(i) {
  const t = texteNote(i.derniereNote || i.note);
  if (!t) return '';
  return '<div class="note-tache">' + brutAccueil(t.length > 150 ? t.slice(0, 149) + '…' : t) + '</div>';
}
function contenuFiche(r, questions) {
  const t = r.tache, historique = r.historique || [], rev = r.revision ?? t.revision;
  const livraison = historique.slice().reverse().find(h => h.action === 'finir' || (h.a_etat === 'finie' && h.de_etat !== 'finie' && h.action !== 'annuler'));
  const derniere = historique.slice().reverse().find(h => h.note);
  const note = derniere?.note || t.derniereNote || t.note;
  const bloc = (nom, texte) => texte ? '<section><b>' + nom + '</b><div class="note-tache">' + brutAccueil(texte) + '</div></section>' : '';
  const reserve = t.reserve_pour ? destination(t.reserve_pour) : t.role || destination('');
  const meta = [t.projet, t.livrable && t.livrable !== 'standard' && t.livrable, reserve, t.pris_par && texteAccueil('Prise par ', 'Claimed by ') + nomAgent(t.pris_par),
    t.priorite === 1 && '⚡ ' + tl('accueil.demande.urgent'), Number.isInteger(rev) && 'r' + rev, dateActivite(t.activite || t.maj || t.cree)];
  const actions = { ajouter: ['Création', 'Created'], prendre: ['Prise', 'Claimed'], bloquer: ['Blocage', 'Blocked'],
    finir: ['Livraison', 'Delivery'], rouvrir: ['Réouverture', 'Reopened'], valider: ['Validation', 'Approved'],
    repondre: ['Réponse', 'Answer'], noter: ['Note', 'Note'], genie: ['Classement', 'Routing'], question: ['Question', 'Question'], reprendre: ['Reprise', 'Resumed'], maj: ['Mise à jour', 'Update'] };
  return '<h3>' + brutAccueil(t.titre) + '</h3><p>' + brutAccueil(meta.filter(Boolean).join(' · ')) + '</p>' +
    bloc(texteAccueil('Consignes', 'Instructions'), t.details || (t.ligne !== t.titre ? t.ligne : '')) +
    bloc(texteAccueil('Compléments', 'Updates'), t.sous) +
    bloc(texteAccueil('Dernière livraison', 'Latest delivery'), livraison?.note) +
    bloc(texteAccueil('Dernière note', 'Latest note'), note !== livraison?.note ? note : '') +
    (questions.length ? '<section><b>' + texteAccueil('Questions en attente', 'Open questions') + '</b>' +
      questions.map(q => '<p><button class="bouton bouton-doux" data-question-fiche="' + brutAccueil(q.id) + '">' + brutAccueil(q.id) + '</button> ' +
        brutAccueil([q.souhait?.idee, q.texte].filter(Boolean).join(' · ')) + '<br><small>' +
        (q.type === 'bot' ? texteAccueil('Valider clôt aussi cette question liée.', 'Approval also closes this linked question.') :
          texteAccueil('Ce souhait reste à décider séparément.', 'This wish needs a separate decision.')) + '</small></p>').join('') + '</section>' : '') +
    (historique.length ? '<section><b>' + texteAccueil('Historique', 'History') + '</b><ol>' + historique.map(h => {
      const action = Object.hasOwn(actions, h.action) ? texteAccueil(...actions[h.action]) : h.action;
      const etats = h.de_etat !== h.a_etat ? [etatFiche(h.de_etat), etatFiche(h.a_etat)].filter(Boolean).join(' → ') : '';
      return '<li>' + brutAccueil([dateActivite(h.quand), h.qui, action, etats].filter(Boolean).join(' · ')) +
        (h.note ? '<div class="note-tache">' + brutAccueil(h.note) + '</div>' : '') + '</li>';
    }).join('') + '</ol></section>' : '');
}
function ouvrirFiche(id, origine) {
  if (!id || $('ficheTache')) return;
  const d = document.createElement('dialog'), url = '/api/taches/' + encodeURIComponent(id);
  d.id = 'ficheTache'; d.className = 'revue-brouillon fiche-tache';
  d.setAttribute('aria-labelledby', 'titreFiche');
  d.innerHTML = '<header><b id="titreFiche"></b><button class="bouton bouton-doux" type="button">' + esc(tl('accueil.fermer')) +
    '</button></header><div data-contenu></div><div data-decision></div><p role="alert"></p><button type="button" class="bouton" data-relire hidden>' +
    texteAccueil('Relire la fiche', 'Reload details') + '</button>';
  const alerte = d.querySelector('[role=alert]'), decision = d.querySelector('[data-decision]'), relire = d.querySelector('[data-relire]');
  const fermer = d.querySelector('header button');
  fermer.onclick = () => d.close();
  d.onclose = () => {
    d.remove();
    if (origine?.isConnected && !origine.closest('[hidden]')) origine.focus({ preventScroll: true });
  };
  d.onkeydown = e => e.stopPropagation();
  document.body.append(d);
  d.showModal();
  function echec(message) {
    alerte.textContent = message;
    relire.hidden = false;
    decision.querySelectorAll('button').forEach(b => b.disabled = true);
    relire.focus();
  }
  async function lire() {
    const motif = decision.querySelector('textarea')?.value || '';
    $('titreFiche').textContent = id + '…';
    alerte.textContent = ''; relire.hidden = true;
    decision.querySelectorAll('button').forEach(b => b.disabled = true);
    try {
      const [r] = await Promise.all([api(url), majQuestions()]);
      if (!d.open) return;
      const t = r.tache, revision = r.revision ?? t?.revision;
      if (!r.ok || !t || !t.id || (id !== t.id && id !== t.cle)) throw Error(texteAccueil('Fiche indisponible.', 'Task unavailable.'));
      $('titreFiche').textContent = t.id + ' · ' + etatFiche(t.etat);
      const questions = MUR.questions.filter(q => q.tache === t.id || q.sujet?.includes(t.id) || q.souhait?.cible === t.id);
      d.querySelector('[data-contenu]').innerHTML = contenuFiche(r, questions);
      d.querySelectorAll('[data-question-fiche]').forEach(b => b.onclick = () => { d.close(); if ($('carteSouhait')) fermerCarteSouhait(); ouvrirMur(b.dataset.questionFiche); });
      decision.replaceChildren();
      d.scrollTop = 0; fermer.focus({ preventScroll: true });
      if (t.etat !== 'finie') return;
      const carte = itemDe(t.id);
      if (t.brouillon || carte?.brouillon) {
        decision.innerHTML = boutonBrouillon({ id: t.id, brouillon: true });
        decision.querySelector('button').onclick = () => d.close();
        return;
      }
      if (!Number.isSafeInteger(revision) || revision < 0 || (t.revision != null && revision !== t.revision)) {
        return echec(texteAccueil('Révision indisponible. Relis la fiche avant de décider.', 'Revision unavailable. Reload before deciding.'));
      }
      const revue = r.revue || t.revue;
      if (MUR.erreurQuestions) alerte.textContent = texteAccueil('Impossible de vérifier les questions en attente.', 'Could not check for open questions.');
      decision.innerHTML = (revue ? '<p>' + texteAccueil('Revue en attente', 'Review pending') + ' · ' + brutAccueil(revue.destinataire) + '</p>' : '') +
        '<footer><button type="button" class="bouton" data-valider="' + brutAccueil(t.id) + '"' + (revue ? ' disabled' : '') + '>✓ ' + esc(tl('accueil.mur.valider')) +
        ' · r' + revision + '</button><button type="button" class="bouton bouton-doux" data-correction aria-expanded="false" aria-controls="formCorrection">' +
        texteAccueil('Demander une correction', 'Request changes') + '</button></footer>' +
        '<form id="formCorrection" hidden><label>' + texteAccueil('Motif de la correction', 'Reason for the change') +
        '<textarea name="raison" required rows="3" maxlength="4000"></textarea></label><button class="bouton" type="submit">' +
        texteAccueil('Envoyer la correction', 'Send request') + '</button></form>';
      const valider = decision.querySelector('[data-valider]'), corriger = decision.querySelector('[data-correction]');
      const form = decision.querySelector('form'), raison = form.elements.raison;
      raison.value = motif;
      corriger.onclick = () => {
        form.hidden = !form.hidden; corriger.setAttribute('aria-expanded', String(!form.hidden));
        valider.disabled = !!revue || !form.hidden;
        if (!form.hidden) raison.focus();
      };
      if (motif) corriger.click();
      let envoi = false;
      async function decider(correction) {
        if (envoi || (!correction && valider.disabled)) return;
        const raisonSaisie = raison.value.trim();
        if (correction && !raisonSaisie) {
          alerte.textContent = texteAccueil('Précise la correction à apporter.', 'Describe the change needed.'); raison.focus(); return;
        }
        envoi = true; alerte.textContent = ''; raison.readOnly = true;
        decision.querySelectorAll('button').forEach(b => b.disabled = true);
        try {
          const reponse = correction
            ? await api('/api/taches/' + encodeURIComponent(t.id) + '/rouvrir', { raison: raisonSaisie, revision })
            : await api('/api/wishlist/geste', { action: 'valider', id: t.id, revision, appareil: appareil() });
          if (!reponse.ok) throw Error(reponse.erreur || tl('accueil.wl.injoignable'));
          if (reponse.entree) memoriserGeste(reponse.entree);
          if (d.open) d.close();
          toast(t.id + ' · ' + (correction ? texteAccueil('Correction demandée', 'Changes requested') : GESTE_TXT.valider));
        } catch (e) {
          if (d.open) echec(erreurEnvoi(e) + ' ' + texteAccueil('Relis la version actuelle avant de réessayer.', 'Review the current version before retrying.'));
        } finally { majBureau(); majQuestions(); chargerWishlist(true); if (MUR.ouvert) majJournal(); }
      }
      valider.onclick = () => decider(false);
      form.onsubmit = e => { e.preventDefault(); decider(true); };
    } catch (e) { if (d.open) echec(erreurEnvoi(e)); }
  }
  relire.onclick = lire;
  lire();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-fiche]');
  if (b) ouvrirFiche(b.dataset.fiche, b);
});
var DEMANDE = DEMANDE || { ouvert: '', projets: null, msg: '', erreur: false, envoi: false, titre: '', projet: '', pour: '', urgent: false };
function lireDemande() {
  if ($('formDemande')) Object.assign(DEMANDE, { titre: $('demandeTitre').value, projet: $('demandeProjet').value, pour: $('demandePour').value, urgent: $('demandeUrgent').checked });
}
async function projetsDisponibles() {
  return ((await api('/api/taches/projets')).projets || []).map(p => ({ cle: p.projet, nom: p.nom_visible || p.nom || p.projet }));
}
function optionsProjets(projets, projet) {
  const choix = projets.length === 1 ? projets[0].cle : projet;
  return (projets.length === 1 ? '' : '<option value="">' + texteAccueil('Choisir un projet', 'Choose a project') + '</option>') +
    projets.map(p => '<option value="' + brutAccueil(p.cle) + '"' + (p.cle === choix ? ' selected' : '') + '>' + brutAccueil(p.nom) + '</option>').join('');
}
async function chargerProjets(cle) {
  if (DEMANDE.projets?.length) return;
  try { DEMANDE.projets = await projetsDisponibles(); } catch { DEMANDE.projets = null; }
  if (DEMANDE.ouvert !== cle || !$('demandeProjet')) return;
  $('demandeProjet').innerHTML = optionsProjets(DEMANDE.projets || [], DEMANDE.projet);
  if (!DEMANDE.projets?.length) $('etatDemande').textContent = projetIndisponible();
}
function projetIndisponible() {
  return texteAccueil('Aucun projet disponible. Ferme puis rouvre le formulaire pour réessayer.', 'No projects available. Close and reopen the form to retry.');
}
function formDemande(cle) {
  return '<form id="formDemande" class="demande" autocomplete="off">' +
    '<label>' + esc(tl('accueil.demande.demande')) + '<input id="demandeTitre" maxlength="20000" required placeholder="' + esc(tl('accueil.demande.placeholder')) + '" value="' + brutAccueil(DEMANDE.titre) + '"></label>' +
    '<div class="ligne"><label>' + esc(tl('accueil.regles.projet')) + '<select id="demandeProjet" required>' + optionsProjets(DEMANDE.projets || [], DEMANDE.projet) + '</select></label>' +
    '<label>' + esc(tl('accueil.demande.pour')) + '<select id="demandePour">' + optionsAgents(DEMANDE.pour ?? cleBase(cle)) + '</select></label>' +
    '<label class="case-urgent" title="' + esc(tl('accueil.demande.urgentTitre')) + '"><input type="checkbox" id="demandeUrgent"' + (DEMANDE.urgent ? ' checked' : '') + '> ⚡ ' + esc(tl('accueil.demande.urgent')) + '</label></div>' +
    '<div class="actions"><button class="bouton" type="submit">' + esc(tl('accueil.demande.envoyer')) + '</button>' +
    '<span id="etatDemande" class="msg-etat' + (DEMANDE.erreur ? ' erreur' : '') + '" role="status">' + brutAccueil(DEMANDE.msg) + '</span></div></form>';
}
async function envoyerDemande(cle) {
  if (DEMANDE.envoi) return;
  lireDemande();
  const titre = DEMANDE.titre.trim(), { projet, pour, urgent } = DEMANDE;
  if (!titre || !projet) { $('etatDemande').textContent = !titre ? tl('accueil.demande.vide') : projetIndisponible(); return; }
  DEMANDE.envoi = true; DEMANDE.msg = tl('accueil.envoi'); DEMANDE.erreur = false; bulleBot(cle, 'force');
  try {
    const r = await api('/api/taches', avecDemandeId(DEMANDE, { titre, projet, pour, urgent }));
    if (!r.ok || (!r.question && !r.tache?.id)) throw Error(r.erreur || texteAccueil('Envoi non confirmé.', 'Delivery unconfirmed.'));
    const msg = r.question ? r.question + ' · ' + texteAccueil('Question au Babillard', 'Question on the bulletin board')
      : tl(urgent ? 'accueil.demande.envoyeeUrgente' : 'accueil.demande.envoyee', { id: r.tache.id }) +
        ' · ' + projet + ' · ' + destination(r.tache.reserve_pour);
    Object.assign(DEMANDE, { titre: '', urgent: false, msg, tentative: null });
    toast('📨 ' + msg);
    majQuestions(); chargerWishlist(true);
  } catch (e) { Object.assign(DEMANDE, { msg: '⚠️ ' + erreurEnvoi(e), erreur: true }); }
  DEMANDE.envoi = false;
  if ($('bulle').dataset.bot === cle) { bulleBot(cle, 'force'); $('demandeTitre')?.focus(); }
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
  else if (el.id === 'jukeboxPanneau' && window.MUSIQUE) MUSIQUE.fermerPanneau();
  else if (el.id === 'carteSouhait') fermerCarteSouhait();
}
function ouvrirBulle(html, bot) {
  const b = $('bulle'), actif = b.querySelector(':focus');
  b.innerHTML = html; b.dataset.bot = bot || ''; b.dataset.cadran = '';
  b.querySelector('h3').id = 'titreBulle';
  const cadenas = b.querySelector('[data-cadenas]');
  if (cadenas) {
    const explication = document.createElement('p');
    explication.textContent = porteeRythme();
    cadenas.after(explication);
    const ferme = cadenas.querySelector('b:last-child');
    if (ferme) ferme.textContent = '🔒 ' + texteAccueil('Dépôts des agents limités', 'Agent submissions restricted');
  }
  poserX(b, fermerBulle);
  const fermer = b.querySelector('.fermer-fenetre');
  afficherPanneau(b, true, fermer);
  if (actif) {
    const memeBouton = [...b.querySelectorAll('button')].find(x => x.isEqualNode(actif));
    (memeBouton || fermer).focus();
  }
}
function fermerBulle() { afficherPanneau($('bulle'), false); $('bulle').dataset.bot = ''; $('bulle').dataset.cadran = ''; }
// Clic dehors : on ferme la fenêtre seulement (le même geste n'ouvre pas l'objet dessous). Un glisser sur la scène n'est pas un clic : la fenêtre reste, le panorama marche.
let gesteFermeSeul = false;
function acteFenetre(cible) {
  const F = typeof FENETRE_CLIC !== 'undefined' ? FENETRE_CLIC : null;
  if (!F) return 'libre';
  const fenetre = F.fenetreDuDessus();
  return F.decision({ fenetre: fenetre, dansFenetre: F.dansFenetre(cible, fenetre), controleFixe: F.estControleFixe(cible, fenetre) });
}
document.addEventListener('pointerdown', e => {
  if (e.target.closest('dialog[open]') || e.button > 0 || document.body.classList.contains('en-outil')) { gesteFermeSeul = false; return; }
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
  return c === 'encours' || c === 'bloquees' ? l.length : l.filter(visibleAuTableau).length;
}
function majCompteWl() {
  majMur(); // section « À valider » du Babillard et pastille du liège : même compte que la colonne
  const d = donneesWl; if (!d || !d.ok) return;
  document.querySelectorAll('.compte-wl').forEach(t => { t.textContent = ['afaire', 'encours', 'bloquees', 'avalider'].map(nColonne).join(' · '); });
}

// ---------- Tiroir Wishlist ----------
const wl = $('wishlist');
let donneesWl = null, limites = { afaire: 40, encours: 40, bloquees: 40, avalider: 40 }, wlT = 0;
const poigneeWl = $('poigneeWl'), corpsWl = $('corpsWl');
// En repartant vers la scène au clavier, ne pas laisser le tiroir recouvrir le focus.
monde.addEventListener('focusin', e => {
  if (wl.classList.contains('ouvert') && e.target.matches(':focus-visible')) ouvrirWishlist(false);
});
function ouvrirWishlist(oui) {
  oui = oui === undefined ? !wl.classList.contains('ouvert') : oui;
  if (!oui && corpsWl.contains(document.activeElement)) poigneeWl.focus({ preventScroll: true });
  corpsWl.inert = !oui;
  wl.classList.toggle('ouvert', oui);
  poigneeWl.setAttribute('aria-expanded', oui);
  if (oui) chargerWishlist();
}
let dragWl = null, glissementWl = false;
poigneeWl.addEventListener('click', e => {
  // Un vrai glissement peut aussi produire un clic. Clavier et click() restent indépendants.
  if (glissementWl && e.detail) { glissementWl = false; return; }
  poigneeWl.focus({ preventScroll: true });
  ouvrirWishlist();
});
poigneeWl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary) return;
  glissementWl = false;
  dragWl = { id: e.pointerId, y: e.clientY, ouvert: wl.classList.contains('ouvert') };
  poigneeWl.setPointerCapture(e.pointerId);
});
poigneeWl.addEventListener('pointermove', e => {
  if (dragWl?.id !== e.pointerId) return;
  const dy = e.clientY - dragWl.y;
  if (!glissementWl && Math.abs(dy) <= 6) return;
  glissementWl = true;
  wl.classList.add('glisse');
  const h = wl.offsetHeight - poigneeWl.offsetHeight;
  wl.style.transform = 'translateY(' + Math.max(0, Math.min(h, (dragWl.ouvert ? 0 : h) + dy)) + 'px)';
});
function finGlissementWl(e) {
  if (dragWl?.id !== e.pointerId) return;
  const { y, ouvert } = dragWl;
  dragWl = null;
  wl.classList.remove('glisse'); wl.style.transform = '';
  if (e.type === 'pointerup' && glissementWl) ouvrirWishlist(ouvert ? e.clientY - y < 60 : e.clientY - y < -60);
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) poigneeWl.addEventListener(type, finGlissementWl);
document.querySelectorAll('#ongletsWl button').forEach(b => b.onclick = () => montrerColonne(b.dataset.col));
function montrerColonne(c) {
  document.querySelectorAll('#ongletsWl button').forEach(b => {
    b.classList.toggle('actif', b.dataset.col === c);
    b.setAttribute('aria-pressed', b.dataset.col === c);
  });
  document.querySelectorAll('.colonne').forEach(s => s.classList.toggle('visible', s.dataset.col === c));
  memEcrire('accueil_colonne', c);
}
montrerColonne(memLire('accueil_colonne', 'afaire'));
$('rechercheWl').addEventListener('input', () => rendreWishlist());
let wishlistEnCours = null, lectureWl = 0;
function chargerWishlist(force) {
  if (!force && wishlistEnCours) return wishlistEnCours;
  if (!force && donneesWl && Date.now() - wlT < 15000) { rendreWishlist(); return Promise.resolve(); }
  const demande = lireWishlist(++lectureWl);
  wishlistEnCours = demande;
  demande.finally(() => { if (wishlistEnCours === demande) wishlistEnCours = null; }).catch(() => {});
  return demande;
}
async function lireWishlist(numero) {
  try {
    const d = await api('/api/wishlist');
    if (numero !== lectureWl) return;
    for (const l of Object.values(d.colonnes)) {
      l.sort((a, b) => (b.priorite === 1) - (a.priorite === 1));
      for (const i of l) if (i.decision && i.revision > i.decision.n) gestesIci.delete(i.decision.n);
    }
    donneesWl = d; wlT = Date.now();
  } catch (e) {
    if (numero !== lectureWl) return;
    donneesWl = { ok: false, erreur: e.message, colonnes: { afaire: [], encours: [], bloquees: [], avalider: [] } };
  }
  rendreWishlist();
}
// Tri par Proprietaire : PC = crochet sur la carte ; tactile = swipe (droite/gauche, et haut après un appui court qui soulève la carte).
// Une carte triée sort tout de suite (optimiste) ; le serveur écrit le geste dans taches.db.
const GESTE_ICONE = { valider: '✅', garder: '👍', 'plus-tard': '⏳', jeter: '🗑️', annuler: '↶' };
const GESTE_TXT = new Proxy({}, { get: (o, a) => (a === 'a-refaire' ? '↻ ' + texteAccueil('À refaire', 'Changes requested') : GESTE_ICONE[a] ? GESTE_ICONE[a] + ' ' + tl('accueil.geste.' + a) : undefined) });
const gestesIci = new Map(); // Seulement les reçus de cet onglet, jamais un geste implicite du journal commun.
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
// « À refaire » est une nouvelle demande ouverte, même si l'historique la classe comme décision.
const visibleAuTableau = i => !triable(i) || !decidee(i) || ['garder', 'a-refaire', 'rouvrir'].includes(i.decision?.action);
const normaliserRecherche = v => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
function correspond(i, q) {
  return !q || normaliserRecherche([i.id, i.cle, i.texte, i.titre, i.details, i.sous, texteNote(i.derniereNote), i.bot,
    i.reserve_pour, nomAgent(i.reserve_pour), i.responsable, i.section, i.projet, i.auteur].join(' ')).includes(q);
}
const rendusListe = new WeakMap();
function actualiserListe(ul, html) {
  if (rendusListe.get(ul) === html) return;
  rendusListe.set(ul, html);
  const focus = ul.contains(document.activeElement) ? document.activeElement : null;
  const ouverte = ul.querySelector('.choix:not([hidden])')?.closest('[data-cle]')?.dataset.cle;
  const cle = focus?.closest('[data-cle]')?.dataset.cle;
  const rang = focus ? [...ul.querySelectorAll('button')].indexOf(focus) : -1;
  const haut = ul.scrollTop;
  ul.innerHTML = html;
  ul.scrollTop = haut;
  const ligne = k => k && [...ul.querySelectorAll('[data-cle]')].find(el => el.dataset.cle === k);
  const choix = ligne(ouverte)?.querySelector('.choix');
  if (choix) { choix.hidden = false; choix.parentElement.querySelector('.crochet').setAttribute('aria-expanded', 'true'); }
  if (!focus) return;
  const boutons = [...ul.querySelectorAll('button')];
  const cible = [...(ligne(cle) || ul).querySelectorAll('button')].find(b =>
    b.className === focus.className && JSON.stringify(b.dataset) === JSON.stringify(focus.dataset));
  (cible || boutons.slice(Math.max(0, rang)).find(b => b.offsetHeight) || boutons.reverse().find(b => b.offsetHeight) || $('rechercheWl')).focus();
}
function compterTri() {
  const C = donneesWl.colonnes; let reste = 0, tries = 0;
  for (const c of ['afaire', 'avalider']) for (const i of C[c]) if (triable(i)) { if (decidee(i)) tries++; else reste++; }
  return { reste, tries };
}
function rendreWishlist() {
  majCompteWl();
  const d = donneesWl; if (!d) return;
  const C = Object.assign({ bloquees: [] }, d.colonnes), T = compterTri();
  $('resumeWl').textContent = d.ok ? ['afaire', 'encours', 'bloquees', 'avalider'].map(c => tl('accueil.col.' + c) + ' ' + nColonne(c)).join(' · ') : '(' + tl('accueil.wl.injoignable') + ')';
  const r = $('resteTri'); r.textContent = d.ok ? T.reste : '–';
  if (resteAvant !== null && T.reste < resteAvant && !mouvementReduit()) { r.classList.remove('descend'); void r.offsetWidth; r.classList.add('descend'); }
  resteAvant = T.reste;
  const bt = $('ajouterSouhait'); bt.disabled = !d.ecriture; bt.title = d.ecriture_note || '';
  const amb = d.tri && d.tri.ambigues ? d.tri.ambigues.length : 0; // décisions du journal qui ne retrouvent pas sûrement leur souhait : jamais appliquées
  $('noteEcriture').textContent = (d.ok ? '' : '⚠️ ' + d.erreur + ' · ') + (d.tri && !d.tri.ok ? '⚠️ ' + d.tri.erreur + ' · ' : '') + (amb ? '⚠️ ' + tl(amb > 1 ? 'accueil.wl.ambigues' : 'accueil.wl.ambigue', { n: amb }) + ' · ' : '') + (d.ecriture ? '' : tl('accueil.wl.ajouterNote', { note: d.ecriture_note || tl('accueil.wl.pasBranche') }));
  majAnnuler();
  const q = normaliserRecherche($('rechercheWl').value.trim());
  for (const c of ['afaire', 'encours', 'bloquees', 'avalider']) {
    const sec = document.querySelector('.colonne[data-col="' + c + '"]');
    if (!sec) continue; // ancienne page sans colonne Bloquées
    const tous = C[c].filter(i => correspond(i, q));
    const tri = c !== 'encours' && c !== 'bloquees'; // « En cours » et « Bloquées » : en lecture, pas de tri par Proprietaire
    const l = tri ? tous.filter(visibleAuTableau) : tous;
    sec.querySelector('h3 b').textContent = l.length;
    // Progrès par section (souhaits triables de cette colonne, recherche comprise).
    const prog = Object.create(null); if (tri) for (const i of tous) if (triable(i)) { const p = prog[i.section] = prog[i.section] || { t: 0, f: 0 }; p.t++; if (decidee(i)) p.f++; }
    let html = '', secCour = null;
    for (const i of l.slice(0, limites[c])) {
      if (tri && i.section !== secCour) {
        secCour = i.section; const p = prog[i.section];
        if (p) html += '<li class="entete-sec"><span>' + esc(i.section) + '</span><b>' + p.f + '/' + p.t + '</b><i class="barre-prog"><i style="width:' + Math.round(100 * p.f / p.t) + '%"></i></i></li>';
      }
      const ok = tri && triable(i) && !i.brouillon && !decidee(i), id = idTache(i);
      const revue = c === 'avalider';
      const titre = (i.texte || '').replace(i.id || '¤', '').trim();
      html += '<li' + (ok ? ' class="carte-wl"' : '') + ' data-cle="' + brutAccueil(i.cle || id) + '" data-col="' + c + '" data-revision="' + brutAccueil(i.revision) + '">' +
        '<div class="txt">' + (i.priorite === 1 ? '<b class="urgent">⚡ ' + esc(tl('accueil.demande.urgent')) + '</b> ' : '') +
        '<span class="id">' + brutAccueil(numeroCarte(i)) + '</span>' + brutAccueil(titre) + '</div>' + extraitNote(i) +
        (i.bot || i.reserve_pour ? '<span class="qui">' + brutAccueil(i.bot ? texteAccueil('Prise par ', 'Claimed by ') + nomAgent(i.bot) : destination(i.reserve_pour)) + '</span> ' : '') +
        (i.decision?.action === 'garder' ? '<b>👍 ' + texteAccueil('Gardée', 'Kept') + '</b>' : '') +
        (['a-refaire', 'rouvrir'].includes(i.decision?.action) ? '<b>↻ ' + texteAccueil('À refaire', 'Changes requested') + '</b>' : '') +
        '<span class="sec">' + brutAccueil([i.section, dateActivite(i.activite)].filter(Boolean).join(' · ')) + '</span>' +
        boutonFiche(id, revue && ok) + boutonBrouillon(i) +
        (ok ? '<button class="crochet" ' + (revue ? 'aria-haspopup="dialog"' : 'aria-expanded="false"') + ' aria-label="' +
          brutAccueil((revue ? texteAccueil('Examiner la livraison', 'Review delivery') : tl('accueil.wl.crochetTrierAria')) + ' · ' + numeroCarte(i)) + '">' + (revue ? '↗' : '✓') + '</button>' +
          (c === 'afaire' ? '<div class="choix" hidden><button data-g="garder">👍 ' + esc(tl('accueil.wl.garder')) + '</button><button data-g="plus-tard">⏳ ' + esc(tl('accueil.geste.plus-tard')) + '</button><button data-g="jeter">🗑️ ' + esc(tl('accueil.wl.jeter')) + '</button></div>' : '') +
          '<span class="indice"></span>' : '') + '</li>';
    }
    if (l.length > limites[c]) html += '<li style="border:0;background:none;padding:0"><button class="plus" data-c="' + c + '">' + esc(tl('accueil.wl.voirPlus', { n: Math.min(40, l.length - limites[c]), reste: l.length - limites[c] })) + '</button></li>';
    if (!l.length) html += '<li>' + (tri && tous.length ? '🎉 ' + esc(tl('accueil.wl.toutTrie')) : esc(tl('accueil.wl.rienIci'))) + '</li>';
    actualiserListe(sec.querySelector('ul'), html);
    const p = sec.querySelector('.plus'); if (p) p.onclick = () => { limites[c] += 40; rendreWishlist(); };
  }
  if (!$('archivesWl').hidden) { afficherArchives(); chargerArchives(); }
}
function idTache(i) { return i.idBase || i.id || i.cle; }
function itemDe(cle) {
  if (!cle || !donneesWl?.colonnes) return null;
  for (const l of Object.values(donneesWl.colonnes)) {
    const i = l.find(x => x.cle === cle || idTache(x) === cle);
    if (i) return i;
  }
  return null;
}
function memoriserGeste(entree) {
  if (!Number.isSafeInteger(entree.n) || entree.n <= 0 || !entree.id) return;
  gestesIci.set(entree.n, entree);
  majAnnuler();
}
function nomGeste(e) {
  return [e.auteur, e.appareil, GESTE_TXT[e.action], e.id, e.titre].filter(Boolean).join(' · ');
}
function majAnnuler() {
  const b = $('annulerTri'), e = [...gestesIci.values()].at(-1);
  b.disabled = !e;
  b.title = e ? nomGeste(e) : texteAccueil('Aucune décision dans cet onglet', 'No decisions in this tab');
  b.textContent = '↶ ' + texteAccueil('Annuler', 'Undo') + (e ? ' · ' + e.id : '');
  b.setAttribute('aria-label', b.textContent + ' · ' + b.title);
}
// Départ animé de la carte, puis envoi. dir : droite | gauche | haut.
function trier(el, action, dir) {
  const cle = el.dataset.cle, i = itemDe(cle); if (!i || decidee(i)) return;
  if (action === 'valider') {
    el.style.transform = '';
    return ouvrirFiche(idTache(i), el.querySelector('.crochet'));
  }
  if (el.classList.contains('part') || !el.isConnected || el.dataset.revision !== String(i.revision ?? '')) return;
  const fin = () => envoyerGeste(i, action);
  if (mouvementReduit()) return fin();
  const tx = dir === 'droite' ? '115%' : dir === 'gauche' ? '-115%' : '0', ty = dir === 'haut' ? '-160%' : '0';
  el.style.transition = 'transform .26s ease-in, opacity .26s ease-in';
  el.style.transform = 'translate(' + tx + ',' + ty + ') rotate(' + (dir === 'droite' ? 8 : dir === 'gauche' ? -8 : 0) + 'deg)';
  el.style.opacity = '0'; el.classList.add('part');
  setTimeout(fin, 240);
}
function annoncerTri(message, annulable = false) {
  toast(message);
  $('statutTri').textContent = message + (annulable ? ' · ' + tl('accueil.page.annuler') : '');
}
async function envoyerGeste(i, action) {
  if (!['garder', 'jeter', 'plus-tard'].includes(action) || envoisTri.has(i.cle)) return;
  if (!Number.isSafeInteger(i.revision)) {
    toast(texteAccueil('Révision indisponible. Recharge la liste.', 'Revision unavailable. Reload the list.'));
    return chargerWishlist(true);
  }
  envoisTri.set(i.cle, action); rendreWishlist();
  try {
    const r = await api('/api/wishlist/geste', { action, id: idTache(i), revision: i.revision, appareil: appareil() });
    if (!r.ok || !r.entree) throw Error(r.erreur || tl('accueil.wl.injoignable'));
    memoriserGeste(r.entree);
    annoncerTri(GESTE_TXT[action] + ' · ' + numeroCarte(i), true);
  } catch (e) { toast('⚠️ ' + tl('accueil.wl.gesteKo', { m: erreurEnvoi(e) }), 5000); }
  finally { envoisTri.delete(i.cle); await chargerWishlist(true); }
}
async function annulerDecision(entree, bouton) {
  if (!entree || !Number.isSafeInteger(entree.n) || entree.n <= 0 || !entree.id || entree.annulee_par || entree.action === 'annuler') return;
  if (!Number.isSafeInteger(entree.revision)) {
    toast(texteAccueil('Relis la décision dans le journal.', 'Review the decision in the shared log.')); return;
  }
  if (!confirm(texteAccueil('Annuler cette décision ?', 'Undo this decision?') + '\n' + nomGeste(entree) + '\n#' + entree.n)) return;
  bouton.disabled = true;
  try {
    const r = await api('/api/wishlist/geste', { action: 'annuler', annule: entree.n, id: entree.id, revision: entree.revision, appareil: appareil() });
    if (!r.ok) throw Error(r.erreur || tl('accueil.wl.injoignable'));
    gestesIci.delete(entree.n);
    annoncerTri('↶ ' + tl('accueil.wl.annule', { geste: GESTE_TXT[entree.action] }) + ' · ' + entree.id);
  } catch (e) { toast('⚠️ ' + erreurEnvoi(e), 5000); }
  finally {
    bouton.disabled = false; majAnnuler();
    await Promise.all([chargerWishlist(true), chargerArchives(true), majQuestions(), majBureau()]);
  }
}
$('annulerTri').onclick = () => annulerDecision([...gestesIci.values()].at(-1), $('annulerTri'));
// PC (et repli au doigt) : crochet, puis Garder / Plus tard / Jeter pour une carte à faire.
function boutonBrouillon(i) {
  return i.brouillon ? '<button type="button" class="bouton" data-brouillon="' + brutAccueil(idTache(i)) + '">' + esc(tl('accueil.wl.revoir')) + '</button>' : '';
}
// Edit only the controls exposed by the recipe. Preserve the pinned body,
// custom floor plan and every setting untouched by the reviewer.
function reglagesBrouillon(parent, schema, values) {
  for (const [key, field] of Object.entries(schema)) {
    if (field.type === 'object') {
      if (Object.values(field.properties).some(f => f.type === 'array')) continue;
      const group = document.createElement('fieldset');
      group.appendChild(document.createElement('legend')).textContent = key;
      reglagesBrouillon(group, field.properties, values[key] ||= {});
      parent.append(group);
      continue;
    }
    const label = document.createElement('label');
    label.textContent = key.replace(/([A-Z])/g, ' $1');
    const input = document.createElement(field.enum ? 'select' : 'input');
    const numeric = ['integer', 'number'].includes(field.type);
    if (field.enum) field.enum.forEach(v => input.add(new Option(v, v)));
    else if (numeric) Object.assign(input, {type:'number', step:field.type === 'integer' ? '1' : 'any', min:field.minimum, max:field.maximum});
    else if (key === 'color') input.type = 'color';
    else if (field.maxLength) Object.assign(input, {minLength:field.minLength, maxLength:field.maxLength});
    input.name = key;
    input.required = true;
    input.value = values[key] ?? field.default ?? (numeric && field.minimum <= 0 && field.maximum >= 0 ? 0 : '');
    input.oninput = () => { values[key] = numeric ? input.valueAsNumber : input.value; };
    label.append(input);
    parent.append(label);
  }
}
async function revoirBrouillon(id) {
  const revisionTache = itemDe(id)?.revision;
  if (!Number.isSafeInteger(revisionTache)) throw Error(texteAccueil('Recharge la carte pour obtenir sa révision.', 'Reload the card to get its revision.'));
  const url = '/api/taches/' + encodeURIComponent(id) + '/brouillon';
  const {titre, etat, revision, proof, settings, controls} = await api(url);
  const fichier = ext => url + '.' + ext + '?sha256=' + proof.sha256;
  const d = document.createElement('dialog');
  d.className = 'revue-brouillon';
  d.innerHTML = '<header><b>' + esc(titre) + ' · r' + revision + '</b><button class="bouton" aria-label="' + esc(tl('accueil.wl.fermerRevue')) + '">×</button></header>' +
    '<model-viewer camera-controls shadow-intensity="1" alt="' + esc(titre) + '"></model-viewer>' +
    '<footer><a download="' + esc(proof.glb) + '" href="' + fichier('glb') + '">GLB</a><a download="' + esc(proof.companion) + '" href="' + fichier('json') + '">JSON</a>' +
    (etat === 'finie' ? '<button class="bouton" disabled>' + esc(tl('accueil.mur.valider')) + '</button>' : '') + '</footer>' +
    '<details><summary>' + esc(tl('accueil.wl.corriger')) + '</summary><form><div class="champs"></div>' +
    '<label>' + esc(tl('accueil.wl.motif')) + '<textarea maxlength="1200" required></textarea></label>' +
    '<button class="bouton">' + esc(tl('accueil.wl.reviser')) + '</button></form></details><p role="alert"></p>';
  const error = d.querySelector('[role=alert]'), ok = d.querySelector('footer button'), model = d.querySelector('model-viewer');
  d.querySelector('header button').onclick = () => d.close();
  d.onclose = () => d.remove();
  document.body.append(d);
  d.showModal();
  reglagesBrouillon(d.querySelector('.champs'), controls, settings);
  const fail = () => { error.textContent = tl('accueil.wl.apercuErreur'); };
  model.addEventListener('error', fail);
  model.addEventListener('load', () => { if (ok) ok.disabled = false; });
  model.setAttribute('src', fichier('glb'));
  if (!customElements.get('model-viewer')) import('/model-viewer.min.js').catch(fail);
  async function envoyer(approve) {
    const send = d.querySelector('form button');
    if (send.disabled) return;
    send.disabled = true;
    try {
      if (approve) {
        const r = await api('/api/wishlist/geste', {id, action:'valider', revision:revisionTache, sha256:proof.sha256, appareil:appareil()});
        memoriserGeste(r.entree);
      } else {
        await api(url, {sha256:proof.sha256, settings, reason:d.querySelector('textarea').value});
      }
      d.close();
      await chargerWishlist(true);
      rendreMur();
    } catch (e) { error.textContent = e.message; send.disabled = false; }
  }
  if (ok) ok.onclick = () => envoyer(true);
  d.querySelector('form').onsubmit = e => { e.preventDefault(); envoyer(false); };
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-brouillon]');
  if (b) revoirBrouillon(b.dataset.brouillon).catch(e => toast(e.message, 5000));
});
$('colonnes').addEventListener('click', e => {
  const el = e.target.closest('.carte-wl'); if (!el || el.classList.contains('part')) return;
  if (e.target.closest('.crochet')) {
    if (el.dataset.col === 'avalider') return trier(el, 'valider', 'droite');
    const ch = el.querySelector('.choix');
    document.querySelectorAll('.carte-wl .choix:not([hidden])').forEach(x => {
      if (x === ch) return;
      x.hidden = true;
      x.closest('.carte-wl').querySelector('.crochet').setAttribute('aria-expanded', 'false');
    });
    ch.hidden = !ch.hidden;
    el.querySelector('.crochet').setAttribute('aria-expanded', !ch.hidden);
    return;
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
const majAideTri = () => {
  $('aideTri').textContent = texteAccueil('✓ pour trier. Examine la livraison avant de valider.', '✓ to sort. Review the delivery before approving.');
};
majAideTri();
// Décisions actives et historique récent partagé. Seul un numéro explicite peut être annulé.
const RESO_TXT = r => r.statut === 'resolue' ? tl('accueil.arch.carte', { cle: r.cle }) + (r.via && r.via !== 'id' && r.via !== 'cle_v2' ? ' (' + tl('accueil.arch.via', { via: r.via }) + ')' : '')
  : r.statut === 'archivee' ? tl('accueil.arch.sorti') : r.statut === 'annulee' ? '' : '⚠️ ' + tl('accueil.arch.ambigue', { raison: r.raison });
function montrerArchives(oui) {
  $('archivesWl').hidden = !oui; $('colonnes').hidden = oui; $('ongletsWl').classList.toggle('cache-archives', oui);
  $('voirArchives').setAttribute('aria-pressed', oui);
  const titre = texteAccueil('Historique des décisions', 'Decision history');
  $('voirArchives').textContent = oui ? '📋 ' + tl('accueil.arch.retour') : '🗄️ ' + texteAccueil('Décisions', 'Decisions');
  $('archivesWl').setAttribute('aria-label', titre);
  $('archivesWl').querySelector('h3 span').textContent = titre;
  if (oui) chargerArchives(true);
}
$('voirArchives').onclick = () => montrerArchives($('archivesWl').hidden);
let archivesT = 0, lectureArchives = 0, journalCommun = null, filtreArchives = 'actives', limiteArchives = 40;
function afficherArchives() {
  if (!journalCommun) return;
  const { actives, recentes, suite, total } = journalCommun;
  const q = normaliserRecherche($('rechercheWl').value.trim());
  const toutes = filtreArchives === 'actives' ? actives : filtreArchives === 'ici' ? [...gestesIci.values()].reverse() : recentes;
  const lignes = toutes.filter(e => correspond(e, q));
  const filtres = [['actives', texteAccueil('Actives', 'Active'), actives.length],
    ['ici', texteAccueil('Cet onglet', 'This tab'), gestesIci.size], ['journal', texteAccueil('Journal partagé', 'Shared log'), total]];
  $('resumeArchives').textContent = texteAccueil('Gestes chargés', 'Actions loaded') + ' · ' + recentes.length + ' / ' + total;
  const nav = $('fichierJournal') || $('archivesWl').querySelector('.mention');
  nav.parentElement.querySelectorAll('[data-i18n^="accueil.page.mentionArchives"]').forEach(x => x.hidden = true);
  const filtre = nav.contains(document.activeElement) ? document.activeElement.dataset.filtre : null;
  nav.innerHTML = filtres.map(([k, nom, n]) => '<button type="button" class="bouton bouton-doux" data-filtre="' + k + '" aria-pressed="' +
    (k === filtreArchives) + '">' + nom + ' · ' + n + '</button>').join(' ');
  nav.querySelectorAll('button').forEach(b => {
    b.onclick = () => { filtreArchives = b.dataset.filtre; limiteArchives = 40; $('listeArchives').scrollTop = 0; afficherArchives(); };
    if (b.dataset.filtre === filtre) b.focus({ preventScroll: true });
  });
  const numeros = new Set(actives.map(e => e.n));
  const html = lignes.slice(0, limiteArchives).map(e =>
    '<li class="arch' + (e.annulee_par ? ' annulee' : '') + (e.action === 'annuler' ? ' annulation' : '') + '" data-cle="' + brutAccueil(e.n) + '"><b>#' + brutAccueil(e.n) + ' · ' +
    brutAccueil(GESTE_TXT[e.action] || e.action) + (e.action === 'annuler' ? ' ' + esc(tl('accueil.arch.duN', { n: e.annule })) : '') + '</b> ' +
    '<span class="id">' + brutAccueil(e.id) + '</span> ' + brutAccueil(e.titre) +
    '<span class="sec">' + brutAccueil([e.auteur, e.appareil, dateActivite(e.le), e.section,
      e.annulee_par && tl('accueil.arch.annulePar', { n: e.annulee_par }), e.resolution && RESO_TXT(e.resolution)].filter(Boolean).join(' · ')) + '</span>' +
    (e.id ? boutonFiche(e.id) : '') + (numeros.has(e.n) && e.revision === e.n ? ' <button class="remettre" data-n="' + e.n + '">↩︎ ' + esc(tl('accueil.arch.remettre')) + '</button>' : '') + '</li>').join('');
  const reste = lignes.length - limiteArchives;
  const precedent = filtreArchives === 'journal' && suite && reste <= 0
    ? '<li><button class="bouton" data-avant>' + texteAccueil('Charger les gestes précédents', 'Load older actions') + '</button></li>' : '';
  actualiserListe($('listeArchives'), (html || '<li>' + esc(tl('accueil.arch.aucun')) + '</li>') + precedent +
    (reste > 0 ? '<li><button class="bouton" data-suite>' + esc(tl('accueil.wl.voirPlus', { n: Math.min(40, reste), reste })) + '</button></li>' : ''));
}
async function chargerArchives(force, plus = false) {
  if (!force && Date.now() - archivesT < 800) return;
  const numero = ++lectureArchives; archivesT = Date.now();
  try {
    const j = await api('/api/wishlist/journal');
    if (numero !== lectureArchives) return;
    if (!j.ok) throw Error(j.erreur || tl('accueil.wl.injoignable'));
    const entrees = j.entrees || [];
    let suite = j.suite;
    const recentes = suite ? entrees.filter(e => e.n >= suite) : entrees.slice();
    // Les actualisations conservent la profondeur déjà consultée. Le journal
    // par défaut et le Babillard ne demandent que la première page.
    const voulu = (journalCommun?.recentes.length || 0) + (plus ? 1 : 0);
    while (suite && recentes.length < voulu) {
      const page = await api('/api/wishlist/journal?avant=' + suite);
      if (numero !== lectureArchives) return;
      if (!page.ok || (page.suite && page.suite >= suite)) throw Error(page.erreur || tl('accueil.wl.injoignable'));
      recentes.push(...page.entrees);
      suite = page.suite;
    }
    if (plus) limiteArchives += 40;
    const decisions = Array.isArray(j.actives) ? j.actives : entrees;
    const actives = decisions.filter(e => e.action !== 'annuler' && e.active !== false && !e.annulee_par && e.id && Number.isSafeInteger(e.n) && e.n > 0);
    journalCommun = { actives, recentes, suite, total: j.total ?? recentes.length };
    for (const e of entrees) if (e.annulee_par || e.active === false || e.revision > e.n) gestesIci.delete(e.n);
    majAnnuler();
    if (!$('archivesWl').hidden) afficherArchives();
  } catch (e) {
    if (numero !== lectureArchives) return;
    journalCommun = null;
    actualiserListe($('listeArchives'), '<li>⚠️ ' + brutAccueil(erreurEnvoi(e)) + '</li>');
  }
}
$('listeArchives').addEventListener('click', e => {
  if (e.target.closest('[data-avant]')) { chargerArchives(true, true); return; }
  if (e.target.closest('[data-suite]')) { limiteArchives += 40; afficherArchives(); return; }
  const b = e.target.closest('.remettre');
  if (b) annulerDecision(journalCommun?.actives.find(x => x.n === Number(b.dataset.n)), b);
});
montrerArchives(false);
setInterval(() => { if (wl.classList.contains('ouvert') && document.visibilityState === 'visible') chargerWishlist(true); }, 20000);

// ---------- Flux en direct (SSE /api/flux) et alertes des registres ----------
// Le serveur observe les registres (fs.watch + ronde de 500 ms) et pousse seulement ce qui change ; si le flux tombe,
// la page revient au relevé HTTP toutes les 20 s (majBureau, /api/conflits) jusqu'à ce qu'il revienne.
let conflitsServeur = [], idsVus = null, flux = null, fluxOk = false, secoursInitial = false;
window.__flux = { n: 0, dernier: null }; // pour les tests (latence)
function appliquerFlux(d) {
  if (d.complet || d.bots || d.rythme) ++lectureBureau;
  if (d.complet) majAgents();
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
    if (!d.complet || donneesWl) chargerWishlist(true);
    else if (donneesWl || wishlistEnCours) majCompteWl();
    else chargerWishlist(true).then(majCompteWl);
  }
  window.__flux.n++; window.__flux.dernier = { le: d.le, cause: d.cause, recu: Date.now(), bots: Object.keys(d.bots || {}) };
}
function demarrerFlux() {
  if (!window.EventSource || flux) return;
  flux = new EventSource('/api/flux');
  flux.addEventListener('bureau', e => { fluxOk = true; try { appliquerFlux(JSON.parse(e.data)); } catch (x) { /* message illisible : ignoré */ } });
  flux.addEventListener('conflits', e => { try { const d = JSON.parse(e.data); conflitsServeur = d.conflits || []; rendreConflits(); } catch (x) { /* ignoré */ } });
  flux.addEventListener('agents', majAgents);
  flux.addEventListener('tri', () => { majQuestions(); if (MUR.ouvert) majJournal(); if (wl.classList.contains('ouvert')) chargerWishlist(true); else chargerWishlist(true).then(majCompteWl); if (!$('archivesWl').hidden) chargerArchives(true); });
  flux.onerror = () => {
    fluxOk = false; // EventSource se reconnecte seul (retry 2 s)
    if (!bureauEtat && !secoursInitial) { secoursInitial = true; majBureau(); majConflits(); }
  };
}
function arreterFlux() { if (flux) { flux.close(); flux = null; fluxOk = false; } }
async function verifierCode() {
  if (!window.WORKSHOP_CODE) return;
  try {
    const r = await fetch('/api/version', { cache: 'no-store' });
    const d = await r.json();
    if (d && d.code && d.code !== window.WORKSHOP_CODE) {
      // Ne pas effacer une saisie en cours : on rechargera au prochain tour.
      const a = document.activeElement;
      if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && (a.value || a.tagName === 'SELECT')) return;
      if (a && a.isContentEditable) return;
      if ($('carteSouhait') || document.querySelector('dialog[open]') || DEMANDE.titre || SOUHAIT.idee || SOUHAIT.details || [...document.querySelectorAll('input[data-q]')].some(x => x.value)) return;
      location.reload();
    }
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
  if (!window.matchMedia || !window.matchMedia('(pointer: coarse)').matches) return;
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



// ---------- Horloge et démarrage ----------
function horloge() { $('horloge').textContent = new Date().toLocaleTimeString(LOC(), { hour: '2-digit', minute: '2-digit' }); }
horloge(); setInterval(horloge, 30000);
appliquerMouvement();
dessinerMonde();
demarrerCamera();
if (!SC) stylesWorkshopPrets().then(() => {
  demarrerCamera();
  marquerScenePrete();
  signalerScenePrete();
});
majVoyants(); setInterval(() => { if (document.visibilityState === 'visible' && !outilCourant) majVoyants(); }, 10000);
// Le flux en direct envoie tout l'état à la connexion ; HTTP ne sert que de secours.
rendreConflits(); demarrerFlux(); preparerGardeEcran();
if (!flux) { majBureau(); majConflits(); }
setInterval(() => { if (document.visibilityState === 'visible' && !fluxOk) { majBureau(); majConflits(); } }, 20000); // secours si le flux est coupé
setInterval(() => { if (document.visibilityState === 'visible') verifierCode(); }, 60000);
chargerWishlist(true).then(majCompteWl);
setInterval(() => { if (document.visibilityState === 'visible' && !fluxOk && !wl.classList.contains('ouvert')) chargerWishlist(true).then(majCompteWl); }, 60000);
// Lien direct vers le tiroir : #wishlist (tri), #wishlist/archives ; #outil/wishlist marche aussi.
function lienWishlist() { const m = /^#(?:outil\/)?wishlist(\/archives)?$/.exec(location.hash); if (!m) return false; ouvrirWishlist(true); montrerArchives(!!m[1]); return true; }
window.addEventListener('hashchange', lienWishlist);
if (lienWishlist()) { /* tiroir ouvert */ } else if (/^#(outil\/)?babillard$/.test(location.hash)) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => ouvrirMur()); } // ancien lien : la page unique (après la fin du script)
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

// ---------- Babillard du mur (passe BABILLARD-MUR, Proprietaire 23 nov. 2026) : UNE page, cinq sections navigables ----------
// Le liège de la scène (postes.js « babillard »), l'outil « babillard » des menus et les bulles ❓ ouvrent #mur.
// Données : routes déjà en place seulement (aucune nouvelle API, aucun fichier de données) :
//   Questions  GET /api/questions ; réponse POST /api/questions/<Q-…>/repondre { choix | texte }      (compte = questions.length)
//   Conflits   GET /api/conflits + flux SSE « conflits » (observateur ; lecture seule, un conflit part quand la cause est réglée)
//   À valider  colonne « À valider » du tiroir (GET /api/wishlist) ; fiche de revue puis validation ou correction (compte = nColonne)
//   Journal    GET /api/wishlist/journal (gestes de Proprietaire dans taches.db, le plus récent en haut)
//   Sommeil    statuts du bureau (/api/bureau + flux, taches.db) et le rythme de taches.db (lecture seule : le cadran de la scène change le mode)
// Les cinq sections gardent toutes leurs lignes, même sur téléphone.
var MUR = { questions: [], journal: [], vise: '', ouvert: false, attente: 0 };
const ICONES_QUESTION = { doublon: '🔁', contradiction: '⚖️', projet: '📁', destinataire: '🤖' };
const TYPE_QUESTION = new Proxy({}, { get: (o, k) => (ICONES_QUESTION[k] ? ICONES_QUESTION[k] + ' ' + tl('accueil.question.' + k) : undefined) });
let lectureQuestions = 0, lectureJournal = 0;
async function majQuestions() {
  const numero = ++lectureQuestions;
  try {
    const r = await api('/api/questions');
    if (numero !== lectureQuestions) return;
    MUR.questions = (r.questions || []).filter(q => !q.signal);
    MUR.erreurQuestions = false;
  } catch {
    if (numero !== lectureQuestions) return;
    MUR.erreurQuestions = true;
  }
  majMur();
}
async function majJournal() {
  const numero = ++lectureJournal;
  try {
    const j = await api('/api/wishlist/journal');
    if (numero !== lectureJournal) return;
    MUR.journal = (j.entrees || []).slice(0, 300);
  } catch { return; }
  majMur();
}
function aValider() { // exactement ce que montre la colonne « À valider » du tiroir (cartes déjà triées cachées)
  const l = (donneesWl && donneesWl.colonnes && donneesWl.colonnes.avalider) || [];
  return l.filter(i => !triable(i) || !decidee(i));
}
function comptesMur() {
  return { questions: MUR.questions.length, conflits: conflitsAffiches().length, avalider: donneesWl && donneesWl.ok ? nColonne('avalider') : 0 };
}
// Pastille du liège (T-000643, Proprietaire, 28 nov. 2026) : elle compte, et devient rouge, SEULEMENT ce qui attend Proprietaire = les validations et les vraies questions.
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
  fermerBulle(); ouvrirClasseur(false); ouvrirWishlist(false);
  MUR.vise = vise || ''; MUR.ouvert = true;
  afficherPanneau($('mur'), true, $('fermerMur'));
  if (vise) $('mur').querySelector('[data-sec="questions"] ul').scrollTop = 0;
  rendreMur();
  majQuestions(); majJournal(); majConflits(); chargerWishlist(true);
}
function fermerMur() { MUR.ouvert = false; MUR.vise = ''; afficherPanneau($('mur'), false); }
$('fermerMur').onclick = fermerMur;
window.addEventListener('resize', () => { if (MUR.ouvert) rendreMur(); });

function liQuestion(q) {
  const bot = q.type === 'bot', vise = q.id === MUR.vise;
  const titre = bot ? '❓ ' + (q.de || q.bot || tl('accueil.mur.unBot')) : (TYPE_QUESTION[q.type] || q.type);
  const texte = bot ? q.texte : '« ' + ((q.souhait && q.souhait.idee) || '') + ' » ' + (q.texte || '');
  return '<li data-id="' + esc(q.id) + '"' + (vise ? ' class="vise"' : '') + ' title="' + esc(texte + (q.contexte ? '\n\n' + q.contexte : '')) + '">' +
    '<div><b>' + esc(titre) + '</b> <small>' + esc(q.id) + (q.tache ? ' · ' + esc(q.tache) : '') + ' · ' + esc(heureCourte(q.quand)) + '</small></div>' +
    '<div class="note-tache">' + brutAccueil(texte) + '</div>' + (q.contexte ? '<div class="note-tache">' + brutAccueil(q.contexte) + '</div>' : '') +
    '<div class="gestes">' + (q.tache ? boutonFiche(q.tache) : '') +
    (q.choix || []).map(c => '<button class="bouton" type="button" data-q="' + esc(q.id) + '" data-choix="' + esc(c.cle) + '">' + esc(c.libelle) + '</button>').join('') +
    (bot ? '<input type="text" data-q="' + esc(q.id) + '" maxlength="4000" placeholder="' + esc(tl((q.choix || []).length ? 'accueil.mur.ouTesMots' : 'accueil.mur.taReponse')) + '" aria-label="' + esc(tl('accueil.mur.reponseA', { id: q.id })) + '">' +
      '<button class="bouton" type="button" data-q="' + esc(q.id) + '" data-libre="1">' + esc(tl('accueil.mur.repondre')) + '</button>' : '') + '</div></li>';
}
function liConflit(c) {
  return '<li class="' + niveauDe(c) + '" title="' + esc(regleTxt(c.regle, c.type) + (c.bot ? ' · ' + tl('accueil.mur.botProbable', { bot: c.bot }) : '') + ' · id ' + c.id) + '"><b>' + esc(TYPES_CONFLIT[c.type] || c.type) + '</b>' + (c.test ? ' <small>(test)</small>' : '') +
    '<div><code>' + esc(c.chemin) + '</code></div><small>' + (c.bot ? esc(c.bot) + ' · ' : '') + esc(tl('accueil.cli.depuis', { heure: heureCourte(c.depuis) })) + '</small></li>';
}
function liValider(i) {
  const ok = triable(i) && !i.brouillon;
  return '<li data-cle="' + brutAccueil(i.cle) + '"><div class="txt">' + (i.priorite === 1 ? '⚡ ' : '') +
    '<small>' + brutAccueil(numeroCarte(i)) + '</small> ' + brutAccueil(i.texte.replace(i.id || '¤', '').trim()) + '</div>' + extraitNote(i) +
    '<div class="gestes">' + boutonFiche(idTache(i), ok, ok ? ' data-cle="' + brutAccueil(i.cle) + '" data-geste="valider"' : '') +
    boutonBrouillon(i) + (i.bot ? '<small>' + brutAccueil(nomAgent(i.bot)) + '</small>' : '') + '</div></li>';
}
function liJournal(e) {
  return '<li' + (e.annulee_par ? ' class="annule"' : '') + ' title="' + esc((e.titre || '') + ' · ' + (e.appareil || '')) + '">' + esc(GESTE_TXT[e.action] || e.action) + ' · <b>' + esc(e.id || '') + '</b> ' +
    esc(e.titre || '') + ' <small>' + esc(heureCourte(e.le)) + '</small></li>';
}
const heureCourte = iso => { try { return new Date(iso).toLocaleString(LOC(), { timeZone: 'America/Toronto', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso || ''; } };
function rendreMur() {
  const m = $('mur'); if (!m || m.hidden) return;
  // Réponses en cours de frappe : gardées d'un rendu à l'autre ; on ne redessine pas sous le doigt.
  const saisies = Object.create(null); m.querySelectorAll('input[data-q]').forEach(x => { if (x.value) saisies[x.dataset.q] = x.value; });
  const focus = m.querySelector('input[data-q]:focus');
  const saisieActive = focus && !focus.disabled && MUR.questions.some(q => q.id === focus.dataset.q);
  const n = comptesMur(), sec = s => m.querySelector('.mur-sec[data-sec="' + s + '"]');
  const remplir = (s, nombre, items, li, vide) => {
    const el = sec(s), b = el.querySelector('h3 .n');
    if (b) { b.textContent = nombre; b.classList.toggle('zero', !nombre); }
    if (s === 'questions' && saisieActive) return;
    const ul = el.querySelector('ul');
    actualiserListe(ul, (s === 'questions' && MUR.erreurQuestions ? '<li role="alert">' + texteAccueil('Questions indisponibles. Données à vérifier.', 'Questions unavailable. Check again.') + '</li>' : '') +
      (items.length ? items.map(li).join('') : '<li class="vide">' + vide + '</li>'));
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
  if (r?.mode === 'pause' || r?.entree === false) {
    $('murRythme').textContent = (r.mode === 'pause' ? texteAccueil('Pause · urgences possibles', 'Pause · urgent tasks allowed') : '') +
      (r.entree === false ? texteAccueil(' 🔒 Dépôts limités', ' 🔒 Restricted submissions') : '');
  }
  $('murRythme').title = porteeRythme();
  if (!saisieActive) for (const x of m.querySelectorAll('input[data-q]')) if (Object.hasOwn(saisies, x.dataset.q)) x.value = saisies[x.dataset.q];
  brancherMur(m);
  ajusterMur(m);
}
// Conserver les listes entières. Chaque section reste navigable au clavier à hauteur réduite.
function ajusterMur(m) {
  m.querySelectorAll('.mur-sec').forEach(s => {
    const ul = s.querySelector('ul');
    ul.style.overflowY = 'auto';
    ul.tabIndex = ul.scrollHeight > ul.clientHeight ? 0 : -1;
    ul.setAttribute('aria-label', s.querySelector('h3').textContent.trim());
    s.querySelector('.mur-plus').hidden = true;
  });
}
function brancherMur(m) {
  m.querySelectorAll('[data-choix]').forEach(x => x.onclick = () => repondreQuestion(x.dataset.q, { choix: x.dataset.choix }));
  m.querySelectorAll('[data-libre]').forEach(x => x.onclick = () => {
    const t = x.closest('li').querySelector('input[data-q]'), v = t ? t.value.trim() : '';
    if (!v) { toast(tl('accueil.mur.reponseVide'), 3000); if (t) t.focus(); return; }
    repondreQuestion(x.dataset.q, { texte: v });
  });
  m.querySelectorAll('input[data-q]').forEach(x => { x.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const b = m.querySelector('[data-libre][data-q="' + x.dataset.q + '"]'); if (b) b.click(); } }; x.onblur = () => setTimeout(majMur, 0); });
}
const reponsesEnCours = new Set();
async function repondreQuestion(id, corps) {
  if (reponsesEnCours.has(id)) return;
  reponsesEnCours.add(id);
  $('mur').querySelectorAll('[data-q="' + id + '"]').forEach(x => { x.disabled = true; });
  try {
    const r = await api('/api/questions/' + encodeURIComponent(id) + '/repondre', corps);
    if (!r.ok) throw Error(r.erreur || texteAccueil('Réponse non confirmée.', 'Answer unconfirmed.'));
    toast('✅ ' + id + ' · ' + texteAccueil('Réponse enregistrée', 'Answer saved'), 5000);
    const x = $('mur').querySelector('input[data-q="' + id + '"]'); if (x) x.value = '';
    if (MUR.vise === id) MUR.vise = '';
    await majQuestions(); majBureau(); chargerWishlist(true).catch(() => {});
  } catch (e) { toast('⚠️ ' + erreurEnvoi(e), 5000); }
  finally {
    reponsesEnCours.delete(id);
    $('mur').querySelectorAll('[data-q="' + id + '"]').forEach(x => { x.disabled = false; });
  }
}
majQuestions();
setInterval(() => { if (document.visibilityState === 'visible') { majQuestions(); if (MUR.ouvert) majJournal(); } }, 30000);

// ---------- « ＋ Ajouter un souhait » (tiroir de la wishlist, t229e6e51d0, 22 nov. 2026) ----------
// Formulaire manuel du Workshop : on écrit l'idée, puis la carte la montre (idée, bot, projet) avec
// ✨ Wish, ⚡ Wish urgent, ✏️ Corriger (retour au texte) et Pas une tâche (rien n'est écrit). Seuls ✨ et ⚡ écrivent : POST /api/souhait,
// La réponse référence le souhait, la tâche de rattachement ou la question à traiter.
const SOUHAIT = { vue: 'edition', idee: '', details: '', projet: '', pour: '', envoi: false, msg: '', erreur: false, projets: null };
function cleBase(k) { return String(k || '').replace(/_/g, '-'); } // clé de la scène (mon_bot) -> clé de la base (mon-bot)
async function ouvrirCarteSouhait() {
  if (SOUHAIT.envoi) return rendreCarteSouhait();
  if (SOUHAIT.vue === 'fait') Object.assign(SOUHAIT, { idee: '', details: '' });
  Object.assign(SOUHAIT, { vue: 'edition', msg: '', erreur: false });
  if (!SOUHAIT.projets?.length) { try { SOUHAIT.projets = await projetsDisponibles(); } catch { SOUHAIT.projets = null; } }
  if (!SOUHAIT.projets?.length) { SOUHAIT.msg = projetIndisponible(); SOUHAIT.erreur = true; }
  rendreCarteSouhait();
}
function fermerCarteSouhait() {
  const c = $('carteSouhait'); if (!c) return;
  if (SOUHAIT.vue === 'edition') lireChampsSouhait();
  c.close(); c.remove();
  const b = $('ajouterSouhait');
  (corpsWl.inert || b.disabled ? poigneeWl : b).focus();
}
function lireChampsSouhait() {
  const v = id => ($(id) ? $(id).value : '');
  if ($('souhaitIdee')) Object.assign(SOUHAIT, { idee: v('souhaitIdee'), details: v('souhaitDetails'), projet: v('souhaitProjet'), pour: v('souhaitPour') });
}
function rendreCarteSouhait() {
  let c = $('carteSouhait');
  if (!c) {
    c = document.createElement('dialog'); c.id = 'carteSouhait';
    c.setAttribute('aria-labelledby', 'carteSouhaitTitre');
    c.setAttribute('closedby', 'any');
    c.oncancel = e => { e.preventDefault(); fermerCarteSouhait(); };
    c.addEventListener('keydown', parcourirPanneau);
    document.body.appendChild(c);
  }
  const projets = SOUHAIT.projets || [], projet = projets.some(p => p.cle === SOUHAIT.projet) ? SOUHAIT.projet : (projets[0] && projets[0].cle) || '';
  const msg = SOUHAIT.msg ? '<p class="msg-etat' + (SOUHAIT.erreur ? ' erreur' : '') + '" role="status">' + esc(SOUHAIT.msg) + '</p>' : '';
  if (SOUHAIT.vue === 'edition') {
    const bots = optionsAgents(SOUHAIT.pour);
    c.innerHTML = '<h3 id="carteSouhaitTitre">' + esc(tl('accueil.page.ajouterSouhait')) + '</h3><form id="formSouhait" class="demande" autocomplete="off">' +
      '<label>' + esc(tl('accueil.souhait.idee')) + '<input id="souhaitIdee" maxlength="20000" required placeholder="' + esc(tl('accueil.souhait.ideePh')) + '" value="' + brutAccueil(SOUHAIT.idee) + '"></label>' +
      '<label>' + esc(tl('accueil.souhait.details')) + '<textarea id="souhaitDetails" rows="3" placeholder="' + esc(tl('accueil.souhait.detailsPh')) + '">' + brutAccueil(SOUHAIT.details) + '</textarea></label>' +
      '<div class="ligne"><label>' + esc(tl('accueil.regles.projet')) + '<select id="souhaitProjet" required>' + optionsProjets(projets, SOUHAIT.projet) + '</select></label>' +
      '<label>' + esc(tl('accueil.demande.pour')) + '<select id="souhaitPour">' + bots + '</select></label></div>' +
      '<div class="actions"><button class="bouton" type="submit">' + esc(tl('accueil.souhait.voirCarte')) + '</button><button class="bouton" type="button" data-s="fermer">' + esc(tl('accueil.fermer')) + '</button></div></form>' + msg;
    $('souhaitDetails').value = SOUHAIT.details;
    $('formSouhait').oninput = $('formSouhait').onchange = lireChampsSouhait;
    $('formSouhait').onsubmit = e => { e.preventDefault(); lireChampsSouhait(); if (!SOUHAIT.idee.trim()) { SOUHAIT.msg = tl('accueil.souhait.ideeVide'); SOUHAIT.erreur = true; return rendreCarteSouhait(); } Object.assign(SOUHAIT, { vue: 'carte', msg: '', erreur: false }); rendreCarteSouhait(); };
  } else {
    const fait = SOUHAIT.vue === 'fait';
    const semblable = !fait && Object.values(donneesWl?.colonnes || {}).flat().find(i =>
      (!i.projet || i.projet === SOUHAIT.projet) && (i.reserve_pour || '') === SOUHAIT.pour &&
      !['validee', 'jetee'].includes(i.etat) && normaliserRecherche(i.texte).trim() === normaliserRecherche(SOUHAIT.idee).trim());
    c.innerHTML = '<h3 id="carteSouhaitTitre">' + (fait ? '🧞 ' + esc(tl('accueil.souhait.reponseGenie')) : esc(tl('accueil.souhait.taCarte'))) + '</h3>' +
      '<div class="carte-souhait-corps"><p class="idee">' + brutAccueil(SOUHAIT.idee) + '</p>' + (SOUHAIT.details ? '<p class="mention">' + brutAccueil(SOUHAIT.details) + '</p>' : '') +
      '<p class="mention">' + esc(tl('accueil.souhait.pour')) + ' <b>' + brutAccueil(destination(SOUHAIT.pour)) + '</b> · ' + esc(tl('accueil.souhait.projet')) + ' <b>' + esc((() => { const k = SOUHAIT.projet || projet; const p = (SOUHAIT.projets || []).find(x => x.cle === k); return p ? p.nom : k; })()) + '</b></p>' + (fait ? '' : '<p>' + texteAccueil('Un assistant doit consulter la file pour commencer. Un souhait proche peut compléter une tâche existante.', 'An assistant must check the queue to start. A similar wish can update an existing task.') + '</p>') + '</div>' + msg +
      (semblable ? '<p>' + texteAccueil('Même titre dans la file', 'Same title in the queue') + ' · ' + brutAccueil(numeroCarte(semblable)) + ' ' + boutonFiche(idTache(semblable)) + '</p>' : '') +
      (fait && SOUHAIT.cible ? boutonFiche(SOUHAIT.cible) : '') +
      (fait ? '<div class="actions"><button class="bouton" type="button" data-s="nouveau">＋ ' + esc(tl('accueil.souhait.autre')) + '</button><button class="bouton" type="button" data-s="fermer">' + esc(tl('accueil.fermer')) + '</button></div>'
        : '<div class="actions">' +
          '<button class="bouton" type="button" data-s="wish"' + (SOUHAIT.envoi ? ' disabled' : '') + '>✨ ' + texteAccueil('Envoyer', 'Send') + '</button>' +
          '<button class="bouton" type="button" data-s="urgent"' + (SOUHAIT.envoi ? ' disabled' : '') + '>⚡ ' + esc(tl('accueil.souhait.urgent')) + '</button>' +
          '<button class="bouton" type="button" data-s="corriger"' + (SOUHAIT.envoi ? ' disabled' : '') + '>✏️ ' + esc(tl('accueil.souhait.corriger')) + '</button>' +
          '<button class="bouton" type="button" data-s="pas"' + (SOUHAIT.envoi ? ' disabled' : '') + '>' + esc(tl('accueil.souhait.pas')) + '</button></div>');
  }
  c.querySelectorAll('[data-s]').forEach(b => b.onclick = () => gesteSouhait(b.dataset.s));
  poserX(c, fermerCarteSouhait);
  const titre = $('carteSouhaitTitre');
  titre.tabIndex = -1;
  const cible = $('souhaitIdee') || titre;
  cible.setAttribute('autofocus', '');
  if (!c.open) c.showModal();
  cible.focus();
}
async function gesteSouhait(g) {
  if (g === 'fermer') return fermerCarteSouhait();
  if (SOUHAIT.envoi) return;
  if (g === 'corriger') { Object.assign(SOUHAIT, { vue: 'edition', msg: '', erreur: false }); return rendreCarteSouhait(); }
  if (g === 'pas') { Object.assign(SOUHAIT, { idee: '', details: '', tentative: null }); toast(tl('accueil.souhait.pasToast')); return fermerCarteSouhait(); }
  if (g === 'nouveau') { Object.assign(SOUHAIT, { vue: 'edition', idee: '', details: '', msg: '', erreur: false }); return rendreCarteSouhait(); }
  if (SOUHAIT.vue !== 'carte' || (g !== 'wish' && g !== 'urgent')) return;
  Object.assign(SOUHAIT, { envoi: true, msg: tl('accueil.souhait.reflechit'), erreur: false }); rendreCarteSouhait();
  try {
    const { idee, details, projet, pour } = SOUHAIT;
    const r = await api('/api/souhait', avecDemandeId(SOUHAIT, { geste: g, idee: idee.trim(), details: details.trim(), projet, pour }));
    if (!r.ok || !r.resultat) throw Error(r.erreur || texteAccueil('Envoi non confirmé.', 'Delivery unconfirmed.'));
    const res = r.resultat || {}, quoi = tl(['nouvelle', 'fusionnee', 'ajoutee', 'question'].includes(res.resultat) ? 'accueil.souhait.res.' + res.resultat : 'accueil.souhait.res.fait');
    const cible = res.cible || res.id;
    Object.assign(SOUHAIT, { vue: 'fait', envoi: false, erreur: false, tentative: null, cible: res.resultat === 'question' ? null : cible,
      msg: (g === 'urgent' ? '⚡ ' : '') + [quoi, cible].filter(Boolean).join(' · ') });
    majQuestions();
    toast('🧞 ' + quoi);
    if (typeof chargerWishlist === 'function') chargerWishlist(true).then(() => { if (typeof majCompteWl === 'function') majCompteWl(); }).catch(() => {});
  } catch (e) { Object.assign(SOUHAIT, { envoi: false, msg: '⚠️ ' + erreurEnvoi(e), erreur: true }); }
  if ($('carteSouhait')) rendreCarteSouhait();
}
if ($('ajouterSouhait')) $('ajouterSouhait').onclick = () => { if (!$('ajouterSouhait').disabled) ouvrirCarteSouhait(); };

// ---------- Langue de l'interface (noyau/langue) : tout ce qui est construit en JS se redessine au changement ----------
// Le sélecteur et la synchronisation des onglets sont fournis par le module de langue.
Langue.surChangement(() => {
  // Conserver la valeur exacte, les deux sélections, le défilement et le champ actif.
  const actif = document.activeElement;
  const champs = [...document.querySelectorAll('#formDemande [id], #formSouhait [id]')].map(x => ({
    id: x.id, debut: x.selectionStart, fin: x.selectionEnd, sens: x.selectionDirection, haut: x.scrollTop, gauche: x.scrollLeft
  }));
  lireChampsSouhait(); lireDemande();
  document.title = outilCourant ? NOMS[outilCourant] + ' · ' + tl('accueil.page.titre') : tl('accueil.page.titre');
  try { dessinerMonde(); } catch (e) { console.error(e); } // étiquettes des postes, zones, objets et menus (bureau.js, scene.js)
  nommerColonnes(); majAideTri(); horloge(); majGardeEcran(); majPastilles(); majVoyants();
  montrerArchives(!$('archivesWl').hidden);
  rendreBureau(); rendreWishlist(); majMur();
  if (!$('bulle').hidden && $('bulle').dataset.bot) bulleBot($('bulle').dataset.bot, 'force'); else if (!$('bulle').hidden && $('bulle').querySelector('[data-copier]')) aide(); else if (!$('bulle').hidden) fermerBulle();
  if ($('carteSouhait')) rendreCarteSouhait();
  for (const champ of champs) {
    const x = $(champ.id);
    if (!x) continue;
    if (champ.debut != null) x.setSelectionRange(champ.debut, champ.fin, champ.sens);
    x.scrollTop = champ.haut; x.scrollLeft = champ.gauche;
  }
  const cible = actif.isConnected ? actif : $(actif.id);
  if (cible && cible !== document.body) cible.focus({ preventScroll: true });
  if (!$('contenuTiroir').hidden && tiroirCourant) { if (tiroirCourant === 'regles') ouvrirRegles(); else if (tiroirCourant === 'personnages') ouvrirPersonnages(); else ouvrirTiroir(tiroirCourant, ''); }
});
