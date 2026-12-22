// Voice Forge, l'explorateur de voix (12 déc. 2026) : parcourir n'importe quel dossier en LECTURE SEULE, lister toutes les voix qui
// s'y trouvent (sous-dossiers compris), en écouter une, la retoucher (leviers du studio + filtres simples) et « Enregistrer sous » une
// NOUVELLE voix dans un nouveau dossier. La source n'est jamais modifiée ; rien n'est écrit dans Database/Classeur.
//
// Une voix = un dossier qui a un fiche.json et au moins un audio (dans le dossier ou ses sous-dossiers ; un sous-dossier qui a sa propre
// fiche.json est une autre voix), ou un fichier audio seul (hors de tout dossier-voix).
// Fichier principal d'une voix (ordre de préférence) : maître, démo, référence, sinon le premier audio.
//
//   racines()                                     -> [{ nom, chemin, existe }]
//   dossiers(chemin)                              -> { chemin, parent, dossiers: [{ nom, chemin, enfants }] }
//   lister(chemin, { q, etat, moteur })           -> { chemin, voix: [...], etats: [...], moteurs: [{ id, nom, n }], tronque }
//   (chaque voix a « moteurs » : les identifiants de moteurs.js, lus dans sa fiche ; « inconnu » = aucun)
//   detail(chemin)                                -> { voix, fichiers: [{ nom, rel, chemin, duree }], fiche, fiche_brute }
//   apercu({ source, fichier, reglages })         -> { fichier, duree, reglages }      (dans les données : voiceforge/explorateur)
//   enregistrerSous({ source, fichier, reglages, destination, nom }) -> { chemin, audio, fiche }
'use strict';
const FUSEAU = process.env.WORKSHOP_TIMEZONE || require('../../../Workshop/Core/chemins.js').reglage('fuseau', undefined) || undefined; // fuseau de la machine, ou WORKSHOP_TIMEZONE (nom IANA)
const fs = require('fs');
const path = require('path');
const N = require('../../../Workshop/Core/noyau.js');
const M = require('./moteur.js');
const MO = require('./moteurs.js');

const EXT_AUDIO = ['.wav', '.mp3', '.ogg', '.flac', '.m4a'];
const MIME = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.m4a': 'audio/mp4' };
const SAUTER = new Set(['.git', 'node_modules', '.venv', '.venv-qwen', '__pycache__', '$RECYCLE.BIN', 'System Volume Information']);
const MAX_VOIX = 3000, MAX_ENTREES = 60000;
const erreur = (m, statut) => Object.assign(new Error(m), { statut: statut || 400 });
const estAudio = n => EXT_AUDIO.includes(path.extname(n).toLowerCase());
const slash = p => p.split(path.sep).join('/');
const lc = s => process.platform === 'win32' ? String(s).toLowerCase() : String(s);
const sous = (enfant, parent) => { const r = path.relative(parent, enfant); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };
const memeOuSous = (enfant, parent) => lc(path.resolve(enfant)) === lc(path.resolve(parent)) || sous(lc(path.resolve(enfant)), lc(path.resolve(parent)));
const relEngine = p => { const r = path.relative(N.ENGINE, p); return r && !r.startsWith('..') && !path.isAbsolute(r) ? slash(r) : slash(path.resolve(p)); };
const TRAVAIL = () => path.join(N.dossierDonnees(), 'voiceforge', 'explorateur');
const CLASSEUR = () => path.join(N.ENGINE, 'Database', 'Classeur');
const VOIX_CATALOGUE = () => require('../../../Workshop/Core/catalogue.js').cheminRayon('Voix');

