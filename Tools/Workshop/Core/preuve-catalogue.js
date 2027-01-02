'use strict';
// T-000867 (mandat T-000862) : preuve native d'une livraison du catalogue hors Git.
// /Catalog/ est ignoré par Git : une tâche qui livre un article du catalogue ne peut pas produire de commit.
// La preuve relie la tâche, le chemin exact de l'article, sa révision (Launcher/Catalog/catalogue-dependencies.js revision :
// chemin, id, sha256 du modèle, empreinte de la fiche), la source (original conservé) et les contrôles disponibles (vues).
// Elle est seulement lue dans le catalogue : elle n'écrit rien sous Catalog/ et ne change jamais le statut de la fiche
// (décision artistique de TriCatalogue). Elle fait passer la tâche à « finie » pour la revue du chargé, sans la valider.
//
//   node Tools/Workshop/Core/genie.js finir <id> "résumé" --catalogue "Catalog/<...>/<modele>.glb"
//   node Tools/Workshop/Core/preuve-catalogue.js verifier <id> "Catalog/<...>/<modele>.glb" [--json]   (lecture seule)
// Essais : GROK_TACHES_DB (base isolée) et GROK_CATALOGUE (catalogue isolé).
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const digest = b => createHash('sha256').update(b).digest('hex');
const posix = p => String(p).split(path.sep).join('/');
const erreur = (cas, texte) => Object.assign(new Error('livraison catalogue refusée (' + cas + ') : ' + texte), { cas });
const IMAGES = /\.(png|jpe?g|webp)$/i;
const VUES_FABRICATION = ['1_face','2_profil','3_dos','4_dessus','5_trois_quarts','6_fil_de_fer'];
const CORRECTION = /\b(corrig\w*|corrections?|to-fix|am[ée]lior\w*|improve\w*|make it better|retravaill\w*|reprendre)\b/i;

