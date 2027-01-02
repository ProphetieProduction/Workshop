// Les finitions du Catalogue : LA liste des commandes de style (UI et worker la lisent ici, aucune autre liste) et le traitement.
// Un clic sur « ✨ Finition… » enregistre une demande dans la fiche (finitions[], état « demandee », + souhait pour le spécialiste des personnages) ; ce fichier
// la TRAITE : un bot lance le CLI, la file = les fiches du Catalogue (pas de 2e base ; la seule liste de tâches reste taches.db).
//
//   node Tools/Workshop/Core/finitions.js liste [--json]              la file : fiches avec une finition « demandee »
//   node Tools/Workshop/Core/finitions.js traiter <chemin|id> [--tache ID] [--une] [--ratio R] [--facteur F] [--couleur C] [--matiere M]
//                                                                      traite les demandes de CET article (--une : la première seulement)
//   node Tools/Workshop/Core/finitions.js styles [--json]             les commandes officielles et ce qui est réellement exécutable
//   node Tools/Workshop/Core/finitions.js aide
// Avant toute modification : copie de l'original dans <article>/original/ (une seule fois, jamais écrasée).
// États d'une finition : etats.js, dimension ETAT_FINITION (demandee -> en-cours -> faite | erreur ; la raison est dans « raison »).
// Blender : GROK_BLENDER, sinon Blender Foundation\*\blender.exe le plus récent. Le Catalogue : GROK_CATALOGUE pour un essai.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ET = require('./etats.js');
const CAT = require('./catalogue.js');

const DOSSIER_ORIGINAL = 'original'; // la copie de l'original, sous l'article (nom français simple ; le vocabulaire du classeur n'en tranche pas d'autre)
const SCRIPT_BLENDER = path.join(__dirname, 'finitions-blender.py');
const DELAI_BLENDER_MS = 15 * 60 * 1000;
const TEMP = '.finition-en-cours.glb';

// cle = clé i18n du menu (catalogue.fin.<cle>) ; libelle = ce qui s'enregistre dans fiche.finitions[].action (inchangé depuis le menu d'origine).
// outil = comment on l'exécute vraiment, ou null + pourquoi pas (dispo) : on n'invente pas un filtre cheap présenté comme un style.
const COMMANDES = Object.freeze([
  { cle: 'upscale', libelle: 'Monter la qualité (upscale)', outil: 'upscale', defauts: { facteur: 2, max: 4096 },
    explication: 'textures couleur agrandies (facteur 2, 4096 px max) par Real-ESRGAN local ; cartes de données et repli : interpolation Blender' },
  { cle: 'alleger', libelle: 'Réduire la taille (alléger)', outil: 'alleger', defauts: { ratio: 0.5 }, explication: 'Blender DECIMATE : la moitié des triangles (--ratio R)' },
  { cle: 'photo', libelle: 'Photoréaliste', outil: null, dispo: 'aucun moteur de style local branché (ni ComfyUI ni modèle de texture)' },
  { cle: 'cartoon', libelle: 'Un peu cartoon', outil: null, dispo: 'aucun moteur de style local branché (ni ComfyUI ni modèle de texture)' },
  { cle: 'peint', libelle: 'Peint à la main', outil: null, dispo: 'aucun moteur de style local branché (ni ComfyUI ni modèle de texture)' },
  { cle: 'lowpoly', libelle: 'Low poly', outil: 'lowpoly', defauts: { ratio: 0.2 }, explication: 'Blender DECIMATE agressif : 20 % des triangles (--ratio R)' },
  { cle: 'retexturer', libelle: 'Retexturer (autre couleur ou matière)', outil: 'retexturer', defauts: {},
    explication: 'une couleur (--couleur rouge|#c62828) et/ou une matière (--matiere metal|plastique|bois|pierre|tissu|caoutchouc), ou le champ « precision » de la demande : recolore les textures en gardant leur relief de lumière, règle métal et rugosité ; Blender, sans IA' },
]);
const sans = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function commande(texte) { const k = sans(texte); return COMMANDES.find(c => sans(c.libelle) === k || c.cle === k) || null; }
const err = m => Object.assign(new Error(m), { usage: true });