// Un chemin donné par la page ou un modèle : absolu, ou relatif à Grok_Engine. Normalisé ; jamais d'octet nul.
function chemin(c) {
  const s = String(c == null ? '' : c).trim().replace(/^"|"$/g, '');
  if (!s || s.includes('\0')) throw erreur('chemin vide');
  return path.resolve(path.isAbsolute(s) ? s : path.join(N.ENGINE, s));
}
function dossierExistant(c) {
  const d = chemin(c);
  let st; try { st = fs.statSync(d); } catch (e) { throw erreur('dossier introuvable : ' + d, 404); }
  if (!st.isDirectory()) throw erreur('ce n\'est pas un dossier : ' + d);
  return d;
}
function lireFiche(d) {
  const f = path.join(d, 'fiche.json');
  let brut = null; try { brut = fs.readFileSync(f, 'utf8'); } catch (e) { return { existe: false, fiche: null, brut: null }; }
  if (brut.charCodeAt(0) === 0xFEFF) brut = brut.slice(1);
  try { const o = JSON.parse(brut); return { existe: true, fiche: o && typeof o === 'object' && !Array.isArray(o) ? o : null, brut }; }
  catch (e) { return { existe: true, fiche: null, brut }; }
}

// ---------- Durées, lues dans l'en-tête (wav, flac, ogg, mp3) ; null si illisible. Aucun programme externe : la liste reste rapide. ----------
function lireOctets(f, debut, n) {
  const fd = fs.openSync(f, 'r');
  try { const b = Buffer.alloc(n); const lu = fs.readSync(fd, b, 0, n, Math.max(0, debut)); return b.subarray(0, lu); } finally { fs.closeSync(fd); }
}
function dureeAudio(f) {
  try {
    const taille = fs.statSync(f).size, ext = path.extname(f).toLowerCase(), b = lireOctets(f, 0, 65536);
    const arrondi = x => isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : null;
    if (ext === '.wav') {
      if (b.length < 12 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
      let o = 12, debit = 0;
      while (o + 8 <= b.length) {
        const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
        if (id === 'fmt ' && o + 20 <= b.length) debit = b.readUInt32LE(o + 16);
        if (id === 'data') { const reel = taille - o - 8; return debit ? arrondi((n && n !== 0xFFFFFFFF ? Math.min(n, reel) : reel) / debit) : null; }
        o += 8 + n + (n % 2);
      }
      return null;
    }
    if (ext === '.flac') {
      if (b.toString('ascii', 0, 4) !== 'fLaC' || b.length < 26) return null;
      const s = 8 + 10, sr = (b[s] << 12) | (b[s + 1] << 4) | (b[s + 2] >> 4), total = (b[s + 3] & 0x0F) * 4294967296 + b.readUInt32BE(s + 4);
      return sr ? arrondi(total / sr) : null;
    }
    if (ext === '.ogg') {
      let sr = 0, pre = 0; const v = b.indexOf('\x01vorbis', 0, 'latin1'), op = b.indexOf('OpusHead', 0, 'latin1');
      if (v >= 0 && v + 16 <= b.length) sr = b.readUInt32LE(v + 12);
      else if (op >= 0 && op + 12 <= b.length) { sr = 48000; pre = b.readUInt16LE(op + 10); }
      if (!sr) return null;
      const n = Math.min(taille, 65536), fin = lireOctets(f, taille - n, n), i = fin.lastIndexOf('OggS', fin.length, 'latin1');
      if (i < 0 || i + 14 > fin.length) return null;
      const g = fin.readUInt32LE(i + 6) + fin.readUInt32LE(i + 10) * 4294967296;
      return arrondi((g - pre) / sr);
    }
    if (ext === '.mp3') {
      let o = 0;
      if (b.toString('ascii', 0, 3) === 'ID3' && b.length >= 10) o = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
      let t = b, base = 0;
      if (o >= b.length) { t = lireOctets(f, o, 65536); base = o; o = 0; } // longue étiquette ID3 (pochette)
      for (; o + 4 <= t.length; o++) {
        if (t[o] !== 0xFF || (t[o + 1] & 0xE0) !== 0xE0) continue;
        const ver = (t[o + 1] >> 3) & 3, couche = (t[o + 1] >> 1) & 3, bi = t[o + 2] >> 4, si = (t[o + 2] >> 2) & 3, mono = (t[o + 3] >> 6) === 3;
        if (ver === 1 || couche !== 1 || bi === 0 || bi === 15 || si === 3) continue; // couche III seulement
        const v1 = ver === 3;
        const kbps = (v1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[bi];
        const sr = [44100, 48000, 32000][si] / (ver === 3 ? 1 : ver === 2 ? 2 : 4), parTrame = v1 ? 1152 : 576;
        const x = o + 4 + (v1 ? (mono ? 17 : 32) : (mono ? 9 : 17)), tag = t.toString('ascii', x, x + 4);
        if ((tag === 'Xing' || tag === 'Info') && x + 12 <= t.length && (t.readUInt32BE(x + 4) & 1)) return arrondi(t.readUInt32BE(x + 8) * parTrame / sr);
        return arrondi((taille - base - o) * 8 / (kbps * 1000));
      }
      return null;
    }
  } catch (e) { /* illisible */ }
  return null;
}

// ---------- Une voix : sa fiche, ses audios, son fichier principal ----------
// Les audios d'un dossier-voix : récursif, sauf dans un sous-dossier qui a sa propre fiche.json (une autre voix) ; triés : moins profonds d'abord.
function audiosDe(d, budget) {
  const out = [];
  const fouiller = (x, k) => {
    let e = []; try { e = fs.readdirSync(x, { withFileTypes: true }); } catch (er) { return; }
    budget.n += e.length;
    for (const y of e) {
      const p = path.join(x, y.name);
      if (y.isDirectory()) { if (k < 6 && !SAUTER.has(y.name) && !y.name.startsWith('.') && !fs.existsSync(path.join(p, 'fiche.json'))) fouiller(p, k + 1); }
      else if (y.isFile() && estAudio(y.name)) out.push(p);
    }
  };
  fouiller(d, 0);
  const prof = p => path.relative(d, p).split(path.sep).length;
  return out.sort((a, b) => prof(a) - prof(b) || a.localeCompare(b, 'fr'));
}
const cle = n => path.basename(n).toLowerCase();
function principal(d, f, audios) {
  const dans = rel => { if (typeof rel !== 'string' || !rel) return null; const p = path.resolve(d, rel); return audios.find(a => lc(a) === lc(p)) || null; };
  const ref = f && f.reference && typeof f.reference === 'object' ? f.reference : {};
  const pr = ref.prompt_retenu && typeof ref.prompt_retenu === 'object' ? ref.prompt_retenu : {};
  const nom = re => audios.find(a => re.test(cle(a))) || null;
  const maitre = dans(f && f.maitre) || dans(ref.fichier) || nom(/(^|[_\-. ])ma[iî]tre([_\-. ]|$)|__reference\.[a-z0-9]+$/);
  if (maitre) return { fichier: maitre, role: 'maitre' };
  const demo = dans(f && f.demo) || nom(/^demo\.|__ecoute\.[a-z0-9]+$/);
  if (demo) return { fichier: demo, role: 'demo' };
  const reference = dans(f && typeof f.reference === 'string' ? f.reference : '') || dans(pr.fichier) || nom(/^reference\.|__prompt_retenu\.[a-z0-9]+$/);
  if (reference) return { fichier: reference, role: 'reference' };
  return audios.length ? { fichier: audios[0], role: 'audio' } : null;
}
const chaine = v => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 300) : '';
function infoVoix(d, f, audios, base) {
  f = f || {};
  const id = path.basename(d), m = /^VM-([HF])(\d{1,3})-/i.exec(chaine(f.id) || id), p = principal(d, f, audios);
  return { type: 'dossier', id, nom: chaine(f.nom) || chaine(f.id) || id, chemin: d, rel: slash(path.relative(base, d)) || '.', engine: relEngine(d),
    etat: chaine(f.etat) || chaine(f.statut), genre: chaine(f.genre) || (m ? (m[1].toUpperCase() === 'H' ? 'homme' : 'femme') : ''),
    age: chaine(f.age) || (m ? m[2] : ''), langue: chaine(f.langue), description: chaine(f.nom_court) || chaine(f.description_fr) || chaine(f.description),
    principal: p ? { chemin: p.fichier, rel: slash(path.relative(d, p.fichier)), role: p.role } : null, duree: p ? dureeAudio(p.fichier) : null, nb_audio: audios.length,
    moteurs: MO.deFiche(f) };
}
function infoFichier(f, base) {
  return { type: 'fichier', id: path.basename(f, path.extname(f)), nom: path.basename(f), chemin: f, rel: slash(path.relative(base, f)), engine: relEngine(f),
    etat: '', genre: '', age: '', langue: '', description: '', principal: { chemin: f, rel: path.basename(f), role: 'audio' }, duree: dureeAudio(f), nb_audio: 1, moteurs: [] };
}

// ---------- Navigation ----------
function racines() {
  const l = [['Voix du Catalogue', VOIX_CATALOGUE()], ['Sons du Catalogue', require('../../../Workshop/Core/catalogue.js').cheminRayon('Sons')], ['Catalogue', N.dossierCatalogue()],
    ['Prises de Voice Forge (données)', path.join(N.dossierDonnees(), 'voiceforge')]];
  return l.map(([nom, c]) => ({ nom, chemin: path.resolve(c), existe: fs.existsSync(c) }));
}
function dossiers(c) {
  const d = dossierExistant(c);
  let e = []; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch (er) { throw erreur('dossier illisible : ' + d); }
  const out = e.filter(x => x.isDirectory() && !SAUTER.has(x.name) && !x.name.startsWith('.')).map(x => {
    const p = path.join(d, x.name); let enfants = false;
    try { enfants = fs.readdirSync(p, { withFileTypes: true }).some(y => y.isDirectory() && !SAUTER.has(y.name) && !y.name.startsWith('.')); } catch (er) { /* illisible */ }
    return { nom: x.name, chemin: p, enfants };
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }));
  const parent = path.dirname(d);
  return { chemin: d, engine: relEngine(d), parent: parent !== d ? parent : null, dossiers: out };
}
// Toutes les voix sous un dossier (lui compris). q : texte (nom, id, chemin, description, genre, état, moteur) ; etat : état exact (« sans » = vide) ;
// moteur : un identifiant de moteurs.js (« inconnu » = aucun moteur lu dans la fiche).
function lister(c, o) {
  o = o || {};
  const base = dossierExistant(c), voix = [], budget = { n: 0 };
  let tronque = false;
  const marcher = (d, k) => {
    if (tronque) return;
    if (voix.length >= MAX_VOIX || budget.n >= MAX_ENTREES) { tronque = true; return; }
    let e = []; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch (er) { return; }
    budget.n += e.length;
    if (e.some(x => x.isFile() && x.name.toLowerCase() === 'fiche.json')) {
      const audios = audiosDe(d, budget);
      if (audios.length) {
        voix.push(infoVoix(d, lireFiche(d).fiche, audios, base));
        // les sous-dossiers qui ont leur propre fiche.json sont d'autres voix : on y descend quand même
        const autres = []; const chercher = (x, j) => { let f = []; try { f = fs.readdirSync(x, { withFileTypes: true }); } catch (er) { return; }
          for (const y of f) { if (!y.isDirectory() || SAUTER.has(y.name) || y.name.startsWith('.')) continue; const p = path.join(x, y.name);
            if (fs.existsSync(path.join(p, 'fiche.json'))) autres.push(p); else if (j < 6) chercher(p, j + 1); } };
        chercher(d, 0);
        for (const p of autres) marcher(p, k + 1);
        return;
      }
    }
    for (const x of e) if (x.isFile() && estAudio(x.name)) voix.push(infoFichier(path.join(d, x.name), base));
    if (k < 20) for (const x of e) if (x.isDirectory() && !SAUTER.has(x.name) && !x.name.startsWith('.')) marcher(path.join(d, x.name), k + 1);
  };
  marcher(base, 0);
  const etats = [...new Set(voix.map(v => v.etat || ''))].sort();
  const compte = {}; for (const v of voix) for (const m of (v.moteurs.length ? v.moteurs : ['inconnu'])) compte[m] = (compte[m] || 0) + 1;
  const moteurs = Object.keys(compte).sort((a, b) => compte[b] - compte[a] || a.localeCompare(b)).map(id => ({ id, nom: id === 'inconnu' ? 'moteur inconnu' : MO.nom(id), n: compte[id] }));
  const q = String(o.q || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let l = voix;
  if (q) l = l.filter(v => [v.nom, v.id, v.rel, v.description, v.genre, v.etat, v.langue, v.moteurs.join(' ')].join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q));
  if (o.etat) l = l.filter(v => o.etat === 'sans' ? !v.etat : v.etat === o.etat);
  if (o.moteur) l = l.filter(v => o.moteur === 'inconnu' ? !v.moteurs.length : v.moteurs.includes(o.moteur));
  l.sort((a, b) => a.rel.localeCompare(b.rel, 'fr', { numeric: true }));
  return { chemin: base, engine: relEngine(base), voix: l, total: voix.length, etats, moteurs, tronque };
}
// Une voix ouverte : tous ses audios (avec durée), sa fiche (lecture seule).
function detail(c) {
  const p = chemin(c);
  let st; try { st = fs.statSync(p); } catch (e) { throw erreur('voix introuvable : ' + p, 404); }
  if (st.isFile()) {
    if (!estAudio(p)) throw erreur('ce n\'est pas un fichier audio');
    return { voix: infoFichier(p, path.dirname(p)), fichiers: [{ nom: path.basename(p), rel: path.basename(p), chemin: p, duree: dureeAudio(p) }], fiche: null, fiche_brute: null };
  }
  const lu = lireFiche(p), audios = audiosDe(p, { n: 0 });
  if (!lu.existe || !audios.length) throw erreur('ce dossier n\'est pas une voix (il faut un fiche.json et au moins un audio)');
  return { voix: infoVoix(p, lu.fiche, audios, path.dirname(p)),
    fichiers: audios.map(a => ({ nom: path.basename(a), rel: slash(path.relative(p, a)), chemin: a, duree: dureeAudio(a) })),
    fiche: lu.fiche, fiche_brute: lu.fiche ? null : String(lu.brut || '').slice(0, 200000) };
}
// Un fichier audio à servir (lecture seule) : seulement un audio existant.
function audioServable(c) {
  const p = chemin(c);
  if (!estAudio(p) || p.split(/[\\/]/).includes('..')) throw erreur('refusé', 403);
  let st; try { st = fs.statSync(p); } catch (e) { throw erreur('introuvable', 404); }
  if (!st.isFile()) throw erreur('introuvable', 404);
  return { fichier: p, type: MIME[path.extname(p).toLowerCase()] || 'application/octet-stream' };
}

