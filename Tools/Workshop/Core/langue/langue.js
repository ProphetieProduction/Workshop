// Langue de l'interface (client commun du Workshop). Inclure EN PREMIER : <script src="/langue/langue.js"></script>
// Le serveur place devant ce fichier window.LANGUE_DICTS (tous les <code>.json) et window.LANGUE_SERVEUR (le choix commun).
// Anglais par défaut. Mode d'emploi : Outils/Workshop/LISEZMOI.md (section « Langue de l'interface »).
//
//   t('cle', { n: 3 })        texte dans la langue courante ({n} remplacé) ; repli : anglais, puis la clé elle-même
//   Langue.code               'en', 'fr'…
//   Langue.langues            [{ code, nom, court }] (construite depuis les dictionnaires : ajouter un .json suffit)
//   Langue.appliquer(racine)  data-i18n="cle" (texte), data-i18n-html="cle" (HTML), data-i18n-attr="title:cle;aria-label:cle2;placeholder:cle3"
//   Langue.choisir('fr')      change partout (choix commun côté serveur + localStorage), réapplique, événement window « langue »
//   Langue.selecteur(el)      fermé : « 🌐 EN » seul ; la liste des langues n'est créée qu'au clic
//   Langue.surChangement(fn)  fn(code) après chaque changement (pour redessiner le texte construit en JS)
'use strict';
(function (racine) {
  const CLE_LOCALE = 'atelier_langue';
  // ---------- Fonctions pures (testées par node : test-langue.js) ----------
  function remplir(s, vars) {
    if (!vars) return s;
    return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
  }
  function traduire(dicts, code, cle, vars) {
    const d = (dicts && dicts[code]) || {}, en = (dicts && dicts.en) || {};
    const v = typeof d[cle] === 'string' ? d[cle] : typeof en[cle] === 'string' ? en[cle] : cle;
    return remplir(v, vars);
  }
  function listeLangues(dicts) {
    return Object.keys(dicts || {}).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)))
      .map(c => { const m = (dicts[c] && dicts[c]._meta) || {}; return { code: c, nom: m.nom || c, court: m.court || c.toUpperCase() }; });
  }
  // « title:cle;aria-label:cle2 » -> [['title','cle'], ['aria-label','cle2']]
  function lireAttr(s) {
    return String(s || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf(':'); return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; }).filter(x => x[0] && x[1]);
  }
  // Choix unique de la langue : serveur, accueil et Workshop utilisent cette fonction.
  function resoudre(o) {
    o = o || {};
    const disponibles = o.langues || ['en', 'fr'];
    const valide = c => typeof c === 'string' && disponibles.includes(c);
    const enregistres = o.publique ? [o.local, o.serveur] : [o.serveur, o.local];
    for (const c of enregistres) if (valide(c)) return c;
    if (!o.publique) return 'en';
    const preferences = String(o.navigateur || '').split(',').map((s, i) => {
      const parties = s.trim().split(';');
      const poids = parties.slice(1).map(p => p.trim()).find(p => /^q=/i.test(p));
      return { code: parties[0].trim(), poids: poids ? Number(poids.slice(2)) : 1, i };
    }).filter(p => p.code && p.poids > 0);
    preferences.sort((a, b) => b.poids - a.poids || a.i - b.i);
    return preferences.length && /^fr(?:[-_]|$)/i.test(preferences[0].code) && valide('fr') ? 'fr' : 'en';
  }
  const pur = { remplir, traduire, listeLangues, lireAttr, resoudre };
  if (typeof module === 'object' && module.exports && typeof window === 'undefined') { module.exports = pur; return; }

  // ---------- Navigateur ----------
  const DICTS = racine.LANGUE_DICTS || { en: {} };
  const ok = c => !!(c && DICTS[c]);
  // Le navigateur décide en édition publique. Un studio peut imposer son choix commun.
  const choisirInitiale = () => {
    let enregistre = null; try { enregistre = localStorage.getItem(CLE_LOCALE); } catch (e) { /* bloqué */ }
    const nav = typeof navigator !== 'undefined' ? navigator : {};
    return resoudre({ publique: !!racine.LANGUE_PAR_NAVIGATEUR, local: enregistre,
      serveur: racine.LANGUE_SERVEUR,
      navigateur: (nav.languages && nav.languages[0]) || nav.language || '', langues: Object.keys(DICTS) });
  };
  let code = choisirInitiale();
  const auditeurs = [];
  const t = (cle, vars) => traduire(DICTS, code, cle, vars);

  function appliquer(r) {
    r = r || document;
    if (r === document && document.documentElement) document.documentElement.lang = code;
    const tous = s => (r.querySelectorAll ? Array.from(r.querySelectorAll(s)) : []).concat(r.matches && r.matches(s) ? [r] : []);
    for (const el of tous('[data-i18n]')) el.textContent = t(el.getAttribute('data-i18n'));
    for (const el of tous('[data-i18n-html]')) el.innerHTML = t(el.getAttribute('data-i18n-html'));
    for (const el of tous('[data-i18n-attr]')) for (const [a, k] of lireAttr(el.getAttribute('data-i18n-attr'))) el.setAttribute(a, t(k));
  }
  function annoncer() {
    appliquer(document);
    majSelecteurs();
    for (const f of auditeurs) { try { f(code); } catch (e) { console.error(e); } }
    try { racine.dispatchEvent(new CustomEvent('langue', { detail: { code } })); } catch (e) { /* */ }
  }
  // local = true : appliquer ici sans réécrire le choix (déjà fait par la page qui l'a changé)
  function choisir(c, local) {
    if (!ok(c)) return code;
    const change = c !== code; code = c;
    try { localStorage.setItem(CLE_LOCALE, c); } catch (e) { /* */ }
    if (!local) fetch('/langue/choix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ langue: c }) }).catch(() => {});
    if (change) annoncer();
    // Outils ouverts dans des cadres de la même origine (Accueil) : ils suivent tout de suite.
    for (const f of document.querySelectorAll('iframe')) { try { const L = f.contentWindow && f.contentWindow.Langue; if (L && L.code !== c) L.choisir(c, true); } catch (e) { /* autre origine */ } }
    try { if (racine.parent && racine.parent !== racine && racine.parent.Langue && racine.parent.Langue.code !== c) racine.parent.Langue.choisir(c, true); } catch (e) { /* */ }
    return code;
  }
  // Fermé : un seul bouton « 🌐 EN » (la langue courante, rien d'autre). La liste des langues n'existe dans le DOM
  // qu'une fois ouverte (clic) : en mode anglais, aucune trace des autres langues à l'écran ni dans la page (lives).
  const echap = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function styleSelecteur() {
    if (document.getElementById('langue-style')) return;
    const st = document.createElement('style'); st.id = 'langue-style';
    st.textContent = '.langue-sel{position:relative}.langue-sel .langue-ouvrir{cursor:pointer;white-space:nowrap}'
      + '.langue-sel .langue-liste{position:absolute;top:calc(100% + 6px);right:0;z-index:9999;display:flex;flex-direction:column;min-width:100%;'
      + 'background:#fff;color:#111;border:2px solid #111;border-radius:10px;padding:4px;box-shadow:0 6px 18px rgba(0,0,0,.25)}'
      + '.langue-sel .langue-liste button{border:0;background:transparent;color:inherit;font:inherit;font-weight:700;text-align:left;padding:5px 10px;border-radius:6px;cursor:pointer;white-space:nowrap}'
      + '.langue-sel .langue-liste button:hover,.langue-sel .langue-liste button[aria-checked="true"]{background:#111;color:#fff}';
    const h = document.head || document.documentElement; h.insertBefore(st, h.firstChild); // en premier : le CSS de la page l'emporte
  }
  function majSelecteurs() {
    for (const el of document.querySelectorAll('.langue-sel')) {
      const b = el.querySelector('.langue-ouvrir');
      if (b) {
        b.innerHTML = '<span class="langue-globe" aria-hidden="true">🌐</span> ' + echap(courtDe(code));
        b.setAttribute('aria-label', courtDe(code) + ' · ' + t('langue.selecteur'));
      }
      fermerListe(el);
    }
  }
  const courtDe = c => (listeLangues(DICTS).find(l => l.code === c) || { court: String(c).toUpperCase() }).court;
  function fermerListe(el) { const l = el.querySelector('.langue-liste'); if (l) l.remove(); const b = el.querySelector('.langue-ouvrir'); if (b) b.setAttribute('aria-expanded', 'false'); }
  function ouvrirListe(el) {
    const l = document.createElement('div'); l.className = 'langue-liste'; l.setAttribute('role', 'menu');
    l.innerHTML = listeLangues(DICTS).map(x => '<button type="button" role="menuitemradio" data-langue="' + echap(x.code) + '" aria-checked="' + (x.code === code) + '">'
      + echap(x.court) + ' · ' + echap(x.nom) + '</button>').join('');
    el.appendChild(l); el.querySelector('.langue-ouvrir').setAttribute('aria-expanded', 'true');
    l.querySelector('[aria-checked="true"]')?.focus();
  }
  function selecteur(el) {
    if (!el) return null;
    styleSelecteur();
    el.classList.add('langue-sel');
    el.innerHTML = '<button type="button" class="langue-ouvrir" aria-haspopup="menu" aria-expanded="false" data-i18n-attr="title:langue.selecteur"></button>';
    el.addEventListener('click', e => {
      const b = e.target.closest('button[data-langue]');
      if (b) { fermerListe(el); choisir(b.dataset.langue); el.querySelector('.langue-ouvrir').focus(); return; }
      if (e.target.closest('.langue-ouvrir')) { if (el.querySelector('.langue-liste')) fermerListe(el); else ouvrirListe(el); }
    });
    document.addEventListener('click', e => { if (!el.contains(e.target)) fermerListe(el); });
    // Lors d'un clic Firefox peut placer brièvement le focus sur le corps
    // de la page. Ne pas supprimer le bouton avant son événement click.
    el.addEventListener('focusout', e => {
      if (e.relatedTarget && !el.contains(e.relatedTarget)) fermerListe(el);
    });
    el.addEventListener('keydown', e => {
      const boutons = [...el.querySelectorAll('[data-langue]')];
      if (!boutons.length) return;
      if (e.key === 'Escape') {
        e.preventDefault(); fermerListe(el); el.querySelector('.langue-ouvrir').focus(); return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        boutons[(boutons.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + boutons.length) % boutons.length].focus();
      }
    });
    appliquer(el); majSelecteurs();
    return el;
  }
  // Un autre onglet de la même origine a changé la langue.
  racine.addEventListener('storage', e => { if (e.key === CLE_LOCALE && ok(e.newValue) && e.newValue !== code) { code = e.newValue; annoncer(); } });

  racine.addEventListener('languagechange', () => {
    if (!racine.LANGUE_PAR_NAVIGATEUR) return;
    const suivant = choisirInitiale();
    if (suivant !== code) { code = suivant; annoncer(); }
  });

  const Langue = {
    get code() { return code; }, get langues() { return listeLangues(DICTS); }, dicts: DICTS,
    t, appliquer, choisir, selecteur, surChangement: f => { if (typeof f === 'function') auditeurs.push(f); },
    remplir, lireAttr, resoudre,
  };
  racine.Langue = Langue;
  if (typeof racine.t !== 'function') racine.t = t;
  if (document.documentElement) document.documentElement.lang = code;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => appliquer(document)); else appliquer(document);
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
