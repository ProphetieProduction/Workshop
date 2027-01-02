// Aides client communes des outils du Workshop (inclure avec <script src="/workshop.js"></script>)
// Textes : langue de l'interface (noyau/langue, clés commun.*) si /langue/langue.js est chargé avant ; sinon le texte de repli.
function tc(cle, repli, vars) { if (window.Langue) return Langue.t(cle, vars); return String(repli).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m)); }
const $ = id => document.getElementById(id);
function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function toast(t, ms) { const e = $('toast'); if (!e) return; e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', ms || 3000); }
async function api(u, body) {
  const r = await fetch(u, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  let j = {}; try { j = await r.json(); } catch (e) { /* vide */ }
  if (!r.ok) {
    if (r.status === 404 && String(u).startsWith('/api/')) throw new Error(tc('commun.serveurAncien', "le serveur est plus ancien que la page : clique sur « Quitter », puis relance l'outil"));
    throw new Error(j.erreur || ('HTTP ' + r.status));
  }
  return j;
}
function fichierEnBase64(file) {
  return new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => mal(new Error(tc('commun.lectureImpossible', 'lecture impossible'))); r.readAsDataURL(file); });
}
function urlFichier(chemin) { return (window.WORKSHOP_MODULE || '') + '/fichier?chemin=' + encodeURIComponent(chemin); } // dans le Workshop : par le module de l'outil
setInterval(() => fetch('/api/ping').catch(() => {}), 5000); fetch('/api/ping').catch(() => {});

// Dictée commune : maintenir Ctrl + Espace dans un champ de texte, parler, relâcher (reconnaissance vocale de Chrome ;
// peut passer par un service en ligne ; la dictée locale Whisper est prévue). Aucune espace n'est tapée.
(function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, on = false, debut = 0, txt = '', cible = null, annule = false;
  function bulle(t, show) {
    let d = document.getElementById('dicteeAt');
    if (!d) { d = document.createElement('div'); d.id = 'dicteeAt'; d.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#000d;color:#fff;padding:10px 20px;border-radius:999px;display:none;max-width:80vw;z-index:50'; document.body.appendChild(d); }
    d.style.display = show ? 'block' : 'none'; if (t !== undefined) d.textContent = t;
  }
  function debutD() {
    if (on) return;
    if (!SR) { toast(tc('commun.dictee.indispo', 'Dictée indisponible dans ce navigateur (utilise Chrome).'), 3500); return; }
    const ae = document.activeElement;
    cible = (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !ae.disabled && ae.type !== 'checkbox') ? ae : null;
    if (!cible) { toast(tc('commun.dictee.champ', "Clique d'abord dans le champ où écrire, puis maintiens Ctrl + Espace."), 3500); return; }
    on = true; annule = false; debut = Date.now(); txt = '';
    bulle(tc('commun.dictee.ecoute', "🎙 J'écoute… relâche Ctrl + Espace"), true);
    rec = new SR(); rec.lang = window.Langue && Langue.code === 'fr' ? 'fr-CA' : 'en-US'; rec.interimResults = true; rec.continuous = true;
    rec.onresult = e => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; txt = t; bulle('🎙 ' + t, true); };
    rec.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast(tc('commun.dictee.micro', "Dictée : le micro est refusé. Clique sur le cadenas à gauche de l'adresse, autorise le micro, puis réessaie."), 9000);
      else if (e.error === 'audio-capture') toast(tc('commun.dictee.aucunMicro', 'Dictée : aucun micro détecté.'), 5000);
      else if (e.error === 'network') toast(tc('commun.dictee.reseau', "Dictée : la reconnaissance vocale de Chrome a besoin d'Internet."), 5000);
      else if (e.error !== 'no-speech' && e.error !== 'aborted') toast(tc('commun.dictee.erreur', 'Dictée : {e}', { e: e.error }), 4000);
    };
    rec.onend = () => {
      if (!on) return; on = false; bulle(undefined, false);
      const t = txt.trim(); if (annule || !t || !cible) return;
      const el = cible; cible = null;
      const s = el.selectionStart == null ? el.value.length : el.selectionStart, f = el.selectionEnd == null ? s : el.selectionEnd;
      const avant = el.value.slice(0, s), apres = el.value.slice(f), sep = (avant && !/\s$/.test(avant)) ? ' ' : '';
      el.value = avant + sep + t + apres; const pos = (avant + sep + t).length;
      try { el.setSelectionRange(pos, pos); } catch (x) { /* */ }
      el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); toast(tc('commun.dictee.fait', 'Dicté.'), 1500);
    };
    try { rec.start(); } catch (x) { on = false; bulle(undefined, false); toast(tc('commun.dictee.demarrage', 'Dictée : impossible de démarrer ({e}).', { e: x.message }), 4000); }
  }
  function finD() {
    if (!on || !rec) return;
    if (Date.now() - debut < 300) { annule = true; try { rec.abort(); } catch (x) { /* */ } return; }
    try { rec.stop(); } catch (x) { /* */ }
  }
  document.addEventListener('keydown', e => { if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); if (!e.repeat) debutD(); } });
  document.addEventListener('keyup', e => { if (on && (e.code === 'Space' || e.key === 'Control')) { e.preventDefault(); finD(); } });
})();