// ---------- Retexturer (T-000637) : la couleur / la matière viennent de --couleur / --matiere ou du champ « precision » de la demande (texte libre de Proprietaire) ----------
const COULEURS = { rouge: '#c62828', bleu: '#1e56c8', vert: '#2e8b3d', jaune: '#f2c200', orange: '#ef7d00', violet: '#7b2fbf', rose: '#e86aa6', noir: '#101010',
  blanc: '#f2f2f2', gris: '#808080', marron: '#6b4226', brun: '#6b4226', beige: '#d8c6a0', or: '#d4af37', dore: '#d4af37', argent: '#c0c0c0', turquoise: '#1fb5ad' };
const MATIERES = ['metal', 'plastique', 'bois', 'pierre', 'tissu', 'caoutchouc'];
function couleurHex(x) { // « rouge », « #c62828 » -> « #c62828 » ; inconnue : null
  const k = sans(x), m = /^#?([0-9a-f]{6})$/.exec(k);
  return m ? '#' + m[1] : COULEURS[k] || null;
}
function lireRetexture(texte) { // texte libre : « en rouge, matière métal » ; premier mot de couleur et de matière trouvés
  const mots = sans(texte).replace(/[^a-z0-9# ]+/g, ' ').split(/\s+/).filter(Boolean);
  let couleur = null, matiere = null;
  for (const w of mots) { if (!couleur && couleurHex(w)) couleur = couleurHex(w); if (!matiere && MATIERES.includes(w)) matiere = w; }
  return { couleur, matiere };
}

// ---------- Fiches ----------
const { randomUUID } = require('node:crypto');
const lire = CAT.lireFiche;
const E = ET.ETAT_FINITION;
const fabrication = o => !!(o.fabrication || o.fabricationHash || o.origine === 'Fabrication');
function vivant(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}
function demandee(x) {
  if (!x) return false;
  if (x.etat === E.DEMANDEE) return true;
  if (x.etat !== E.EN_COURS) return false;
  if (x.pid) return !vivant(x.pid);
  return !(Date.parse(x.debut) + DELAI_BLENDER_MS > Date.now());
}
// Never expose a truncated record to TriCatalogue, including after a hard stop.
function ecrire(f, o) {
  const temp = f + '.tmp-' + randomUUID();
  fs.copyFileSync(f, temp, fs.constants.COPYFILE_EXCL);
  try { CAT.ecrireFiche(temp, o); fs.renameSync(temp, f); }
  finally { fs.rmSync(temp, {force:true}); }
}
const conflit = m => Object.assign(err(m), {statut:409});
const journal = f => f + '.finition-pending';
// Write intent before touching the record. SQLite commits last. Replay only the
// indicated entry, even when another tool has since changed unrelated fields.
function recuperer(f, T) {
  if (!fs.existsSync(journal(f))) return;
  const d = JSON.parse(fs.readFileSync(journal(f),'utf8'));
  const t = T.ouvrir().prepare('SELECT details,etat FROM taches WHERE id=?').get(d.tache);
  const keep = t && t.details.includes(d.id) && t.etat !== ET.TACHE.JETEE;
  const o = lire(f);
  o.finitions ||= [];
  const i = o.finitions.findIndex(x=>x.id===d.id);
  if (keep && i < 0) o.finitions.push(d);
  if (!keep && i >= 0) o.finitions.splice(i,1);
  if (!!keep !== (i>=0)) ecrire(f,o);
  fs.unlinkSync(journal(f));
}
function modifier(dir, fn) {
  const f = CAT.fichePath(dir), T = require('./taches.js');
  try {
    return T.enLot(()=>{
      recuperer(f,T);
      const o = lire(f);
      o.finitions ||= [];
      const d = fn(o,T);
      const tmp = journal(f)+'.'+randomUUID();
      fs.writeFileSync(tmp,JSON.stringify(d),{flag:'wx'});
      fs.renameSync(tmp,journal(f));
      ecrire(f,o);
      return d;
    });
  } finally {
    if(fs.existsSync(journal(f))) T.enLot(()=>recuperer(f,T));
  }
}
function demander(dir, action, precision) {
  const fiche=lire(CAT.fichePath(dir));
  if(fabrication(fiche)) return require('./objets.js').correctif({outil:'catalogue',genre:'finition',nom:fiche.nom||path.basename(dir),cible:dir,note:[action,precision,'Réviser la recette Fabrication et publier une nouvelle variante contrôlée en gardant le modèle original.'].filter(Boolean).join(' — '),projet:'grok-engine',livrable:'fabrication'});
  const d=modifier(dir,(o,T)=>{
    const id = randomUUID(), note = action + (precision ? ' — '+precision : '');
    if (o.finitions.some(x=>x.action===action && (x.precision||'')===(precision||'') && [E.DEMANDEE,E.EN_COURS].includes(x.etat)))
      throw conflit('Finition déjà demandée');
    const task = require('./objets.js').correctif({outil:'catalogue',genre:'finition',nom:o.nom||path.basename(dir),cible:dir,note:note+' ['+id+']',projet:'grok-engine'});
    const entree = {id,tache:task.id,date:new Date().toISOString().slice(0,10),action,etat:E.DEMANDEE,...(precision?{precision}:{})};
    o.finitions.push(entree);
    return entree;
  });
  return {id:d.tache,finition:d.id,resultat:'nouvelle',phrase:'Finition '+d.tache};
}
function annuler(dir,id) {
  return modifier(dir,(o,T)=>{
    const i=o.finitions.findIndex(x=>x.id===id);
    const d=o.finitions[i];
    if (!id || !d || d.etat!==E.DEMANDEE) throw conflit('Finition absente ou déjà traitée');
    const t=T.voir(d.tache).tache;
    if (t.etat!==ET.TACHE.ENVOYEE || !t.details.includes(id)) throw conflit('Tâche déjà prise ou modifiée');
    T.changer(d.tache,'jeter','atelier','Finition annulée dans TriCatalogue');
    T.retirerCible(d.tache,require('./objets.js').cibleDe(dir));
    return o.finitions.splice(i,1)[0];
  });
}
function file() { // la file : une ligne par article qui a au moins une demande
  return CAT.listerArticles({inclureTraitement:true}).filter(a => (a.finitions || []).some(demandee)).map(a => ({
    id: a.id || '', nom: a.nom || path.basename(a.chemin), chemin: a.chemin,
    demandes: a.finitions.filter(demandee).map(x => ({ tache:x.tache,date: x.date, action: x.action, commande: (commande(x.action) || {}).cle || null })) }));
}
function article(ref) { // chemin d'un article du Catalogue, ou id de fiche
  if (!ref) throw err('article manquant (chemin ou id)');
  const abs = path.resolve(String(ref));
  if (fs.existsSync(CAT.fichePath(abs))) {
    if (!CAT.dedans(abs)) throw err('refusé : cet article n’est pas dans le Catalogue (' + CAT.racine() + ')');
    return abs;
  }
  const t = CAT.listerArticles({inclureTraitement:true}).filter(a => a.id === String(ref));
  if (t.length === 1) return t[0].chemin;
  throw err(t.length ? 'id ambigu : ' + ref : 'article introuvable (chemin sans fiche.json, ou id inconnu) : ' + ref);
}

// ---------- Modèle et copie de l'original ----------
function fichiers(dir, rel, prof) {
  let out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name === DOSSIER_ORIGINAL && !rel || e.name === TEMP) continue;
    const r = path.join(rel, e.name);
    if (e.isDirectory()) { if (prof < 3) out = out.concat(fichiers(dir, r, prof + 1)); } else out.push(r);
  }
  return out;
}
function modele(dir) { // le même choix que le Catalogue : *_pbr.glb, sinon le premier .glb (hors copie de l'original)
  const g = fichiers(dir, '', 0).filter(f => /\.glb$/i.test(f));
  return g.find(f => /_pbr\.glb$/i.test(f)) || g[0] || null;
}
function copierOriginal(dir, rel) { // idempotent : ce qui est déjà copié n'est jamais réécrit
  const copies = [];
  const un = r => { const d = path.join(dir, DOSSIER_ORIGINAL, r); if (!fs.existsSync(d)) { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(dir, r), d); } copies.push(DOSSIER_ORIGINAL + '/' + r.split(path.sep).join('/')); };
  un(rel);
  // textures « à côté » du modèle (même dossier, mêmes noms de base) : copiées aussi ; celles intégrées au GLB sont déjà dans la copie
  const base = path.basename(rel, path.extname(rel)), dd = path.dirname(rel);
  for (const f of fs.readdirSync(path.join(dir, dd))) if (/\.(png|jpe?g|webp)$/i.test(f) && f.startsWith(base)) un(path.join(dd, f));
  return copies;
}