// Chemins Catalog/... cités par la tâche (titre et détails), espaces compris (« Catalog/Props/Nature/Fern Cluster »).
function cheminsAttendus(tache) {
  const texte = String(tache.titre || '') + '\n' + String(tache.details || '');
  const out = [];
  for (const ligne of texte.split(/\r?\n/)) {
    const re = /(^|[^A-Za-z0-9_])(Catalog\/[^\n\r]*?)(?=\s*(?:\.(?=\s|$)|[;,)"'\x60]|$|\s[-—]\s))/g;
    let m;
    while ((m = re.exec(ligne))) {
      const p = m[2].trim().replace(/[\\]+/g, '/').replace(/\/+$/, '');
      if (p.length > 8 && !out.includes(p)) out.push(p);
    }
  }
  return out;
}
// Identifiant d'article cité par la tâche (« article F11 »).
function idsAttendus(tache) {
  const texte = String(tache.titre || '') + '\n' + String(tache.details || '');
  return [...texte.matchAll(/\barticles?\s+([A-Z]{1,3}[0-9]{1,5})\b/g)].map(m => m[1]);
}
const demandeCorrection = tache => CORRECTION.test(String(tache.titre || '') + '\n' + String(tache.details || ''));

function lireGlb(f) { try { return fs.readFileSync(f); } catch (e) { return null; } }

// Original conservé : <article>/_essais-<tâche>/original-catalogue/<modèle>, sinon <article>/original-catalogue/<modèle>.
function sourceConservee(dossier, tache, modele) {
  for (const d of [path.join(dossier, '_essais-' + tache.id, 'original-catalogue'), path.join(dossier, 'original-catalogue')]) {
    const f = path.join(d, modele);
    const b = lireGlb(f);
    if (b) return { chemin: f, sha256: digest(b) };
  }
  return null;
}

// Fabrication stores a checked receipt in the paired JSON, without extra files.
// Legacy trial images must sit beside a byte-identical task-specific export.
function controles(dossier, tache, modele, sha, fiche) {
  const vues = [];
  if (fiche.fabricationHash || fiche.fabrication?.method === 'Fabrication' || fiche.origin === 'Fabrication') {
    try {
      // Même contrôle que le reçu de Fabrication, relu ici pour que le Workshop
      // n'ait pas besoin de Tools/Fabrication : reçu intact, contrôles réussis,
      // un seul modèle correspondant, vues de revue complètes.
      const f = fiche.fabrication;
      const check = (ok, message) => { if (!ok) throw Error(message); };
      check(f?.method === 'Fabrication' && f.qa?.passed === true, 'Missing Fabrication controls');
      check(digest(JSON.stringify(f)) === fiche.fabricationHash, 'Fabrication record changed');
      const modeles = fs.readdirSync(dossier).filter(n => /\.(glb|gltf)$/i.test(n) || path.parse(n).name === path.parse(f.file || '').name && !n.endsWith('.json'));
      check(typeof f.file === 'string' && f.file.endsWith('.glb') && modeles.length === 1 && modeles[0] === f.file, 'Unexpected catalogue models');
      const fichierModele = path.join(dossier, f.file);
      check(f.file === modele && !fs.lstatSync(fichierModele).isSymbolicLink() && digest(fs.readFileSync(fichierModele)) === f.glb, 'Catalogue model changed');
      check(f.glb === sha && f.visual !== 'elimine' && f.visual !== 'a-corriger' && fiche.statut !== 'elimine' && fiche.statut !== 'a-corriger', 'Unexpected or rejected Fabrication delivery');
      const requises = f.qa?.joints?.length ? [...VUES_FABRICATION, '7_motion'] : VUES_FABRICATION;
      return requises.map(view => {
        const trouvees = Array.isArray(f.views) ? f.views.filter(v => v?.view === view) : [];
        check(trouvees.length === 1 && /^[a-f0-9]{64}$/.test(trouvees[0].sha256), 'Missing review views: ' + view);
        return { view, sha256: trouvees[0].sha256 };
      });
    } catch(e) { throw erreur('non contrôlé',e.message); }
  }
  const candidats = [];
  const essais = path.join(dossier, '_essais-' + tache.id);
  try { for (const e of fs.readdirSync(essais, { withFileTypes: true })) if (e.isDirectory() && e.name !== 'original-catalogue') candidats.push(path.join(essais, e.name)); } catch (e) { /* pas d'essais */ }
  for (const d of candidats) {
    const copie = lireGlb(path.join(d, modele));
    if (!copie || digest(copie) !== sha) continue;
    let noms = [];
    try { noms = fs.readdirSync(d).filter(n => IMAGES.test(n)).sort(); } catch (e) { noms = []; }
    for (const n of noms) {
      const f = path.join(d, n);
      try { if (fs.statSync(f).size > 0) vues.push({ fichier: f, sha256: digest(fs.readFileSync(f)) }); } catch (e) { /* illisible */ }
    }
  }
  const declarees = Array.isArray(fiche?.fabrication?.views) ? fiche.fabrication.views : [];
  for (const v of declarees) {
    const nom = typeof v === 'string' ? v : v && (v.file || v.fichier);
    if (typeof nom!=='string' || path.basename(nom)!==nom || !IMAGES.test(nom) || !v.sha256 || fiche.fabrication?.glb!==sha) continue;
    for (const d of [dossier, path.join(dossier, 'Vues'), path.join(dossier, 'views')]) {
      const f = path.join(d, nom);
      const b = lireGlb(f);
      if (b && b.length && digest(b) === v.sha256) { vues.push({ fichier: f, sha256: digest(b) }); break; }
    }
  }
  return vues;
}

// -> preuve, ou exception dont le message nomme le cas : absent, substitué, inchangé, non contrôlé.
function verifier(tache, demande) {
  const catalogue = require(require('./installation').resolve('Launcher/Catalog/catalogue-dependencies.js'));
  const racine = require(require('./installation').resolve('Launcher/Catalog/catalogue.js')).racine();
  let ref = String(demande || '').trim().replace(/\\/g, '/');
  if (!ref) throw erreur('absent', 'indique le chemin exact de l\'article livré (Catalog/<...>/<modèle>.glb).');
  if (path.isAbsolute(ref)) {
    const rel = posix(path.relative(path.resolve(racine), path.resolve(ref)));
    if (rel.startsWith('..')) throw erreur('substitué', ref + ' est hors du catalogue.');
    ref = 'Catalog/' + rel;
  }
  if (!ref.startsWith('Catalog/')) ref = 'Catalog/' + ref.replace(/^\/+/, '');
  if (!/\.glb$/i.test(ref)) {
    // Dossier d'article : le modèle est le .glb du même nom que sa fiche, sinon l'unique .glb du dossier.
    const d = path.join(racine, ref.slice(8));
    let glbs = [];
    try { glbs = fs.readdirSync(d).filter(n => /\.glb$/i.test(n)); } catch (e) { throw erreur('absent', 'article introuvable : ' + ref); }
    if (glbs.length !== 1) throw erreur('absent', 'indique le modèle exact (.glb) de ' + ref + ' (' + glbs.length + ' modèle(s) dans le dossier).');
    ref = ref + '/' + glbs[0];
  }
  const attendus = cheminsAttendus(tache);
  if (!attendus.length) throw erreur('substitué', tache.id + ' ne désigne aucun article du catalogue (Catalog/...) : une preuve de catalogue ne couvre pas cette tâche, qui garde l\'exigence d\'un commit local citant ' + tache.id + '.');
  const dossierRef = ref.slice(0, ref.lastIndexOf('/'));
  const relatif = ref.slice(8).split('/');
  if (relatif.some(s => s.startsWith('_essais') || s === 'original-catalogue' || s === 'Essais'))
    throw erreur('substitué', ref + ' est un essai ou un original conservé, pas l\'article livré dans le catalogue.');
  const correspond = attendus.some(a => ref === a || dossierRef === a || (a.endsWith('/') ? false : ref.startsWith(a + '/') && dossierRef === a));
  if (!correspond) throw erreur('substitué', ref + ' ne correspond pas à l\'article de ' + tache.id + ' (' + attendus.join(', ') + ').');

  let rev;
  try { rev = catalogue.revision(ref); }
  catch (e) {
    const msg = String(e.message || e);
    if (/ENOENT/.test(msg) || /no such file/i.test(msg)) throw erreur('absent', 'article ou fiche introuvable : ' + ref);
    throw erreur('absent', ref + ' : ' + msg.split('\n')[0].slice(0, 200));
  }
  const ids = idsAttendus(tache);
  if (ids.length && !ids.includes(String(rev.id))) throw erreur('substitué', ref + ' porte l\'id ' + rev.id + ', alors que ' + tache.id + ' vise l\'article ' + ids.join(', ') + '.');

  const racineReelle = fs.realpathSync(racine);
  const fichier = path.join(racineReelle, ref.slice(8));
  const dossier = path.dirname(fichier);
  const modele = path.basename(fichier);
  const ficheF = fs.existsSync(fichier.slice(0, -4) + '.json') ? fichier.slice(0, -4) + '.json' : path.join(dossier, 'fiche.json');
  let fiche = {};
  try { fiche = JSON.parse(fs.readFileSync(ficheF, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { /* révision déjà lue */ }

  const source = sourceConservee(dossier, tache, modele);
  const correction = demandeCorrection(tache);
  if (correction && source && source.sha256 === rev.sha256)
    throw erreur('inchangé', ref + ' est identique à l\'original conservé (' + posix(path.relative(racineReelle, source.chemin)) + ', SHA256 ' + source.sha256.slice(0, 12) + '...) alors que ' + tache.id + ' demande une correction.');

  const vues = controles(dossier, tache, modele, rev.sha256, fiche);
  if (!vues.length) throw erreur('non contrôlé', 'aucune vue ni aucun contrôle de la révision livrée de ' + ref + ' (SHA256 ' + rev.sha256.slice(0, 12) + '...) : range les vues à côté d\'une copie identique du modèle, par exemple ' + posix(path.relative(racineReelle, dossier)) + '/_essais-' + tache.id + '/<version>/.');

  const racineCat = p => 'Catalog/' + posix(path.relative(racineReelle, p));
  return {
    type: 'catalogue', tache: tache.id, article: ref, id: rev.id,
    revision: rev,
    source: source ? { chemin: racineCat(source.chemin), sha256: source.sha256, identique: source.sha256 === rev.sha256 } : null,
    correction,
    controles: vues.map(v => v.view ? v : { fichier: racineCat(v.fichier), sha256: v.sha256 }),
    statut_fiche: fiche.status ?? fiche.statut ?? null,
  };
}

function texte(p) {
  return '[Catalogue] preuve de livraison hors Git : tâche ' + p.tache + ' ; article ' + p.article + ' ; id ' + p.id
    + ' ; révision SHA256 ' + p.revision.sha256 + ', fiche ' + p.revision.record
    + ' ; source ' + (p.source ? p.source.chemin + ' SHA256 ' + p.source.sha256 : 'aucun original conservé')
    + ' ; contrôles ' + p.controles.length + ' vue(s) : ' + p.controles.map(c => c.view ? 'Fabrication/'+c.view+' SHA256 '+c.sha256 : c.fichier).join(', ')
    + ' ; statut de la fiche inchangé (' + (p.statut_fiche ?? 'non indiqué') + ') ; revue du chargé ouverte';
}

// Only the latest approved integration per project/place represents a current use.
// Take project ownership from the task, even after a transfer. A preview or an
// unapproved replacement cannot supersede the accepted assembly.
function affected(db, ref, revision) {
  const rows = db.prepare(`
    WITH latest AS (
      SELECT max(h.id) id FROM historique h JOIN taches t ON t.id=h.tache
      WHERE h.action='validation-outil' AND t.etat='validee'
        AND json_type(h.note,'$.resultat.inputs.assets')='array'
      GROUP BY t.projet,json_extract(h.note,'$.resultat.inputs.place')
    )
    SELECT t.projet,t.id,json_extract(h.note,'$.resultat.inputs.place') place,a.value asset
    FROM latest l JOIN historique h ON h.id=l.id JOIN taches t ON t.id=h.tache,
      json_each(h.note,'$.resultat.inputs.assets') a
    WHERE json_extract(a.value,'$.path')=?`);
  const snapshots = rows.all(ref).map(row => ({place:row.place,project:row.projet,
    task:row.id,assets:[JSON.parse(row.asset)]}));
  return require('./catalogue-dependencies').affected(snapshots,ref,revision);
}

function published(ref) {
 const file=require('./taches').fichierBase();
 if(!fs.existsSync(file))return [];
 const db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
 try{
   return affected(db,ref);
 }finally{db.close()}
}

function reviewSummary(db, deliveries) {
  const notes = [];
  for (const d of deliveries) {
    const ref = d.type === 'catalogue' ? d.article : d.commit && d.glb && d.model ? 'Catalog/'+d.model : null;
    if (!ref) continue;
    for (const change of affected(db,ref,d.revision)) {
      const targets = change.uses.map(u=>u.group+'/'+u.ref).join(', ');
      const checks = [...new Set(change.uses.flatMap(u=>u.checks))];
      notes.push(change.project+'/'+change.place+' ('+change.task+') · '+change.kind+
        ' · '+checks.join(', ')+' · '+targets);
    }
  }
  return notes.length ? ' — [Revalidation] '+notes.join(' | ') : '';
}

module.exports = { verifier, texte, affected, published, reviewSummary, cheminsAttendus, idsAttendus, demandeCorrection };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const pos = argv.filter(a => a !== '--json');
  if (pos[0] === 'verifier') pos.shift();
  if (pos.length !== 2) { console.error('usage : node Tools/Workshop/Core/preuve-catalogue.js verifier <id> "Catalog/<...>/<modele>.glb" [--json]'); process.exit(2); }
  try {
    const T = require('./taches.js');
    const db = T.ouvrir();
    const t = T.voir(pos[0]).tache;
    const p = verifier(t, pos[1]);
    console.log(json ? JSON.stringify(p) : texte(p));
  } catch (e) { console.error(String(e.message || e)); process.exit(1); }
}