// En-tête commun : icône et nom de l'outil, crédits en un coup d'œil
const ICONES_OUTILS = { 'catalogue': 'Catalogue', 'soulforge': 'SoulForge', 'crazy threads': 'CrazyThreads', 'perfect motion': 'PerfectMotion', 'voice forge': 'VoiceForge', 'jukebox': 'Jukebox' };
async function enTete(titre) {
  const ic = ICONES_OUTILS[String(titre).toLowerCase()] || 'Workshop';
  if (!document.querySelector('link[rel=icon]')) { const l = document.createElement('link'); l.rel = 'icon'; l.href = '/icone/' + ic + '.ico'; document.head.appendChild(l); }
  let espace = null;
  try { espace = await api('/api/espace'); } catch (e) { /* */ }
  const h = document.createElement('header'); h.className = 'at';
  // Un outil sans arrêt (la liste de tâches) n'a pas de bouton Quitter : la route refuserait, et la page mentirait.
  const peutQuitter = !(espace && espace.sansArret);
  h.innerHTML = '<h1><img src="/icone/' + ic + '.ico" alt="" style="height:30px;vertical-align:middle;margin-right:10px;border-radius:6px">' + esc(titre) + '</h1><div class="esp" id="atEsp"></div><div class="perks" id="atPerks"></div>' +
    (peutQuitter ? '<button id="atQuit">' + esc(tc('commun.quitter', 'Quitter')) + '</button>' : '');
  document.body.insertBefore(h, document.body.firstChild);
  if (peutQuitter) $('atQuit').onclick = async () => { try { await api('/api/quitter', {}); } catch (e) { /* */ } document.body.innerHTML = '<p style="padding:30px">' + esc(tc('commun.serveurArrete', 'Serveur arrêté. Vous pouvez fermer cet onglet.')) + '</p>'; };
  if (espace) $('atEsp').textContent = tc('commun.catalogue', 'Catalogue : ') +String(espace.catalogue || '').replace(/^.*[\\/](Grok_Engine[\\/])/, '$1'); // tous les outils travaillent dans le même Catalogue
  try {
    const p = await api('/api/perks');
    $('atPerks').innerHTML = p.ok ? p.fournisseurs.map(f => esc(f.nom.split(' ')[0]) + ' <b>' + (f.solde === null ? '?' : f.solde) + '</b>' +
      (f.jours !== null ? ' <span class="' + (f.jours <= 3 ? 'urg' : f.jours <= 7 ? 'att' : '') + '">' + (f.jours < 0 ? tc('commun.expire', 'expiré') : tc('commun.jours', '{n} j', { n: f.jours })) + '</span>' : '')).join(' · ') : '';
  } catch (e) { /* */ }
  if (!$('toast')) { const t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
}

// =====================================================================================================
// KIT D'INTERFACE (additif) : modale, maintenir, pastilles, mémoire, champDossier, panneauStats, annulation.
// Mode d'emploi et noms exacts : noyau/LISEZMOI.md
// =====================================================================================================

// ---- Mémoire des derniers choix (localStorage protégé ; rien ne casse s'il est bloqué) ----
function memLire(cle, defaut) { try { const v = localStorage.getItem('atelier_' + cle); return v === null ? defaut : JSON.parse(v); } catch (e) { return defaut; } }
function memEcrire(cle, valeur) { try { localStorage.setItem('atelier_' + cle, JSON.stringify(valeur)); } catch (e) { /* bloqué */ } }

// ---- Fenêtre modale : remplace prompt() et confirm() ----
// modale({titre, texte, valeur, placeholder, multiligne, note:{obligatoire, etiquette, placeholder}, ok, annuler, danger})
//  -> Promise : null si annulé, sinon {valeur, note}. Sans champ ni note : {} (= confirmé).
//  Entrée confirme (Ctrl+Entrée dans un champ multiligne), Échap annule. Note obligatoire vide : la fenêtre reste ouverte.
function modale(o) {
  o = o || {};
  return new Promise(fini => {
    const avant = document.activeElement;
    const fond = document.createElement('div'); fond.className = 'at-modale';
    const aChamp = o.valeur !== undefined || o.placeholder !== undefined || o.multiligne;
    const n = o.note ? (o.note === true ? {} : o.note) : null;
    fond.innerHTML = '<div class="at-boite" role="dialog" aria-modal="true"><h2></h2><p class="at-texte dim"></p>' +
      (aChamp ? (o.multiligne ? '<textarea class="at-champ"></textarea>' : '<input type="text" class="at-champ">') : '') +
      (n ? '<label class="at-etiq"></label><textarea class="at-note"></textarea>' : '') +
      '<div class="at-err manque petit"></div><div class="ligne at-btns"><span class="gr"></span><button class="at-non"></button><button class="at-oui"></button></div></div>';
    const q = s => fond.querySelector(s);
    q('h2').textContent = o.titre || ''; q('.at-texte').textContent = o.texte || ''; if (!o.texte) q('.at-texte').style.display = 'none';
    const champ = q('.at-champ'), note = q('.at-note');
    if (champ) { champ.value = o.valeur || ''; champ.placeholder = o.placeholder || ''; }
    if (note) { q('.at-etiq').textContent = n.etiquette || (n.obligatoire ? tc('commun.noteObligatoire', 'Note (obligatoire)') : tc('commun.noteFacultative', 'Note (facultative)')); note.placeholder = n.placeholder || ''; }
    q('.at-non').textContent = o.annuler || tc('commun.annuler', 'Annuler'); q('.at-oui').textContent = o.ok || tc('commun.ok', 'OK');
    q('.at-oui').className = 'at-oui ' + (o.danger ? 'mal' : 'pri');
    function fermer(r) { document.removeEventListener('keydown', cle, true); fond.remove(); try { if (avant && avant.focus) avant.focus(); } catch (e) { /* */ } fini(r); }
    function valider() {
      if (n && n.obligatoire && !note.value.trim()) { q('.at-err').textContent = tc('commun.noteRequise', 'Une note est obligatoire.'); note.focus(); return; }
      fermer({ valeur: champ ? champ.value : undefined, note: note ? note.value.trim() : undefined });
    }
    function cle(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(null); }
      else if (e.key === 'Enter' && !e.isComposing) {
        const ta = e.target && e.target.tagName === 'TEXTAREA';
        if (e.target && e.target.tagName === 'BUTTON' && !e.target.classList.contains('at-oui')) return;
        if (ta && !e.ctrlKey) return;
        e.preventDefault(); e.stopPropagation(); valider();
      }
    }
    q('.at-non').onclick = () => fermer(null); q('.at-oui').onclick = valider;
    fond.addEventListener('mousedown', e => { if (e.target === fond) fermer(null); });
    document.addEventListener('keydown', cle, true);
    document.body.appendChild(fond);
    const f = champ || note || q('.at-oui'); f.focus(); if (f.select && champ) f.select();
  });
}
async function demander(titre, valeur, opt) { const r = await modale(Object.assign({ titre, valeur: valeur || '' }, opt || {})); return r === null ? null : r.valeur; }
async function confirmer(titre, texte, opt) { return (await modale(Object.assign({ titre, texte }, opt || {}))) !== null; }