// ---------- Blender ----------
function blender() {
  if (process.env.GROK_BLENDER) return process.env.GROK_BLENDER;
  const racine = path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Blender Foundation');
  try { const v = fs.readdirSync(racine).filter(n => fs.existsSync(path.join(racine, n, 'blender.exe'))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); if (v.length) return path.join(racine, v[v.length - 1], 'blender.exe'); } catch (e) { /* */ }
  return 'blender';
}
// Real-ESRGAN ncnn (GPU). GROK_REALESRGAN = chemin de l'exe ; sinon Outils/RealESRGAN/ (déjà ignoré par git).
// Absent ou invalide : null, et l'upscale retombe sur l'interpolation Blender. Les modèles sont à côté de l'exe, dans models/.
function realesrgan() {
  const env = process.env.GROK_REALESRGAN;
  if (env) return fs.existsSync(env) ? path.resolve(env) : null;
  const p = require('./installation').resolve( 'RealESRGAN', 'realesrgan-ncnn-vulkan.exe');
  return fs.existsSync(p) ? p : null;
}
function lancerBlender(mode, entree, sortie, opts) {
  const args = ['-b', '--factory-startup', '--python', SCRIPT_BLENDER, '--', mode, entree, sortie];
  for (const [k, v] of Object.entries(opts || {})) args.push('--' + k, String(v));
  const r = spawnSync(blender(), args, { encoding: 'utf8', timeout: DELAI_BLENDER_MS, windowsHide: true, maxBuffer: 64 << 20 });
  if (r.error) throw new Error('Blender impossible à lancer (' + (r.error.code || r.error.message) + ')');
  const l = String(r.stdout || '').split(/\r?\n/).filter(x => x.startsWith('FINITION_RESULTAT ')).pop();
  if (r.status !== 0 || !l) { const m = (String(r.stderr || '') + String(r.stdout || '')).split(/\r?\n/).filter(x => /Error|Erreur|SystemExit|ratio|aucune|inconnu/i.test(x)).pop(); throw new Error('Blender a échoué : ' + (m || 'code ' + r.status).trim().slice(0, 160)); }
  return JSON.parse(l.slice('FINITION_RESULTAT '.length));
}

