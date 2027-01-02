// Barre de validation en un clic (Catalogue, Jukebox) : lien profond #element/<cible encodée>&validation=<id>.
// L'élément est montré tel quel (modèle 3D, son, image) avec trois gestes : ✔ Valider, ✖ Annuler, ✎ Modifier (note + dictée si le navigateur l'offre).
// Écritures : POST /api/validation/geste du serveur de l'outil (noyau/validation.js : ajout seulement). Aucun jeton.
'use strict';
(() => {
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // Langue de l'interface (noyau/langue, clés validation.*) ; la dictée suit la langue choisie.
  const T = (k, v) => (window.Langue ? window.Langue.t('validation.' + k, v) : 'validation.' + k);
  const FR = () => !!(window.Langue && window.Langue.code === 'fr');
  const NOMS_GESTES = { valider: 'valide', annuler: 'annule', modifier: 'aModifier' };
  const heure = iso => { try { return new Date(iso).toLocaleString(FR() ? 'fr-CA' : 'en-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } };
  const css = document.createElement('style');
  css.textContent = '#valBarre{position:fixed;inset:0;z-index:9999;background:rgba(20,16,30,.72);display:flex;align-items:center;justify-content:center;font:15px/1.4 system-ui,Segoe UI,sans-serif}' +
    '#valBarre[hidden]{display:none}#valBarre .vb-carte{display:flex;gap:16px;background:#fffaf0;color:#2a2235;border-radius:18px;padding:16px;width:min(1100px,96vw);height:min(720px,92vh);box-shadow:0 10px 40px rgba(0,0,0,.4)}' +
    '#valBarre .vb-vue{flex:1;min-width:0;background:#2a2235;border-radius:12px;display:flex;align-items:center;justify-content:center;overflow:hidden;color:#fffaf0}' +
    '#valBarre .vb-vue model-viewer{width:100%;height:100%;background:#2a2235}#valBarre .vb-vue img{max-width:100%;max-height:100%}#valBarre .vb-vue audio{width:90%}' +
    '#valBarre .vb-cote{width:320px;display:flex;flex-direction:column;gap:10px}#valBarre h2{margin:0;font-size:19px}#valBarre .vb-sceau{display:inline-block;background:#d9a520;color:#fff;border-radius:50%;width:28px;height:28px;text-align:center;line-height:28px;margin-right:6px}' +
    '#valBarre .vb-petit{font-size:12.5px;color:#6b6178;word-break:break-all}#valBarre button{font:600 15px system-ui,sans-serif;border:0;border-radius:12px;padding:12px;cursor:pointer}' +
    '#valBarre .vb-ok{background:#3fa34d;color:#fff}#valBarre .vb-non{background:#d0402f;color:#fff}#valBarre .vb-mod{background:#e0a020;color:#2a2235}#valBarre .vb-doux{background:#e8e0d4;color:#2a2235}' +
    '#valBarre button:disabled{opacity:.45;cursor:default}#valBarre textarea{width:100%;box-sizing:border-box;min-height:110px;border-radius:10px;border:1px solid #cbbfae;padding:8px;font:14px system-ui,sans-serif;background:#fff;color:#2a2235}' +
    '#valBarre .vb-confirme{background:#e9f6ea;border-radius:10px;padding:10px}#valBarre .vb-erreur{background:#fbe3e0;border-radius:10px;padding:10px}#valBarre .vb-dicte.on{background:#d0402f;color:#fff}' +
    '#valBarre .vb-ligne{display:flex;gap:8px}#valBarre .vb-ligne button{flex:1}';
  document.head.appendChild(css);
  const boite = document.createElement('div'); boite.id = 'valBarre'; boite.hidden = true;
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(boite)); if (document.body) document.body.appendChild(boite);

  function lien() { // { id, element } ou null
    const h = decodeURIComponent(location.hash || ''), m = /validation=([A-Za-z0-9-]+)/.exec(location.hash || '');
    if (!m) return null; const e = /^#element\/([^&]*)/.exec(location.hash || '');
    return { id: m[1], element: e ? decodeURIComponent(e[1]) : '', h };
  }
  async function appel(url, corps) {
    const r = await fetch(url, corps ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {});
    let j = {}; try { j = await r.json(); } catch (e) { /* */ }
    if (!r.ok) throw new Error(j.erreur || T('erreurHttp', { n: r.status }));
    return j;
  }
  function fermer() { boite.hidden = true; boite.innerHTML = ''; history.replaceState(null, '', location.pathname + location.search); }
  function vue(d) {
    const src = '/api/validation/fichier?id=' + encodeURIComponent(d.id);
    if (!d.existe) return '<p style="padding:20px;text-align:center">' + E(T('cibleAbsente')) + '<br><code>' + E(d.cible) + '</code><br>' + E(T('cibleAbsente2')) + '</p>';
    if (d.type_cible === 'modele') {
      if (!customElements.get('model-viewer')) { const s = document.createElement('script'); s.type = 'module'; s.src = '/model-viewer.min.js'; document.head.appendChild(s); }
      return '<model-viewer src="' + src + '" camera-controls auto-rotate shadow-intensity="1" exposure="1.1" alt="' + E(d.texte) + '"></model-viewer>';
    }
    if (d.type_cible === 'audio') return '<audio controls autoplay src="' + src + '"></audio>';
    if (d.type_cible === 'image') return '<img src="' + src + '" alt="' + E(d.texte) + '">';
    return '<p style="padding:20px">' + E(T('element')) + ' <code>' + E(d.cible) + '</code> (' + E(d.type_cible) + ')</p>';
  }
  function phraseBase(b) { // ce que le geste a fait dans taches.db
    const C = x => x ? x.charAt(0).toUpperCase() + x.slice(1) : '?';
    if (b.action === 'nouvelle') return b.liee ? T('nouvelleSuite', { t: b.tache, pour: C(b.pour), l: b.liee }) : T('nouvelle', { t: b.tache, pour: C(b.pour) });
    if (b.action === 'noter') return T('deja', { t: b.tache, d: b.deja });
    return T((b.action === 'valider' ? 'validee' : 'jetee') + (b.decision ? 'Decision' : ''), { t: b.tache });
  }
  function etatFerme(d) {
    const g = d.geste || {};
    let t = '<div class="vb-confirme"><b>' + E(NOMS_GESTES[g.geste] ? T(NOMS_GESTES[g.geste]) : g.geste) + '</b> · ' + E(heure(g.quand)) + (g.note ? '<br>' + E(T('note')) + ' ' + E(g.note) : '');
    if (g.base) t += '<br><span class="vb-petit">' + E(phraseBase(g.base)) + '</span>';
    else if (g.wishlist) t += '<br><span class="vb-petit">' + E(g.wishlist.n ? T('wishlistN', { n: g.wishlist.n, a: g.wishlist.action }) : T('wishlistRien', { r: g.wishlist.raison })) + '</span>'; // anciens gestes
    if (g.notes_element) t += '<br><span class="vb-petit">' + E(g.notes_element.ou ? T('noteFiche', { x: g.notes_element.ou }) : T('notePas', { x: g.notes_element.raison })) + '</span>';
    return t + '</div>';
  }
  async function montrer() {
    const L = lien(); if (!L) { boite.hidden = true; boite.innerHTML = ''; return; }
    boite.hidden = false; boite.innerHTML = '<div class="vb-carte"><div class="vb-vue">' + E(T('chargement')) + '</div><div class="vb-cote"></div></div>';
    let d;
    try { d = (await appel('/api/validation?id=' + encodeURIComponent(L.id))).demande; }
    catch (e) { boite.querySelector('.vb-cote').innerHTML = '<div class="vb-erreur">⚠️ ' + E(e.message) + '</div><button class="vb-doux" data-f>' + E(T('fermer')) + '</button>'; boite.querySelector('[data-f]').onclick = fermer; boite.querySelector('.vb-vue').textContent = ''; return; }
    const bot = d.bot ? d.bot.charAt(0).toUpperCase() + d.bot.slice(1) : '?';
    boite.querySelector('.vb-vue').innerHTML = vue(d);
    const cote = boite.querySelector('.vb-cote');
    cote.innerHTML = '<h2><span class="vb-sceau">✔</span>' + E(T('attend', { bot })) + '</h2>' +
      '<div><b>' + E(d.souhait) + '</b> · ' + E(d.texte) + '</div><div class="vb-petit">' + E(d.cible) + '<br>' + E(T('demande', { id: d.id, h: heure(d.quand) })) + '</div>' +
      '<div class="vb-etat"></div>' +
      '<button class="vb-ok" data-g="valider">' + E(T('valider')) + '</button><button class="vb-non" data-g="annuler">' + E(T('annuler')) + '</button><button class="vb-mod" data-g="modifier">' + E(T('modifier')) + '</button>' +
      '<div class="vb-note" hidden><textarea placeholder="' + E(T('quoiChanger')) + '"></textarea><div class="vb-ligne"><button class="vb-doux vb-dicte" hidden>' + E(T('dicter')) + '</button><button class="vb-mod" data-envoyer>' + E(T('envoyerNote')) + '</button></div></div>' +
      '<span style="flex:1"></span><button class="vb-doux" data-f>' + E(T('fermer')) + '</button>';
    cote.querySelector('[data-f]').onclick = fermer;
    const boutons = [...cote.querySelectorAll('[data-g],[data-envoyer]')];
    const fini = dd => { cote.querySelector('.vb-etat').innerHTML = etatFerme(dd); boutons.forEach(b => { b.disabled = true; }); cote.querySelector('.vb-note').hidden = true; };
    if (!d.ouverte) return fini(d);
    const envoyer = async (g, note) => {
      boutons.forEach(b => { b.disabled = true; });
      try { const r = await appel('/api/validation/geste', { id: d.id, geste: g, note: note || '' }); fini(r.demande); }
      catch (e) { cote.querySelector('.vb-etat').innerHTML = '<div class="vb-erreur">⚠️ ' + E(e.message) + '</div>'; boutons.forEach(b => { b.disabled = false; }); }
    };
    cote.querySelector('[data-g="valider"]').onclick = () => envoyer('valider');
    cote.querySelector('[data-g="annuler"]').onclick = () => envoyer('annuler');
    const zone = cote.querySelector('.vb-note'), ta = zone.querySelector('textarea');
    cote.querySelector('[data-g="modifier"]').onclick = () => { zone.hidden = !zone.hidden; if (!zone.hidden) ta.focus(); };
    zone.querySelector('[data-envoyer]').onclick = () => { if (!ta.value.trim()) { ta.focus(); ta.placeholder = T('noteRequise'); return; } envoyer('modifier', ta.value.trim()); };
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition, bd = zone.querySelector('.vb-dicte');
    if (SR) {
      bd.hidden = false; let rec = null;
      bd.onclick = () => {
        if (rec) { rec.stop(); return; }
        try { rec = new SR(); } catch (e) { bd.hidden = true; return; }
        rec.lang = FR() ? 'fr-CA' : 'en-US'; rec.interimResults = false; rec.continuous = true;
        const base = ta.value;
        rec.onresult = ev => { let t = ''; for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; ta.value = (base ? base + ' ' : '') + t.trim(); };
        rec.onend = () => { rec = null; bd.classList.remove('on'); bd.textContent = T('dicter'); };
        rec.onerror = () => { bd.textContent = T('dicteeIndispo'); };
        rec.start(); bd.classList.add('on'); bd.textContent = T('arreter');
      };
    }
  }
  window.addEventListener('hashchange', montrer);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montrer); else montrer();
})();