// ---- Maintenir 2 s pour éliminer (anneau qui se remplit autour de la souris) ----
// maintenir(bouton, onFin, {ms=2000, aide}) ; un simple clic affiche l'aide. Fonctionne aussi au clavier (Entrée/Espace maintenu).
function maintenir(btn, onFin, opt) {
  opt = opt || {}; const ms = opt.ms || 2000;
  let an = document.getElementById('atAnneau');
  if (!an) { an = document.createElement('div'); an.id = 'atAnneau'; an.innerHTML = '<svg viewBox="0 0 72 72"><circle class="fond" cx="36" cy="36" r="28"/><circle class="tour" cx="36" cy="36" r="28"/></svg>'; document.body.appendChild(an); }
  let t = null, enCours = false;
  const place = (x, y) => { an.style.left = x + 'px'; an.style.top = y + 'px'; };
  function debut(x, y) {
    if (t || btn.disabled) return; enCours = true; place(x, y); an.style.setProperty('--duree', ms + 'ms'); an.style.display = 'block';
    an.classList.remove('go'); void an.getBoundingClientRect(); an.classList.add('go');
    t = setTimeout(() => { t = null; enCours = false; stop(); try { onFin(); } catch (e) { toast(tc('commun.erreur', 'Erreur : {e}', { e: e.message }), 5000); } }, ms);
  }
  function stop() { const court = !!t; clearTimeout(t); t = null; an.style.display = 'none'; an.classList.remove('go'); if (court && enCours) toast(opt.aide || tc('commun.maintenir', 'Maintiens le bouton {s} secondes pour confirmer.', { s: ms / 1000 }), 2500); enCours = false; }
  btn.addEventListener('pointerdown', e => { if (e.button === 0) debut(e.clientX, e.clientY); });
  btn.addEventListener('pointermove', e => { if (t) place(e.clientX, e.clientY); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
  btn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { const b = btn.getBoundingClientRect(); debut(b.left + b.width / 2, b.top + b.height / 2); } });
  btn.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') stop(); });
  btn.addEventListener('contextmenu', e => e.preventDefault());
}