// ---------- Traitement ----------
function traiterUne(dir, i, opts) { // i = index dans fiche.finitions ; retourne l'entrée finale
  const f = CAT.fichePath(dir);
  function maj(patch) {
    const update = ()=>{
      const o = lire(f), id = o0.finitions[i].id;
      const d = id ? o.finitions.find(x=>x.id===id) : o.finitions[i];
      if (!d) throw conflit('Demande retirée');
      Object.assign(d,patch);
      ecrire(f,o);
      return d;
    };
    return o0.finitions[i].tache ? require('./taches.js').enLot(update) : update();
  }
  const o0 = lire(f), action = o0.finitions[i].action, cmd = commande(action);
  if (!cmd) throw err('action inconnue : « ' + action + ' » (voir : styles) ; la demande reste « demandee »');
  if(fabrication(o0)) throw conflit("Fabrication : modifier la recette et publier une variante contrôlée");
  const claim = ()=>{
    const current=lire(f).finitions, d=current[i];
    if (current.some(x=>x.etat===E.EN_COURS&&!demandee(x))) throw conflit('Traitement déjà en cours');
    if(!demandee(d) || d.id!==o0.finitions[i].id) throw conflit('Demande déjà traitée ou retirée');
    if(d.tache) {
      const t=require('./taches.js').voir(d.tache).tache;
      if(!t.details.includes(d.id) || ![ET.TACHE.ENVOYEE,ET.TACHE.RECUE,ET.TACHE.EN_COURS].includes(t.etat))
        throw conflit('Tâche de finition indisponible');
    }
    maj({pid:process.pid,etat:E.EN_COURS,debut:new Date().toISOString(),raison:undefined});
  };
  if(o0.finitions[i].tache) require('./taches.js').enLot(claim); else claim();
  try {
    const rel = modele(dir);
    if (!rel) throw new Error('aucun modèle .glb dans l’article');
    const copies = copierOriginal(dir, rel);
    if (!cmd.outil) throw new Error('non disponible : ' + cmd.dispo + ' (original gardé, modèle intact)');
    const p = Object.assign({}, cmd.defauts);
    if (cmd.outil === 'retexturer') { // la demande de Proprietaire : options du CLI d'abord, puis « precision » dans la demande
      const d = o0.finitions[i], lu = lireRetexture(d.precision || d.couleur || d.matiere || '');
      const c = opts.couleur != null ? couleurHex(opts.couleur) : (d.couleur ? couleurHex(d.couleur) : null) || lu.couleur;
      const m = opts.matiere != null ? sans(opts.matiere) : (d.matiere ? sans(d.matiere) : null) || lu.matiere;
      if (opts.couleur != null && !c) throw new Error('couleur inconnue : « ' + String(opts.couleur).slice(0, 30) + ' » (un nom comme rouge, ou #rrggbb)');
      if (m && !MATIERES.includes(m)) throw new Error('matière inconnue : « ' + m.slice(0, 30) + ' » (' + MATIERES.join(', ') + ')');
      if (!c && !m) throw new Error('retexturer : dis la couleur ou la matière voulue (--couleur, --matiere, ou le champ « precision » de la demande) ; original gardé, modèle intact');
      if (c) p.couleur = c;
      if (m) p.matiere = m;
    }
    if (opts.ratio != null && p.ratio != null) p.ratio = Number(opts.ratio);
    if (opts.facteur != null && p.facteur != null) p.facteur = Number(opts.facteur);
    if ((p.ratio != null && !(p.ratio >= 0.01 && p.ratio < 1)) || (p.facteur != null && !(p.facteur > 1 && p.facteur <= 8))) throw new Error('paramètre hors limites (ratio 0.01 à 0.99, facteur 1 à 8)');
    if (cmd.outil === 'upscale') { const ia = realesrgan(); if (ia) p.realesrgan = ia; }
    const cible = path.join(dir, rel), temp = path.join(path.dirname(cible), TEMP);
    const avant = fs.statSync(cible).size;
    // toujours partir de la COPIE de l'original : refaire une finition ne rend pas le modèle plus pauvre à chaque passe
    const res = lancerBlender(cmd.outil, path.join(dir, copies[0]), temp, p);
    fs.renameSync(temp, cible);
    return maj({ etat: ET.ETAT_FINITION.FAITE, fin: new Date().toISOString(), original: copies, modele: rel.split(path.sep).join('/'), octets_avant: avant, octets_apres: res.sortie_octets, details: res });
  } catch (e) {
    try { fs.rmSync(path.join(dir, TEMP), { force: true }); } catch (x) { /* */ }
    return maj({ etat: ET.ETAT_FINITION.ERREUR, fin: new Date().toISOString(), raison: String(e.message).slice(0, 200) });
  }
}
function traiter(ref, opts) {
  opts = opts || {};
  const dir = article(ref), f = CAT.fichePath(dir);
  if (fs.existsSync(journal(f))) {
    const T=require('./taches.js');
    T.enLot(()=>recuperer(f,T));
  }
  if ((lire(f).finitions||[]).some(d=>d.etat===E.EN_COURS&&!demandee(d))) throw conflit('Traitement déjà en cours');
  const idx = (lire(f).finitions || []).map((x, i) => demandee(x) && (!opts.tache || x.tache===opts.tache) ? i : -1).filter(i => i >= 0);
  if (!idx.length) throw err('aucune finition « demandee » pour cet article');
  const out = [];
  for (const i of opts.une ? idx.slice(0, 1) : idx) out.push(Object.assign({ indice: i }, traiterUne(dir, i, opts)));
  return { chemin: dir, resultats: out };
}

