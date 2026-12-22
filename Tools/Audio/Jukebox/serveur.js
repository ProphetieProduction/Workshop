// Jukebox : bibliothèque musicale + fiches de prompts + générateur via la couche de fournisseurs.
// Aucun appel externe, aucune clé : le seul fournisseur actif possible au palier 1 est le « simulé » (local).
'use strict';
// Messages affichés par la page (erreurs, noms) : langue de l'interface (noyau/langue, clés jukebox.srv.*).
const LT = (k, v) => require('../../../Workshop/Core/langue/serveur.js').t('jukebox.srv.' + k, v);
const fs = require('fs');
const path = require('path');
const noyau = require('../../../Workshop/Core/noyau.js');
const four = require('../../../Workshop/Core/fournisseurs.js');
four.enregistrer(require('./fournisseur-local.js')); // fournisseur réel gratuit (synthèse locale), palier 2
const { creerArticle, listerArticles, majFiche, ecrireFichierArticle, journal, envoyer, lireJson, sousLeCatalogue } = noyau;

const R_MUSIQUE = 'Musique', R_PROMPTS = 'Musique-prompts';
const EXT_AUDIO = new Set(['.wav', '.mp3', '.ogg', '.m4a', '.flac']);

// Pile d'annulation : { chemin, avant } (avant = null : création, annulée par statut elimine) ou tableau (geste groupé).
// Enregistrée sur disque (<dossier de données>/jukebox-annulations.json) : elle survit à l'arrêt du serveur.
const annulations = [];
const fichierPile = () => path.join(noyau.dossierDonnees(), 'jukebox-annulations.json');
function sauverPile() { try { fs.writeFileSync(fichierPile(), JSON.stringify(annulations), 'utf8'); } catch (e) { /* ignore */ } }
function chargerPile() {
  try { const a = JSON.parse(fs.readFileSync(fichierPile(), 'utf8')); if (Array.isArray(a)) a.slice(-50).forEach(x => annulations.push(x)); } catch (e) { /* pas de pile */ }
}
function empiler(e) { annulations.push(e); if (annulations.length > 50) annulations.shift(); sauverPile(); }
chargerPile();