// ---- Pastilles de suggestions cliquables (jamais de texte grisé ; rien n'est effacé) ----
// const maj = pastilles(conteneur, liste, {deja: () => [valeurs déjà prises], onChoisir: v => ...})
// Un clic appelle onChoisir(v) ; la pastille disparaît (elle est dans « déjà »). maj(nouvelleListe?) redessine.
function pastilles(el, liste, opt) {
  opt = opt || {}; el.classList.add('at-sug'); let L = liste || [];
  function maj(nouvelle) {
    if (nouvelle) L = nouvelle;
    const deja = new Set((opt.deja ? opt.deja() : []).map(x => String(x).trim().toLowerCase()));
    const reste = L.filter(v => !deja.has(String(v).trim().toLowerCase()));
    el.innerHTML = reste.map((v, i) => '<button type="button" class="at-pas" data-i="' + i + '">' + esc(opt.libelle ? opt.libelle(v) : v) + '</button>').join(''); // libelle : texte affiché (ex. traduit), la valeur reste v
    el.style.display = reste.length ? '' : 'none';
    el.onclick = e => { const b = e.target.closest('.at-pas'); if (!b) return; if (opt.onChoisir) opt.onChoisir(reste[+b.dataset.i]); maj(); };
  }
  maj(); return maj;
}
// Ajoute une valeur à un champ « a, b, c » sans rien effacer
function ajouterAuChamp(input, valeur) {
  const v = input.value.trim(); input.value = v ? v.replace(/,\s*$/, '') + ', ' + valeur : valeur;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---- Champ-dossier avec loupe à gauche (explorateur Windows) ----
// champDossier(input, {titre, cle, surChoix}) ; le dernier choix est repris (mémoire « cle ») si le champ est vide.
function champDossier(input, opt) {
  opt = opt || {};
  const w = document.createElement('div'); w.className = 'at-champdos'; input.parentNode.insertBefore(w, input); w.appendChild(input);
  const b = document.createElement('button'); b.type = 'button'; b.className = 'at-loupe'; b.title = tc('commun.choisirDossier', 'Choisir un dossier'); b.textContent = '🔍'; w.insertBefore(b, input);
  if (opt.cle && !input.value) { const m = memLire(opt.cle, ''); if (m) input.value = m; }
  b.onclick = async () => {
    b.disabled = true;
    try {
      const r = await api('/api/noyau/choisir-dossier', { titre: opt.titre || tc('commun.choisirDossier', 'Choisir un dossier') });
      if (r.chemin) { input.value = r.chemin; if (opt.cle) memEcrire(opt.cle, r.chemin); input.dispatchEvent(new Event('input', { bubbles: true })); if (opt.surChoix) opt.surChoix(r.chemin); }
    } catch (e) { toast(tc('commun.explorateur', 'Explorateur : {e}', { e: e.message }), 5000); }
    b.disabled = false;
  };
  input.addEventListener('change', () => { if (opt.cle && input.value.trim()) memEcrire(opt.cle, input.value.trim()); });
  return w;
}

// ---- Panneau Stats & contextes (stats, contextes, contextes interdits, tags) ----
// panneauStats(conteneur, article, {outil, type, surMaj}) ; article = {chemin, stats, contextes, contextes_interdits, tags}
// Enregistre via POST /api/noyau/stats (annulable). surMaj(resultat) est appelé après l'enregistrement.
async function panneauStats(el, a, opt) {
  opt = opt || {};
  const lst = x => (x || []).join(', '), st = o => Object.keys(o || {}).map(k => k + ' = ' + o[k]).join('\n');
  el.innerHTML = '<details class="at-stats"><summary></summary>' +
    '<label>' + esc(tc('commun.stats.tags', 'Tags (séparés par des virgules)')) + '</label><input type="text" data-k="tags"><div class="at-s" data-s="tags"></div>' +
    '<label>' + esc(tc('commun.stats.contextes', 'Contextes : où ça va')) + '</label><input type="text" data-k="ctx"><div class="at-s" data-s="ctx"></div>' +
    '<label>' + esc(tc('commun.stats.interdits', 'Contextes interdits : où ce serait bizarre')) + '</label><input type="text" data-k="non"><div class="at-s" data-s="non"></div>' +
    '<label>' + esc(tc('commun.stats.stats', 'Stats (une par ligne : nom = valeur)')) + '</label><textarea data-k="stats" placeholder="pv = 100"></textarea><div class="at-s" data-s="cles"></div>' +
    '<div class="ligne"><button class="pri" data-k="ok">' + esc(tc('commun.enregistrer', 'Enregistrer')) + '</button></div></details>';
  const g = k => el.querySelector('[data-k=' + k + ']'), s = k => el.querySelector('[data-s=' + k + ']');
  g('tags').value = lst(a.tags); g('ctx').value = lst(a.contextes); g('non').value = lst(a.contextes_interdits); g('stats').value = st(a.stats);
  const liste = k => g(k).value.split(',').map(x => x.trim()).filter(Boolean);
  const cles = () => g('stats').value.split('\n').map(l => l.split('=')[0].trim()).filter(Boolean);
  const resume = () => { const nb = Object.keys(a.stats || {}).length; el.querySelector('summary').textContent = tc('commun.stats.titre', 'Stats & contextes') + (nb || (a.contextes || []).length || (a.contextes_interdits || []).length ? tc('commun.stats.resume', ' · {s} stat(s) · {c} contexte(s) · {i} interdit(s)', { s: nb, c: (a.contextes || []).length, i: (a.contextes_interdits || []).length }) : tc('commun.stats.vide', ' (vide)')); };
  resume();
  let sug = { tags: [], contextes: [], contextes_interdits: [], cles_stats: [] };
  try { sug = await api('/api/noyau/suggestions' + (opt.type ? '?type=' + encodeURIComponent(opt.type) : '')); } catch (e) { /* sans suggestions */ }
  const majs = [
    pastilles(s('tags'), sug.tags, { deja: () => liste('tags'), onChoisir: v => ajouterAuChamp(g('tags'), v) }),
    pastilles(s('ctx'), sug.contextes, { deja: () => liste('ctx'), onChoisir: v => ajouterAuChamp(g('ctx'), v) }),
    pastilles(s('non'), sug.contextes_interdits, { deja: () => liste('non'), onChoisir: v => ajouterAuChamp(g('non'), v) }),
    pastilles(s('cles'), sug.cles_stats, { deja: cles, onChoisir: v => { const t = g('stats'); t.value = (t.value.trim() ? t.value.replace(/\s+$/, '') + '\n' : '') + v + ' = '; t.focus(); } })];
  el.addEventListener('input', () => majs.forEach(m => m()));
  g('ok').onclick = async () => {
    const stats = {}; for (const l of g('stats').value.split('\n')) { const i = l.indexOf('='); if (i > 0) { const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim(); if (k && v !== '') stats[k] = v; } }
    try {
      const r = await api('/api/noyau/stats', { outil: opt.outil, chemin: a.chemin, stats, contextes: liste('ctx'), contextes_interdits: liste('non'), tags: liste('tags') });
      Object.assign(a, { stats: r.stats, contextes: r.contextes, contextes_interdits: r.contextes_interdits, tags: r.tags });
      g('stats').value = st(a.stats); resume(); toast(tc('commun.enregistre', 'Enregistré.')); if (opt.surMaj) opt.surMaj(r);
    } catch (e) { toast(tc('commun.erreur', 'Erreur : {e}', { e: e.message }), 5000); }
  };
  return { relire: () => { g('tags').value = lst(a.tags); g('ctx').value = lst(a.contextes); g('non').value = lst(a.contextes_interdits); g('stats').value = st(a.stats); resume(); } };
}

// ---- Statut d'un article (annulable) : « à corriger » demande une note ; éliminer = statut, jamais une suppression ----
async function changerStatut(outil, chemin, statut, note) { return api('/api/noyau/statut', { outil, chemin, statut, note: note || '' }); }
async function corrigerAvecNote(outil, chemin, titre) {
  const r = await modale({ titre: titre || tc('commun.corriger.titre', 'À corriger'), texte: tc('commun.corriger.texte', "Qu'est-ce qui ne va pas ?"), note: { obligatoire: true, etiquette: tc('commun.noteObligatoire', 'Note (obligatoire)') }, ok: tc('commun.corriger.ok', 'Marquer à corriger') });
  if (!r) return null; return changerStatut(outil, chemin, 'a-corriger', r.note);
}

// ---- Annulation persistée (pile sur disque dans la liste de tâches) ----
// boutonAnnuler(bouton, outil, apres) : le bouton annule le dernier geste (fiches) ; bouton.maj() relit l'état.
// Le libellé d'un geste est écrit en français par le serveur (pile sur disque) : on traduit les connus à l'affichage
function libelleGeste(x) {
  const s = String(x || ''), m = s.match(/^statut (\S+)$/);
  if (m) return tc('commun.geste.statut', 'statut : {s}', { s: tc('catalogue.statut.' + m[1], m[1]) });
  const k = { 'modifier la pièce': 'modifierPiece', 'renommer': 'renommer', 'stats et contextes': 'stats' }[s];
  return k ? tc('commun.geste.' + k, s) : s;
}
function boutonAnnuler(btn, outil, apres) {
  async function maj() {
    try { const r = await api('/api/noyau/annuler?outil=' + encodeURIComponent(outil)); btn.disabled = !r.restant; btn.title = r.dernier ? tc('commun.annulerQuoi', 'Annuler : {x}', { x: libelleGeste(r.dernier) }) : tc('commun.rienAAnnuler', 'Rien à annuler'); } catch (e) { btn.disabled = true; }
  }
  btn.maj = maj;
  btn.onclick = async () => {
    try { const r = await api('/api/noyau/annuler', { outil }); toast(r.rien ? tc('commun.rienAAnnuler', 'Rien à annuler') + '.' : tc('commun.annule', 'Annulé : {x}', { x: libelleGeste(r.libelle) })); if (apres) await apres(r); } catch (e) { toast(tc('commun.erreur', 'Erreur : {e}', { e: e.message }), 5000); }
    maj();
  };
  maj(); return btn;
}