// ---------- CLI ----------
const AIDE = `Finitions du Catalogue (copie de l'original, puis traitement réel).
  liste [--json]                          la file : articles avec une finition demandée
  traiter <chemin|id> [--une] [--ratio R] [--facteur F] [--couleur C] [--matiere M]
                                          (retexturer : couleur = nom ou #rrggbb ; matière = metal|plastique|bois|pierre|tissu|caoutchouc)
                                          traite les demandes de cet article (pas de balayage du Catalogue)
  styles [--json]                         commandes officielles ; ce qui s'exécute vraiment
  aide
L'original est copié dans <article>/${DOSSIER_ORIGINAL}/ avant toute modification (jamais écrasé). États : demandee, en-cours, faite, erreur (+ raison).`;
function cli(argv, out) {
  out = out || console.log;
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a === '--json' || a === '--une') o[a.slice(2)] = true; else if (a === '--tache') { if (!/^T-\d+$/.test(argv[++i])) throw err('identifiant de tâche requis'); o.tache=argv[i]; } else if (a === '--ratio' || a === '--facteur' || a === '--couleur' || a === '--matiere') o[a.slice(2)] = argv[++i]; else if (a.startsWith('--')) throw err('option inconnue : ' + a); else pos.push(a); }
  const c = pos[0] || 'aide';
  if (c === 'aide' || c === '--help') return out(AIDE), 0;
  if (c === 'styles') {
    if (o.json) return out(JSON.stringify(COMMANDES.map(x => ({ cle: x.cle, libelle: x.libelle, executable: !!x.outil, note: x.explication || x.dispo })), null, 1)), 0;
    for (const x of COMMANDES) out(x.cle.padEnd(11) + (x.outil ? 'exécutable     ' : 'non disponible ') + x.libelle + ' — ' + (x.explication || x.dispo));
    return 0;
  }
  if (c === 'liste') {
    const q = file();
    if (o.json) return out(JSON.stringify(q, null, 1)), 0;
    if (!q.length) return out('File vide : aucune finition demandée.'), 0;
    for (const a of q) out((a.id || '-') + '  ' + a.nom + '  ' + a.chemin + '\n    ' + a.demandes.map(d => d.action).join(' | '));
    return 0;
  }
  if (c === 'traiter') {
    const r = traiter(pos[1], o);
    for (const x of r.resultats) out('[' + x.etat + '] ' + x.action + (x.raison ? ' — ' + x.raison : x.octets_apres ? ' — ' + x.octets_avant + ' -> ' + x.octets_apres + ' octets, original dans ' + x.original[0] : ''));
    return r.resultats.some(x => x.etat === ET.ETAT_FINITION.ERREUR) ? 1 : 0;
  }
  throw err('commande inconnue : ' + c + '\n' + AIDE);
}

module.exports = { fabrication, demander, annuler, demandee, lireRetexture, couleurHex, COMMANDES, DOSSIER_ORIGINAL, commande, file, traiter, modele, copierOriginal, blender, realesrgan, cli };

if (require.main === module) {
  try { process.exitCode = cli(process.argv.slice(2)); } catch (e) { console.error(e.usage ? e.message : 'Erreur : ' + e.message); process.exitCode = 2; }
}