const auj = () => new Date().toISOString().slice(0, 10);
const texte = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max || 200);
const nombre = v => { const n = parseFloat(v); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const etiquettes = v => (Array.isArray(v) ? v : String(v || '').split(','))
  .map(t => texte(t, 40).toLowerCase()).filter((t, i, a) => t && a.indexOf(t) === i).slice(0, 30);
const rel = (dir, f) => path.relative(dir, f).replace(/\\/g, '/');

function nettoyer(a) {
  const abs = f => (f ? path.join(a.chemin, f) : '');
  return Object.assign({}, a, {
    fichier_abs: abs(a.fichier),
    variantes: (a.variantes || []).map(v => Object.assign({}, v, { fichier_abs: abs(v.fichier) })),
    stems: (a.stems || []).map(v => Object.assign({}, v, { fichier_abs: abs(v.fichier) })),
  });
}
function trouver(chemin, rayon) {
  const dir = path.resolve(String(chemin || ''));
  if (!sousLeCatalogue(dir)) throw new Error(LT('horsCatalogue'));
  if (path.basename(path.dirname(dir)) !== rayon) throw new Error('mauvais rayon');
  lireJson(path.join(dir, 'fiche.json'));
  return dir;
}
function modifier(dir, fn, action, detail) {
  let avant = null;
  majFiche(dir, o => {
    avant = JSON.parse(JSON.stringify(o));
    fn(o);
    (o.historique = o.historique || []).push({ date: auj(), action, detail: detail || '' });
    return o;
  });
  empiler({ chemin: dir, avant });
}

const CHAMPS = { nom: 120, humeur: 60, usage: 60, fournisseur: 80, prompt: 4000, style: 300, instruments: 300, note: 1000 };

function ajouterAnnexe(piece, role, nom, stem, nomF, base64, duree) {
  const avant = lireJson(path.join(piece, 'fiche.json'));
  const f = ecrireFichierArticle(piece, 'Audio', nomF, base64);
  majFiche(piece, o => {
    if (role === 'stem') (o.stems = o.stems || []).push({ role: stem, nom, fichier: rel(piece, f), duree });
    else (o.variantes = o.variantes || []).push({ nom, fichier: rel(piece, f), duree });
    (o.historique = o.historique || []).push({ date: auj(), action: role, detail: nom });
  });
  empiler({ chemin: piece, avant });
}

async function recevoir(res, b) {
  try {
    const id = texte(b.fournisseur, 40), job = texte(b.job, 80);
    if (listerArticles({ rayon: R_MUSIQUE }).some(a => a.generation && a.generation.job === job && a.generation.fournisseur_id === id))
      return envoyer(res, 400, { erreur: LT('dejaRecu') });
    const r = await four.recuperer(id, job);
    const fich = r.fichiers || [], princ = fich.find(x => x.role === 'principal') || fich[0];
    if (!princ) return envoyer(res, 400, { erreur: LT('aucunFichier') });
    const dem = b.demande || {}, info = four.lister('musique').find(x => x.id === id) || { nom: id, simule: false };
    const nom = texte(b.nom, 120) || texte(dem.prompt, 40) || LT('morceauGenere');
    const art = creerArticle({ rayon: R_MUSIQUE, nom, fiche: {
      type: 'musique', statut: 'a-valider', origine: info.simule ? 'SIMULÉ (essai sans fournisseur)' : 'généré par ' + info.nom,
      humeur: texte(dem.humeur, 60), bpm: nombre(dem.bpm), usage: texte(dem.usage, 60), duree: nombre(princ.duree),
      tags: etiquettes(dem.tags), fournisseur: info.nom, prompt: texte(dem.prompt, 4000), fichier: '', lien_prompt: '',
      generation: { fournisseur_id: id, job, credits: typeof r.cout === 'number' ? r.cout : null, unite: info.unite || 'crédits', simule: !!info.simule, date: auj() },
    } });
    const f = ecrireFichierArticle(art.chemin, 'Audio', princ.nom, princ.base64);
    majFiche(art.chemin, o => { o.fichier = rel(art.chemin, f); });
    for (const x of fich) {
      if (x === princ) continue;
      const rl = x.role || 'variante', stem = rl.startsWith('stem:') ? rl.slice(5) : '';
      const r2 = rel(art.chemin, ecrireFichierArticle(art.chemin, 'Audio', x.nom, x.base64));
      majFiche(art.chemin, o => {
        if (stem) (o.stems = o.stems || []).push({ role: stem, nom: x.nom, fichier: r2, duree: nombre(x.duree) });
        else (o.variantes = o.variantes || []).push({ nom: x.nom, fichier: r2, duree: nombre(x.duree) });
      });
    }
    empiler({ chemin: art.chemin, avant: null });
    if (b.lienPrompt) lierPiecePrompt(art.chemin, trouver(b.lienPrompt, R_PROMPTS));
    journal('jukebox', 'generation', info.nom + ' : ' + nom);
    return envoyer(res, 200, { ok: true, chemin: art.chemin, fichiers: fich.length });
  } catch (e) { return envoyer(res, 400, { erreur: four.masquer(e.message) }); }
}

// Vitrine : ce qui a été fait avec les crédits de chaque fournisseur (pour les remerciements, avec l'accord de Steve)
function vitrine() {
  const par = {}, inv = four.lister('musique');
  for (const a of listerArticles({ rayon: R_MUSIQUE })) {
    const g = a.generation, id = g ? g.fournisseur_id : 'manuel';
    const v = par[id] = par[id] || { id, nom: id === 'manuel' ? LT('manuel') : (a.fournisseur || id), simule: g ? !!g.simule : false, pieces: [], depense: 0, unite: g ? g.unite : '' };
    v.pieces.push({ chemin: a.chemin, nom: a.nom, statut: a.statut, duree: a.duree === undefined ? null : a.duree, variantes: (a.variantes || []).length, stems: (a.stems || []).length, fichier_abs: a.fichier ? path.join(a.chemin, a.fichier) : '' });
    if (g && typeof g.credits === 'number') v.depense = Math.round((v.depense + g.credits) * 100) / 100;
  }
  return { ok: true, fournisseurs: Object.values(par).map(v => {
    const i = inv.find(x => x.id === v.id);
    return Object.assign(v, { retenues: v.pieces.filter(x => x.statut === 'retenu').length, solde: i ? i.solde : null, jours: i ? i.jours : null });
  }) };
}

// Validation en un clic (noyau/validation.js) : lien profond #element/<cible>&validation=<id>, barre ✔ ✖ ✎, route POST ajout seulement.
// Modifier : la note va dans la fiche de la pièce (corrections, comme « à corriger ») si la cible est une pièce du Jukebox.
const V = require('../../../Workshop/Core/validation.js');
function noterValidation(cible, note) {
  const dir = V.articleDe(cible, d => sousLeCatalogue(d));
  if (!dir) return { ok: false, raison: LT('pasPiece') };
  modifier(dir, o => { o.statut = 'a-corriger'; (o.corrections = o.corrections || []).push({ date: auj(), note }); o.note = note; }, 'corriger', note);
  return { ok: true, ou: path.relative(noyau.ENGINE, path.join(dir, 'fiche.json')).split(path.sep).join('/') };
}

function api(req, res, u, corps) {
  const p = u.pathname;
  const rv = V.gerer(req.method, p, u.searchParams, corps, { outil: 'jukebox', noter: noterValidation });
  if (rv) return V.repondre(req, res, rv), true;
  // Fournisseur local gratuit : pas de clé ni de confirmation de dépense (le noyau les exigerait pour tout fournisseur « non simulé »).
  if (req.method === 'GET' && p === '/api/fournisseurs') {
    return envoyer(res, 200, { ok: true, fournisseurs: four.lister('musique').map(f => f.id === 'local' ? Object.assign(f, { cle_presente: true, gratuit: true }) : f), inventaire_ok: four.lireInventaire().length > 0 }), true;
  }
  if (req.method === 'POST' && p === '/api/fournisseurs/lancer' && corps && corps.id === 'local') {
    try {
      if (!four.estActif('local')) throw new Error(LT('desactive'));
      const r = four.obtenir('local').lancer(corps.demande || {});
      return envoyer(res, 200, { ok: true, id: r.id, cout_estime: 0, unite: 'gratuit' }), true;
    } catch (e) { return envoyer(res, 400, { ok: false, erreur: four.masquer(e.message) }), true; }
  }
  if (four.routes(req, res, u, corps, { outil: 'musique' })) return true;
  if (req.method === 'GET') {
    if (p === '/api/pieces') {
      return envoyer(res, 200, {
        pieces: listerArticles({ rayon: R_MUSIQUE }).map(nettoyer),
        prompts: listerArticles({ rayon: R_PROMPTS }).map(nettoyer),
        annulable: annulations.length,
      }), true;
    }
    if (p === '/api/vitrine') return envoyer(res, 200, vitrine()), true;
    return false;
  }
  const b = corps || {};

  if (p === '/api/importer') {
    const nomF = texte(b.nomFichier, 200);
    const ext = path.extname(nomF).toLowerCase();
    if (!EXT_AUDIO.has(ext)) return envoyer(res, 400, { erreur: LT('formatAudio') }), true;
    if (!b.base64) return envoyer(res, 400, { erreur: LT('fichierManquant') }), true;
    const nom = texte(b.nom, 120) || path.basename(nomF, ext);
    const art = creerArticle({ rayon: R_MUSIQUE, nom, fiche: {
      type: 'musique', statut: 'a-valider', origine: 'importé dans Jukebox',
      humeur: texte(b.humeur, 60), bpm: nombre(b.bpm), usage: texte(b.usage, 60), duree: nombre(b.duree),
      tags: etiquettes(b.tags), fournisseur: texte(b.fournisseur, 80), prompt: texte(b.prompt, 4000), fichier: '', lien_prompt: '',
    } });
    const f = ecrireFichierArticle(art.chemin, 'Audio', nomF, b.base64);
    majFiche(art.chemin, o => { o.fichier = rel(art.chemin, f); });
    empiler({ chemin: art.chemin, avant: null });
    let lie = false;
    if (b.lienPrompt) { lierPiecePrompt(art.chemin, trouver(b.lienPrompt, R_PROMPTS)); lie = true; }
    journal('jukebox', 'importer', nom);
    return envoyer(res, 200, { ok: true, chemin: art.chemin, lie }), true;
  }

  if (p === '/api/prompt/creer') {
    const prompt = texte(b.prompt, 4000);
    if (!prompt) return envoyer(res, 400, { erreur: LT('ecrirePrompt') }), true;
    const nom = texte(b.nom, 120) || prompt.slice(0, 40);
    const art = creerArticle({ rayon: R_PROMPTS, nom, fiche: {
      type: 'musique', statut: 'a-generer', origine: 'fiche de prompt Jukebox', prompt,
      style: texte(b.style, 300), instruments: texte(b.instruments, 300), bpm: nombre(b.bpm),
      duree_voulue: nombre(b.duree_voulue), usage: texte(b.usage, 60), humeur: texte(b.humeur, 60),
      tags: etiquettes(b.tags), lien_piece: '',
    } });
    empiler({ chemin: art.chemin, avant: null });
    journal('jukebox', 'prompt', nom);
    return envoyer(res, 200, { ok: true, chemin: art.chemin }), true;
  }

  if (p === '/api/maj') { // champs texte simples + bpm + tags + contextes + stats + boucle
    const rayon = b.rayon === R_PROMPTS ? R_PROMPTS : R_MUSIQUE;
    const dir = trouver(b.chemin, rayon);
    const ch = b.champs || {};
    modifier(dir, o => {
      for (const k of Object.keys(CHAMPS)) if (ch[k] !== undefined) o[k] = texte(ch[k], CHAMPS[k]);
      if (ch.bpm !== undefined) o.bpm = nombre(ch.bpm);
      if (ch.duree !== undefined) o.duree = nombre(ch.duree);
      if (ch.duree_voulue !== undefined) o.duree_voulue = nombre(ch.duree_voulue);
      if (ch.tags !== undefined) o.tags = etiquettes(ch.tags);
      if (ch.contextes !== undefined) o.contextes = etiquettes(ch.contextes);
      if (ch.contextes_interdits !== undefined) o.contextes_interdits = etiquettes(ch.contextes_interdits);
      if (ch.boucle !== undefined) o.boucle = !!ch.boucle;
      if (ch.stats && typeof ch.stats === 'object') {
        o.stats = {};
        Object.keys(ch.stats).slice(0, 12).forEach(k => { const n = nombre(ch.stats[k]), c = texte(k, 30).toLowerCase(); if (n !== null && c) o.stats[c] = n; });
      }
    }, 'modification');
    return envoyer(res, 200, { ok: true }), true;
  }

  if (p === '/api/statut') { // retenir | corriger | ecarter | rouvrir
    const rayon = b.rayon === R_PROMPTS ? R_PROMPTS : R_MUSIQUE;
    const dir = trouver(b.chemin, rayon);
    const cible = { retenir: 'retenu', corriger: 'a-corriger', ecarter: 'elimine', rouvrir: rayon === R_PROMPTS ? 'a-generer' : 'a-valider' }[b.geste];
    if (!cible) return envoyer(res, 400, { erreur: 'geste inconnu' }), true;
    const note = texte(b.note, 1000);
    if (b.geste === 'corriger' && !note) return envoyer(res, 400, { erreur: LT('noteCorriger') }), true;
    // « À corriger » de Steve : d'abord la base (souhait au palier ouvrier, via Genie), sinon il ne serait que dans la fiche. Base en panne : rien écrit.
    let base = null;
    if (b.geste === 'corriger') {
      try { base = require(path.join(noyau.ENGINE,'Workshop/Core/objets.js')).correctif({ outil: 'Jukebox', nom: (lireJson(path.join(dir, 'fiche.json')) || {}).nom, cible: dir, note }); }
      catch (e) { return envoyer(res, e.statut || 503, { erreur: e.message }), true; }
    }
    if (base) return envoyer(res,200,{ok:true,statut:'en-traitement',base}), true;
    modifier(dir, o => {
      o.statut = cible;
      if (note) { o.corrections = o.corrections || []; o.corrections.push({ date: auj(), note }); o.note = note; }
    }, b.geste, note);
    return envoyer(res, 200, Object.assign({ ok: true, statut: cible }, base ? { base: { resultat: base.resultat, id: base.id, phrase: base.phrase } } : {})), true;
  }

  if (p === '/api/lier') {
    lierPiecePrompt(trouver(b.piece, R_MUSIQUE), trouver(b.prompt, R_PROMPTS));
    return envoyer(res, 200, { ok: true }), true;
  }

  if (p === '/api/delier') { // sépare une pièce de sa fiche de prompt (les deux sens) ; annulable
    const piece = trouver(b.piece, R_MUSIQUE), avantPiece = lireJson(path.join(piece, 'fiche.json'));
    if (!avantPiece.lien_prompt) return envoyer(res, 400, { erreur: LT('pasLiee') }), true;
    let prompt = null, avantPrompt = null;
    try { prompt = trouver(avantPiece.lien_prompt, R_PROMPTS); avantPrompt = lireJson(path.join(prompt, 'fiche.json')); } catch (e) { prompt = null; }
    majFiche(piece, o => { o.lien_prompt = ''; (o.historique = o.historique || []).push({ date: auj(), action: 'delier', detail: avantPrompt ? avantPrompt.nom : '' }); });
    const grp = [{ chemin: piece, avant: avantPiece }];
    if (prompt) {
      majFiche(prompt, o => { o.lien_piece = ''; o.statut = 'a-generer'; (o.historique = o.historique || []).push({ date: auj(), action: 'delier', detail: avantPiece.nom }); });
      grp.push({ chemin: prompt, avant: avantPrompt });
    }
    empiler(grp); journal('jukebox', 'delier', avantPiece.nom);
    return envoyer(res, 200, { ok: true }), true;
  }

  if (p === '/api/duree') { // enregistre la durée calculée par le navigateur dans la fiche
    const piece = trouver(b.chemin, R_MUSIQUE), d = nombre(b.duree);
    if (d === null) return envoyer(res, 400, { erreur: LT('dureeInvalide') }), true;
    majFiche(piece, o => { o.duree = d; }); // valeur calculée : ni historique ni annulation
    return envoyer(res, 200, { ok: true }), true;
  }

  if (p === '/api/annexe') { // ajoute une variante ou un stem à une pièce existante
    const piece = trouver(b.piece, R_MUSIQUE), role = b.role === 'stem' ? 'stem' : 'variante';
    const nomF = texte(b.nomFichier, 200), ext = path.extname(nomF).toLowerCase();
    if (!EXT_AUDIO.has(ext)) return envoyer(res, 400, { erreur: LT('formatAudioCourt') }), true;
    if (!b.base64) return envoyer(res, 400, { erreur: LT('fichierManquant') }), true;
    const nom = texte(b.nom, 120) || path.basename(nomF, ext), stem = texte(b.stem, 40).toLowerCase();
    if (role === 'stem' && !stem) return envoyer(res, 400, { erreur: LT('nommerStem') }), true;
    ajouterAnnexe(piece, role, nom, stem, nomF, b.base64, nombre(b.duree));
    journal('jukebox', role, nom);
    return envoyer(res, 200, { ok: true }), true;
  }

  if (p === '/api/musique/recevoir') { recevoir(res, b); return true; } // récupère le résultat d'un travail et crée la pièce

  if (p === '/api/annuler') {
    const e = annulations.pop(); sauverPile();
    if (!e) return envoyer(res, 200, { ok: false, message: LT('rienAnnuler') }), true;
    if (Array.isArray(e)) e.slice().reverse().forEach(x => restaurer(x)); // geste groupé
    else restaurer(e);
    return envoyer(res, 200, { ok: true, restant: annulations.length }), true;
  }
  return false;
}

function restaurer(e) {
  try {
    if (e.avant) majFiche(e.chemin, () => JSON.parse(JSON.stringify(e.avant)));
    else majFiche(e.chemin, o => { // création annulée : on ne supprime rien, on écarte
      o.statut = 'elimine';
      (o.historique = o.historique || []).push({ date: auj(), action: 'annulation', detail: 'création annulée' });
    });
  } catch (err) { /* fiche disparue ou dossier de données changé : on ignore */ }
}

function lierPiecePrompt(piece, prompt) {
  const avantPiece = lireJson(path.join(piece, 'fiche.json'));
  const avantPrompt = lireJson(path.join(prompt, 'fiche.json'));
  majFiche(piece, o => {
    o.lien_prompt = prompt; if (!o.prompt) o.prompt = avantPrompt.prompt || '';
    (o.historique = o.historique || []).push({ date: auj(), action: 'lien-prompt', detail: avantPrompt.nom });
  });
  majFiche(prompt, o => {
    o.lien_piece = piece; o.statut = 'a-valider';
    (o.historique = o.historique || []).push({ date: auj(), action: 'lien-piece', detail: avantPiece.nom });
  });
  empiler([{ chemin: piece, avant: avantPiece }, { chemin: prompt, avant: avantPrompt }]);
  journal('jukebox', 'lier', avantPiece.nom + ' <- ' + avantPrompt.nom);
}

// Seul : son propre serveur (port 47845). Dans le Workshop : un module (/m/jukebox/), mêmes routes (noyau.moduleOutil).
const OPT = { id: 'jukebox', nom: 'Jukebox', port: 47845, dossierOutil: __dirname, limiteCorps: 120 * 1024 * 1024, api };
if (require.main === module) noyau.creerServeur(OPT);
module.exports = { module: () => noyau.moduleOutil(OPT) };
