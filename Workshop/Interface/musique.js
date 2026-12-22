// Musique du Workshop = le JUKEBOX DU BUREAU (passe JUKEBOX-BUREAU, 20 nov. 2026 ; remplace MUSIQUE-DOUCE, dont il garde le lecteur).
// Liste : chansons validées du Jukebox (GET /api/jukebox : pièce « retenu » ou demande de validation fermée par « valider »),
// audio servi par l'Accueil avec Range. Aucune chanson validée (ou route absente) : liste de repli = postes.js, section musique.
// Un seul élément audio, dans la page principale (la musique continue quand on change d'outil) ; fondus (3 s) ; volume bas par défaut.
// Les navigateurs bloquent la lecture automatique : elle démarre au premier clic, toucher ou touche du clavier.
// Objet jukebox de la scène (scene.js) ou le menu Tools : clic = panneau (liste à cocher et réordonner, lecture, suivante, précédente, aléatoire, boucle, volume).
// Plus de bouton 🎵 dans une colonne à gauche (Steve, 28 nov. 2026) : le son se gère ici.
// Choix retenus dans localStorage (atelier_musique : { on, volume, aleatoire, boucle, ordre, decoches }). Volume par Web Audio si possible (l'iPad ignore audio.volume).
(function () {
  const M = (window.POSTES && window.POSTES.musique) || {};
  const REPLI = (Array.isArray(M.pistes) ? M.pistes : []).map(p => ({ id: p.fichier, titre: p.titre, fichier: p.fichier }));
  const FONDU = Number(M.fondu) > 0 ? Number(M.fondu) : 3;
  const CLE = 'atelier_musique', BOUCLES = ['liste', 'une', 'non'];
  const lire = () => { try { return JSON.parse(localStorage.getItem(CLE)) || {}; } catch (e) { return {}; } };
  const m0 = lire();
  const etat = {
    on: m0.on !== false,
    volume: typeof m0.volume === 'number' ? Math.min(1, Math.max(0, m0.volume)) : (Number(M.volume) >= 0 ? Number(M.volume) : 0.25),
    aleatoire: !!m0.aleatoire, boucle: BOUCLES.includes(m0.boucle) ? m0.boucle : 'liste',
    ordre: Array.isArray(m0.ordre) ? m0.ordre.slice(0, 400) : [], decoches: Array.isArray(m0.decoches) ? m0.decoches.slice(0, 400) : [],
    source: 'repli', liste: REPLI, nValidees: 0,
    demarre: false, courant: null, histoire: [], sortie: false, jeton: 0, erreurs: 0,
  };
  const ecrire = () => { try { localStorage.setItem(CLE, JSON.stringify({ on: etat.on, volume: etat.volume, aleatoire: etat.aleatoire, boucle: etat.boucle, ordre: etat.ordre, decoches: etat.decoches })); } catch (e) { /* bloqué */ } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const audio = new Audio(); audio.preload = 'auto'; audio.id = 'musiqueFond';
  let ctx = null, gain = null, minuterie = 0;

  // ---------- Volume et fondus (Web Audio si possible, sinon audio.volume pas à pas) ----------
  function brancherWebAudio() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC(); gain = ctx.createGain(); gain.gain.value = audio.volume < 1 ? audio.volume : 0;
      ctx.createMediaElementSource(audio).connect(gain); gain.connect(ctx.destination);
      audio.volume = 1; if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { ctx = null; gain = null; }
  }
  function regler(cible, sec) {
    clearInterval(minuterie);
    cible = Math.min(1, Math.max(0, cible)); sec = Math.max(0.02, sec);
    if (gain) {
      const t = ctx.currentTime, g = gain.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(cible, t + sec);
      return;
    }
    const depart = audio.volume, t0 = performance.now();
    minuterie = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
      audio.volume = depart + (cible - depart) * k;
      if (k >= 1) clearInterval(minuterie);
    }, 50);
  }

  // ---------- Liste : ordre et cases retenus par chemin de fichier (valables pour la liste validée comme pour le repli) ----------
  function rangee() {
    const pos = new Map(etat.ordre.map((id, i) => [id, i]));
    return etat.liste.map((p, i) => [p, pos.has(p.id) ? pos.get(p.id) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  }
  const actives = () => rangee().filter(p => !etat.decoches.includes(p.id));
  const piste = id => etat.liste.find(p => p.id === id) || (etat.courantPiste && etat.courantPiste.id === id ? etat.courantPiste : null);
  function fixerOrdre(ids) { etat.ordre = ids.concat(etat.ordre.filter(id => !ids.includes(id))).slice(0, 400); ecrire(); }

  function idSuivante(auto) { // id de la suivante, ou null (fin de liste sans boucle, ou rien de coché)
    const l = actives(); if (!l.length) return null;
    if (auto && etat.boucle === 'une' && etat.courant && l.some(p => p.id === etat.courant)) return etat.courant;
    if (etat.aleatoire) { const c = l.filter(p => p.id !== etat.courant); return (c.length ? c : l)[Math.floor(Math.random() * (c.length || l.length))].id; }
    const r = rangee(), i = r.findIndex(p => p.id === etat.courant);
    for (let k = 1; k <= r.length; k++) {
      const j = i + k;
      if (j >= r.length && auto && etat.boucle === 'non') return null;
      const p = r[((j % r.length) + r.length) % r.length];
      if (!etat.decoches.includes(p.id)) return p.id;
    }
    return null;
  }

  function jouer(id, sansHistoire) {
    const p = piste(id); if (!p) return Promise.reject(new Error('aucune piste'));
    if (!sansHistoire && etat.courant && etat.courant !== id) { etat.histoire.push(etat.courant); if (etat.histoire.length > 50) etat.histoire.shift(); }
    etat.courant = id; etat.courantPiste = p; etat.sortie = false;
    if (gain) { gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.setValueAtTime(0, ctx.currentTime); } else { clearInterval(minuterie); audio.volume = 0; }
    audio.src = p.fichier;
    majTout();
    return audio.play().then(() => { etat.erreurs = 0; regler(etat.volume, FONDU); majTout(); });
  }
  function arreterFin() { etat.demarre = false; audio.pause(); majTout(); }
  function suivanteAuto() { if (!etat.on || !etat.demarre) return; const id = idSuivante(true); if (!id) return arreterFin(); jouer(id).catch(() => {}); }
  audio.addEventListener('timeupdate', () => {
    if (etat.sortie || !etat.on || !isFinite(audio.duration)) return;
    const reste = audio.duration - audio.currentTime;
    if (reste <= FONDU) { etat.sortie = true; regler(0, Math.max(0.1, reste)); }
  });
  audio.addEventListener('ended', suivanteAuto);
  audio.addEventListener('pause', majTout); audio.addEventListener('playing', majTout);
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src') || !etat.on) return;
    if (++etat.erreurs >= Math.max(1, actives().length)) { etat.demarre = false; majTout(); return; } // aucune piste lisible : on arrête sans boucler
    setTimeout(() => { const id = idSuivante(false); if (id && etat.on) jouer(id).catch(() => {}); }, 400);
  });

  // ---------- Allumer / couper, suivante, précédente ----------
  function demarrer(id) {
    brancherWebAudio();
    const j = ++etat.jeton;
    let p;
    if (id) p = jouer(id);
    else if (audio.getAttribute('src') && !audio.ended && etat.courant) p = audio.play().then(() => regler(etat.volume, FONDU));
    else { const n = idSuivante(false); p = n ? jouer(n) : Promise.reject(new Error('rien de coché')); }
    return p.then(() => { if (j === etat.jeton) { etat.demarre = true; majTout(); } }, () => { majTout(); /* geste refusé ou rien à jouer : on réessaiera au prochain */ });
  }
  function couper() {
    const j = ++etat.jeton;
    regler(0, 0.6);
    setTimeout(() => { if (j === etat.jeton) audio.pause(); }, 650);
    etat.demarre = false; majTout();
  }
  function basculer() {
    if (etat.on && !etat.demarre) return demarrer();
    etat.on = !etat.on; ecrire();
    if (etat.on) demarrer(); else couper();
    majTout();
  }
  function aller(id) { etat.on = true; ecrire(); return demarrer(id); }
  function suivante() { const id = idSuivante(false); if (id) aller(id); }
  function precedente() {
    if (etat.courant && audio.currentTime > 3) { audio.currentTime = 0; if (!etat.demarre || audio.paused) aller(); return; }
    let id = null;
    while (etat.histoire.length && !id) { const h = etat.histoire.pop(); if (piste(h) && !etat.decoches.includes(h)) id = h; }
    if (!id) { const r = actives(), i = r.findIndex(p => p.id === etat.courant); if (r.length) id = r[((i < 0 ? 0 : i) - 1 + r.length) % r.length].id; }
    if (id) { etat.on = true; ecrire(); demarrer(id).then(() => etat.histoire.pop()); } // le retour en arrière ne s'empile pas
  }

  // Premier geste n'importe où dans la page (le bouton 🎵 et le panneau gèrent leurs propres clics)
  function premierGeste(e) {
    if (!etat.on || etat.demarre) return;
    if (e.target && e.target.closest && e.target.closest('#jukeboxPanneau')) return;
    demarrer();
  }
  ['click', 'touchend', 'keydown'].forEach(t => document.addEventListener(t, premierGeste, true));

  // ---------- Liste des chansons validées (Accueil, /api/jukebox) ; repli sur la liste douce ----------
  function charger() {
    return fetch('/api/jukebox', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
      const l = j && Array.isArray(j.chansons) ? j.chansons.filter(c => c && c.id && c.fichier) : [];
      etat.nValidees = l.length; etat.source = l.length ? 'jukebox' : 'repli';
      etat.liste = l.length ? l.map(c => ({ id: c.fichier, titre: c.titre, fichier: c.fichier })) : REPLI;
      majTout();
    });
  }
  charger(); setInterval(() => { if (!document.hidden) charger(); }, 120000);

  // ---------- Affichage : objet de la scène, bouton du HUD, panneau ----------
  const joue = () => etat.on && etat.demarre && !audio.paused;
  function titreCourant() {
    const p = etat.courantPiste;
    if (!etat.on) return tl('accueil.jk.coupee');
    if (joue() && p) return '♪ ' + p.titre;
    if (!actives().length) return tl('accueil.jk.aucuneCochee');
    return tl('accueil.jk.premierToucher');
  }
  function majTout() { majObjet(); majPanneau(); }
  function majObjet() {
    const g = document.querySelector('.sc-jukebox'); if (!g) return;
    g.classList.toggle('joue', joue());
    const t = g.parentNode.querySelector('title');
    if (t) t.textContent = tl('accueil.objet.jukebox') + ' · ' + titreCourant();
  }
  setInterval(majObjet, 3000); // la scène peut être redessinée : on y remet l'état

  // ---------- Panneau du jukebox ----------
  let pan = null;
  const LIB_BOUCLE = { liste: ['🔁', 'accueil.jk.boucleListe'], une: ['🔂', 'accueil.jk.boucleUne'], non: ['➡️', 'accueil.jk.boucleNon'] };
  function creerPanneau() {
    pan = document.createElement('div'); pan.id = 'jukeboxPanneau'; pan.hidden = true;
    pan.setAttribute('role', 'dialog'); pan.setAttribute('data-i18n-attr', 'aria-label:accueil.objet.jukebox'); pan.setAttribute('aria-label', tl('accueil.objet.jukebox'));
    pan.innerHTML = '<div class="jk-tete"><b>🎵 Jukebox</b><button class="jk-x" data-c="fermer" data-i18n-attr="aria-label:accueil.fermer" aria-label="' + esc(tl('accueil.fermer')) + '">✕</button></div>' +
      '<p class="jk-source"></p><div class="jk-en-cours" aria-live="polite"></div>' +
      '<div class="jk-commandes"><button data-c="prec" data-i18n-attr="aria-label:accueil.jk.prec" aria-label="' + esc(tl('accueil.jk.prec')) + '">⏮</button><button data-c="lecture" class="jk-gros"></button><button data-c="suiv" data-i18n-attr="aria-label:accueil.jk.suiv" aria-label="' + esc(tl('accueil.jk.suiv')) + '">⏭</button>' +
      '<button data-c="alea" data-i18n-attr="aria-label:accueil.jk.alea" aria-label="' + esc(tl('accueil.jk.alea')) + '">🔀</button><button data-c="boucle"></button></div>' +
      '<label class="jk-volume"><span aria-hidden="true">🔈</span><input type="range" min="0" max="100" step="1" aria-label="Volume"><span aria-hidden="true">🔊</span></label>' +
      '<ol class="jk-liste"></ol>';
    document.body.appendChild(pan);
    const r = pan.querySelector('input[type=range]');
    r.addEventListener('input', () => {
      etat.volume = r.value / 100; ecrire();
      if (etat.on && etat.demarre && !etat.sortie) regler(etat.volume, 0.15);
    });
    pan.addEventListener('click', e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      const c = b.dataset.c, li = b.closest('li'), id = li && li.dataset.id;
      if (c === 'fermer') return fermerPanneau();
      if (c === 'lecture') basculer();
      else if (c === 'suiv') suivante();
      else if (c === 'prec') precedente();
      else if (c === 'alea') { etat.aleatoire = !etat.aleatoire; ecrire(); }
      else if (c === 'boucle') { etat.boucle = BOUCLES[(BOUCLES.indexOf(etat.boucle) + 1) % 3]; ecrire(); }
      else if (c === 'jouer' && id) { if (etat.decoches.includes(id)) etat.decoches = etat.decoches.filter(x => x !== id); ecrire(); aller(id); }
      else if ((c === 'haut' || c === 'bas') && id) {
        const ids = rangee().map(p => p.id), i = ids.indexOf(id), j = i + (c === 'haut' ? -1 : 1);
        if (j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]]; fixerOrdre(ids);
        majPanneau(); const n = pan.querySelector('li[data-id="' + CSS.escape(id) + '"] [data-c="' + c + '"]'); if (n) n.focus();
        return;
      }
      majTout();
    });
    pan.addEventListener('change', e => {
      const x = e.target.closest('input[type=checkbox]'); if (!x) return;
      const id = x.closest('li').dataset.id;
      etat.decoches = x.checked ? etat.decoches.filter(d => d !== id) : etat.decoches.concat(id);
      ecrire(); majTout();
    });
    // Glisser par la poignée ⠿ (souris et doigt : événements pointer, pas le glisser-déposer HTML qui ne marche pas au doigt sur l'iPad)
    pan.addEventListener('pointerdown', e => {
      const h = e.target.closest('.jk-poignee'); if (!h) return;
      e.preventDefault();
      const li = h.closest('li'), ol = li.parentNode; li.classList.add('glisse'); h.setPointerCapture(e.pointerId);
      const bouger = ev => {
        const sous = [...ol.children].find(x => x !== li && (() => { const b = x.getBoundingClientRect(); return ev.clientY >= b.top && ev.clientY <= b.bottom; })());
        if (!sous) return;
        const b = sous.getBoundingClientRect();
        ol.insertBefore(li, ev.clientY < b.top + b.height / 2 ? sous : sous.nextSibling);
      };
      const finir = () => { h.removeEventListener('pointermove', bouger); li.classList.remove('glisse'); fixerOrdre([...ol.children].map(x => x.dataset.id)); majPanneau(); };
      h.addEventListener('pointermove', bouger);
      h.addEventListener('pointerup', finir, { once: true }); h.addEventListener('pointercancel', finir, { once: true });
    });
    // Clic dehors : accueil.js ferme le panneau sans ouvrir l'objet dessous (et un glisser ne ferme pas).
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pan.hidden) { fermerPanneau(); e.stopPropagation(); } }, true);
  }
  function majPanneau() {
    if (!pan || pan.hidden) return;
    pan.querySelector('.jk-source').innerHTML = etat.source === 'jukebox'
      ? tl(etat.nValidees > 1 ? 'accueil.jk.nValidees' : 'accueil.jk.uneValidee', { n: '<b>' + etat.nValidees + '</b>' })
      : tl('accueil.jk.repli');
    pan.querySelector('.jk-en-cours').textContent = titreCourant();
    const lec = pan.querySelector('[data-c="lecture"]'), j = joue();
    lec.textContent = j ? '⏸' : '▶'; lec.setAttribute('aria-label', tl(j ? 'accueil.jk.pause' : 'accueil.jk.lecture'));
    const a = pan.querySelector('[data-c="alea"]'); a.setAttribute('aria-pressed', String(etat.aleatoire)); a.title = tl(etat.aleatoire ? 'accueil.jk.aleaOui' : 'accueil.jk.aleaNon');
    const bo = pan.querySelector('[data-c="boucle"]'); bo.textContent = LIB_BOUCLE[etat.boucle][0]; bo.title = tl(LIB_BOUCLE[etat.boucle][1]); bo.setAttribute('aria-label', bo.title);
    bo.setAttribute('aria-pressed', String(etat.boucle !== 'non'));
    const r = pan.querySelector('input[type=range]'); if (document.activeElement !== r) r.value = Math.round(etat.volume * 100);
    const ol = pan.querySelector('.jk-liste'), l = rangee();
    if (ol.querySelector('.glisse')) return;
    ol.innerHTML = l.map((p, i) => '<li data-id="' + esc(p.id) + '" class="' + (p.id === etat.courant ? 'courant' : '') + (etat.decoches.includes(p.id) ? ' decoche' : '') + '">' +
      '<span class="jk-poignee" aria-hidden="true" title="' + esc(tl('accueil.jk.glisser')) + '">⠿</span>' +
      '<input type="checkbox"' + (etat.decoches.includes(p.id) ? '' : ' checked') + ' aria-label="' + esc(tl('accueil.jk.dansBoucle', { titre: p.titre })) + '">' +
      '<button class="jk-titre" data-c="jouer" title="' + esc(tl('accueil.jk.jouer')) + '">' + (p.id === etat.courant && j ? '♪ ' : '') + esc(p.titre) + '</button>' +
      '<button class="jk-fl" data-c="haut" aria-label="' + esc(tl('accueil.jk.monter')) + '"' + (i ? '' : ' disabled') + '>▲</button><button class="jk-fl" data-c="bas" aria-label="' + esc(tl('accueil.jk.descendre')) + '"' + (i < l.length - 1 ? '' : ' disabled') + '>▼</button></li>').join('');
  }
  function placerPanneau() {
    const o = document.querySelector('[data-el="jukebox"]'), W = innerWidth, H = innerHeight, l = pan.offsetWidth, h = pan.offsetHeight;
    let x = 20, y = 80;
    if (o) { const b = o.getBoundingClientRect(); x = b.right + 16; y = b.top + b.height / 2 - h / 2; if (x + l > W - 10) x = b.left - l - 16; }
    pan.style.left = Math.max(10, Math.min(W - l - 10, x)) + 'px'; pan.style.top = Math.max(70, Math.min(H - h - 10, y)) + 'px';
  }
  function ouvrirPanneau() {
    if (!pan) creerPanneau();
    if (!pan.hidden) return fermerPanneau();
    pan.hidden = false; majPanneau(); placerPanneau(); charger().then(placerPanneau);
  }
  function fermerPanneau() { if (pan) pan.hidden = true; }

  window.MUSIQUE = { etat, audio, basculer, demarrer, couper, suivante, precedente, ouvrirPanneau, fermerPanneau, charger, majTout };
  if (window.Langue) Langue.surChangement(majTout); // langue de l'interface : objet et panneau redessinés
})();