// ---------- Leviers : le traitement du studio (moteur.js) ----------
// Tous les leviers, bornés comme ils seront appliqués : hauteur, vitesse, effet (bornes() du studio) + filtres simples (bornesFiltres()).
function reglages(r) { r = r || {}; return Object.assign(M.bornes(r), M.bornesFiltres(r)); }
// L'audio à traiter : la source est un fichier audio, ou un dossier-voix (alors « fichier » choisit un de ses audios, sinon le principal).
function audioSource(source, fichier) {
  const d = detail(source);
  if (d.voix.type === 'fichier') return { audio: d.voix.chemin, voix: d };
  if (fichier) {
    const f = chemin(path.isAbsolute(String(fichier)) ? fichier : path.join(d.voix.chemin, String(fichier)));
    const a = d.fichiers.find(x => lc(x.chemin) === lc(f));
    if (!a) throw erreur('ce fichier n\'est pas un audio de cette voix');
    return { audio: a.chemin, voix: d };
  }
  if (!d.voix.principal) throw erreur('cette voix n\'a pas d\'audio');
  return { audio: d.voix.principal.chemin, voix: d };
}
async function rendre(audio, r, sortie) {
  await M.traiter(audio, sortie, { hauteur: r.hauteur, vitesse: r.vitesse, effet: r.effet, filtres: r });
  return dureeAudio(sortie);
}
// Aperçu : dans les données (voiceforge/explorateur), jamais à côté de la source ; les 20 derniers restent.
async function apercu(o) {
  o = o || {};
  const { audio } = audioSource(o.source, o.fichier), r = reglages(o.reglages);
  const dir = TRAVAIL(); fs.mkdirSync(dir, { recursive: true });
  const sortie = path.join(dir, 'apercu-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) + '.wav');
  const duree = await rendre(audio, r, sortie);
  try { const vieux = fs.readdirSync(dir).filter(n => /^apercu-.*\.wav$/.test(n)).map(n => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t).slice(20);
    for (const v of vieux) fs.unlinkSync(path.join(dir, v.n)); } catch (e) { /* ménage : tant pis */ }
  return { fichier: sortie, duree, reglages: r, source: relEngine(audio) };
}
// Nom d'une nouvelle voix (le nom de son dossier) : lettres, chiffres, espace, - _ . ; pas de séparateur ni de « .. ».
function nomValide(n) {
  const s = String(n == null ? '' : n).trim().slice(0, 80);
  if (!s) throw erreur('donne un nom à la nouvelle voix');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.\-]*$/u.test(s) || /\.\.|[. ]$/.test(s) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) throw erreur('nom refusé : lettres, chiffres, espace, - _ . seulement');
  return s;
}
const heureLocale = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute; };
// Enregistrer sous : un NOUVEAU dossier <destination>/<nom>/ avec maitre.wav (l'audio traité) et fiche.json. Refus si le dossier existe,
// si la destination est (ou est sous) Database/Classeur ; la source n'est que lue. Le rendu se fait d'abord dans les données : un échec
// de ffmpeg ne laisse aucun dossier.
async function enregistrerSous(o) {
  o = o || {};
  const nom = nomValide(o.nom);
  const dest = dossierExistant(o.destination || '');
  if (memeOuSous(dest, CLASSEUR())) throw erreur('refusé : on n\'écrit jamais dans Database/Classeur', 403);
  const cible = path.join(dest, nom);
  if (path.dirname(cible) !== dest) throw erreur('nom refusé');
  if (fs.existsSync(cible)) throw erreur('ce dossier existe déjà : ' + cible, 409);
  const { audio, voix } = audioSource(o.source, o.fichier), r = reglages(o.reglages);
  const tmp = path.join(TRAVAIL(), 'rendu-' + Date.now().toString(36) + '.wav'); fs.mkdirSync(TRAVAIL(), { recursive: true });
  const duree = await rendre(audio, r, tmp);
  try { fs.mkdirSync(cible); } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* */ } throw erreur(e.code === 'EEXIST' ? 'ce dossier existe déjà : ' + cible : 'dossier impossible à créer : ' + e.message, e.code === 'EEXIST' ? 409 : 500); }
  const f = voix.fiche || {}, fiche = { nom, type: 'voix', etat: 'idee', derive_de: relEngine(voix.voix.type === 'fichier' ? audio : voix.voix.chemin), derive_de_fichier: relEngine(audio),
    reglages: r, date: heureLocale(), fuseau: FUSEAU || Intl.DateTimeFormat().resolvedOptions().timeZone, maitre: 'maitre.wav', duree_s: duree, outil: 'Voice Forge (explorateur, Enregistrer sous)' };
  for (const k of ['moteur', 'provenance', 'origine', 'licence', 'langue', 'genre', 'age', 'accent']) if (f[k] !== undefined && f[k] !== null && f[k] !== '') fiche[k] = f[k];
  // le moteur qui a fait la voix source (mêmes identifiants que le panneau ⚙️ Moteurs) ; la retouche, elle, est faite par ffmpeg
  const mo = voix.voix.moteurs || []; if (mo.length) fiche.moteurs = mo;
  if (!fiche.genre && voix.voix.genre) fiche.genre = voix.voix.genre;
  if (!fiche.age && voix.voix.age) fiche.age = voix.voix.age;
  fs.copyFileSync(tmp, path.join(cible, 'maitre.wav'));
  try { fs.unlinkSync(tmp); } catch (e) { /* */ }
  fs.writeFileSync(path.join(cible, 'fiche.json'), JSON.stringify(fiche, null, 1), 'utf8');
  try { N.journal('voiceforge', 'enregistrer-sous', relEngine(cible)); } catch (e) { /* journal : facultatif */ }
  return { chemin: cible, engine: relEngine(cible), audio: path.join(cible, 'maitre.wav'), fiche };
}

module.exports = { racines, dossiers, lister, detail, audioServable, apercu, enregistrerSous, reglages, dureeAudio, EXT_AUDIO };
