'use strict';
// Mot de passe de l'atelier (Proprietaire, 22 dec. 2026) : toute requete qui ne vient PAS de la machine elle-meme (boucle locale)
// doit presenter une session ouverte avec le mot de passe. La boucle locale (127.0.0.1, ::1, ::ffff:127.0.0.1) reste libre
// pour la garde (sonde /api/sante), Genie et les bots locaux.
// Depuis le dossier de l'installation, avec node ou runtime\node.exe :
//   node Tools/Workshop/Interface/acces-atelier.js --configurer  (saisie masquée ou une ligne sur stdin)
//   node Tools/Workshop/Interface/acces-atelier.js --revoquer   (tous les appareils)
// Aucun secret en argument. Le paquet public a son propre vérificateur hors dépôt.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const PUBLIC = fs.existsSync(path.join(__dirname, '..', 'edition-publique.json'));
// Le format v1 fixe les coûts : aucune option de calcul ne vient du fichier.
const SCRYPT_V1 = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const FORMAT = /^workshop\$scrypt\$v1\$([0-9a-f]{32})\$([0-9a-f]{64})$/;

const NOM_COOKIE = 'atelier_session';
const DUREE_SESSION_MS = 30 * 24 * 3600 * 1000; // 30 jours
const MAX_ECHECS = 5;            // echecs par adresse avant blocage
const FENETRE_ECHECS_MS = 15 * 60 * 1000;
const BLOCAGE_MS = 15 * 60 * 1000;
const MAX_ECHECS_GLOBAL = 50;    // tous visiteurs confondus
const BLOCAGE_GLOBAL_MS = 5 * 60 * 1000;

function fichierMotDePasse() {
  if (process.env.WORKSHOP_ACCES_FICHIER) return process.env.WORKSHOP_ACCES_FICHIER;
  const base = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');
  return path.join(base, 'Workshop', PUBLIC ? 'acces-atelier.scrypt' : 'acces-atelier.txt');
}
// Suspension réversible du studio uniquement : si le fichier %LOCALAPPDATA%\Workshop\acces-atelier.suspendu existe,
// le verrou est suspendu et l'atelier repond sans mot de passe comme avant. Le code du verrou et le mot de passe restent intacts.
// Pour reactiver : supprimer (ou renommer) ce fichier ; l'etat est relu a chaque requete, sans redemarrage.
function fichierSuspension() {
  if (process.env.WORKSHOP_ACCES_SUSPENSION) return process.env.WORKSHOP_ACCES_SUSPENSION;
  return path.join(path.dirname(fichierMotDePasse()), 'acces-atelier.suspendu');
}
function estSuspendu() { return !PUBLIC && fs.existsSync(fichierSuspension()); }

// Ne conserver ni le secret du studio ni un condensat réutilisable sur disque.
// L'identité du fichier détecte aussi une recréation à contenu identique.
const cleMemoire = crypto.randomBytes(32);
function lireAcces() {
  try {
    const f = fichierMotDePasse();
    const stat = fs.statSync(f, { bigint: true });
    if (!stat.isFile() || !stat.size || stat.size > 8192n) return null;
    const contenu = fs.readFileSync(f);
    const texte = new TextDecoder('utf-8', { fatal: true }).decode(contenu).trim();
    const match = FORMAT.exec(texte);
    if (!texte || (!match && (PUBLIC || texte.startsWith('workshop$scrypt$')))) return null;
    const version = crypto.createHmac('sha256', cleMemoire)
      .update([f, stat.dev, stat.ino, stat.birthtimeNs, stat.ctimeNs, stat.mtimeNs].join('\0'))
      .update(contenu).digest('hex');
    return match ? { version, sel: Buffer.from(match[1], 'hex'), valeur: Buffer.from(match[2], 'hex') }
      : { version, ancien: texte };
  } catch { return null; } // retrait, lecture refusée ou fichier invalide
}
function verificateurConfigure() { return !!actualiser()?.valeur; }

async function configurer(mot) {
  // La limite en octets garantit que le formulaire encodé tient dans les 4096 octets.
  if (typeof mot !== 'string' || [...mot.trim()].length < 15 || Buffer.byteLength(mot) > 1024 || /[\x00-\x1f\x7f]/.test(mot))
    throw Error('Choisissez au moins 15 caractères, sur une ligne de 1024 octets au plus.');
  const sel = crypto.randomBytes(16);
  const valeur = await scrypt(mot, sel, 32, SCRYPT_V1);
  const f = fichierMotDePasse();
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = f + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, 'workshop$scrypt$v1$' + sel.toString('hex') + '$' + valeur.toString('hex') + '\n',
      { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, f);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  revoquerSessions();
}
function estBoucle(req) {
  const a = String((req.socket && req.socket.remoteAddress) || '').toLowerCase();
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
function egal(a, b) {
  const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb) && String(a).length === String(b).length;
}
function lireCookie(req, nom) {
  const c = String(req.headers?.cookie || '');
  for (const part of c.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === nom) return part.slice(i + 1).trim();
  }
  return '';
}
function echapper(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function suiteSure(s) { // seulement un chemin local, jamais une autre origine
  s = String(s || '/');
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\') || s.startsWith('/acces') || /[^\x21-\x7e]/.test(s)) return '/';
  return s;
}

const sessions = new Map();  // jeton -> expiration
const calculs = new Set();   // une vérification par adresse, deux scrypt au plus
let version = null;
let generation = 0;
const echecs = new Map();    // adresse -> { n, debut, bloqueJusqua }
let glob = { n: 0, debut: 0, bloqueJusqua: 0 };

function revoquerSessions() {
  sessions.clear();
  generation++; // invalide aussi les vérifications asynchrones en cours
}
function actualiser() {
  const acces = estSuspendu() ? null : lireAcces();
  const nouvelle = acces?.version || null;
  if (nouvelle !== version) {
    revoquerSessions();
    version = nouvelle;
  }
  return acces;
}
function sessionValide(req) {
  if (!sessions.size || !actualiser()) return false;
  const j = lireCookie(req, NOM_COOKIE);
  if (!/^[a-f0-9]{64}$/.test(j)) return false;
  const exp = sessions.get(j);
  if (!exp) return false;
  if (exp <= Date.now()) { sessions.delete(j); return false; }
  return true;
}
function ouvrirSession() {
  const maintenant = Date.now();
  for (const [j, fin] of sessions) if (fin <= maintenant) sessions.delete(j);
  if (sessions.size >= 1024) sessions.delete(sessions.keys().next().value);
  const jeton = crypto.randomBytes(32).toString('hex');
  sessions.set(jeton, maintenant + DUREE_SESSION_MS);
  return jeton;
}
async function verifierMot(acces, mot, ip) {
  if (!acces || !mot) return false;
  calculs.add(ip);
  try {
    return acces.valeur
      ? crypto.timingSafeEqual(await scrypt(mot, acces.sel, 32, SCRYPT_V1), acces.valeur)
      : egal(mot, acces.ancien);
  } catch { return false; }
  finally { calculs.delete(ip); }
}
function cookie(req, jeton) {
  const securite = req.socket?.encrypted ? '; Secure' : '';
  const duree = jeton ? Math.floor(DUREE_SESSION_MS / 1000) : 0;
  return NOM_COOKIE + '=' + jeton + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + duree + securite;
}
function adresse(req) { return String((req.socket && req.socket.remoteAddress) || '?'); }
function bloque(ip) {
  const t = Date.now();
  if (glob.bloqueJusqua > t) return true;
  const e = echecs.get(ip);
  return !!(e && e.bloqueJusqua > t);
}
function noterEchec(ip) {
  const t = Date.now();
  let e = echecs.get(ip);
  if (!e || t - e.debut > FENETRE_ECHECS_MS) e = { n: 0, debut: t, bloqueJusqua: 0 };
  e.n++;
  if (e.n >= MAX_ECHECS) { e.bloqueJusqua = t + BLOCAGE_MS; e.n = 0; e.debut = t; }
  echecs.set(ip, e);
  if (t - glob.debut > FENETRE_ECHECS_MS) glob = { n: 0, debut: t, bloqueJusqua: 0 };
  glob.n++;
  if (glob.n >= MAX_ECHECS_GLOBAL) { glob.bloqueJusqua = t + BLOCAGE_GLOBAL_MS; glob.n = 0; glob.debut = t; }
  if (echecs.size > 5000) for (const [k, v] of echecs) if (v.bloqueJusqua < t && t - v.debut > FENETRE_ECHECS_MS) echecs.delete(k);
}

function page(message, suite) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Atelier - connexion</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#11151c;color:#e8e8e8;font-family:system-ui,Segoe UI,sans-serif}
form{background:#1b2130;padding:28px 26px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.5);width:min(92vw,340px)}
h1{font-size:1.3rem;margin:0 0 6px}p{margin:0 0 16px;color:#aab;font-size:.95rem}
label{display:block;margin-bottom:6px;font-size:.9rem}input{width:100%;box-sizing:border-box;padding:11px;font-size:1.05rem;border-radius:8px;border:1px solid #3a4560;background:#0e1219;color:#fff}
button{margin-top:16px;width:100%;padding:11px;font-size:1.05rem;border:0;border-radius:8px;background:#3d7bfd;color:#fff;cursor:pointer}
.msg{color:#ff8a80;margin:12px 0 0}</style></head><body>
<form method="post" action="/acces/connexion" autocomplete="on">
<h1>${PUBLIC ? 'Workshop' : 'Atelier de Proprietaire'}</h1><p>Cet atelier est privé. Entre le mot de passe pour continuer.</p>
<input type="hidden" name="suite" value="${echapper(suite)}">
<label for="mdp">Mot de passe</label>
<input id="mdp" name="motdepasse" type="password" autocomplete="current-password" autofocus required>
<button type="submit">Entrer</button>
${message ? `<p class="msg">${echapper(message)}</p>` : ''}
</form></body></html>`;
}
function repondre(res, statut, type, corps, entetes) {
  const h = Object.assign({ 'Content-Type': type, 'Content-Length': Buffer.byteLength(corps), 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }, entetes || {});
  res.writeHead(statut, h);
  res.end(corps);
}
function veutHtml(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const d = req.headers['sec-fetch-dest'];
  if (d) return d === 'document' || d === 'iframe';
  return /text\/html/.test(String(req.headers.accept || ''));
}
function lireCorps(req, max) {
  return new Promise((ok, ko) => { const b = []; let n = 0;
    req.on('data', x => { n += x.length; if (n > max) { ko(new Error('trop gros')); req.destroy(); } else b.push(x); });
    req.on('end', () => ok(Buffer.concat(b).toString('utf8'))); req.on('error', ko); });
}

// Renvoie true si la requete a ete traitee (refusee ou page de connexion) ; false si elle peut continuer.
async function verifier(req, res) {
  if (estSuspendu()) { revoquerSessions(); return false; } // suspension du studio uniquement
  let u; try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { u = new URL('/', 'http://127.0.0.1'); }
  const p = u.pathname;
  const local = estBoucle(req);

  if (p === '/acces/connexion' && req.method === 'POST') {
    if (local) { res.writeHead(302, { Location: '/' }); res.end(); return true; }
    const ip = adresse(req);
    let corps = '';
    try { corps = await lireCorps(req, 4096); } catch (e) { repondre(res, 413, 'text/plain; charset=utf-8', 'Requête trop grosse'); return true; }
    const f = new URLSearchParams(corps);
    const suite = suiteSure(f.get('suite'));
    if (bloque(ip) || calculs.has(ip) || calculs.size >= 2) { repondre(res, 429, 'text/html; charset=utf-8', page('Trop d’essais. Réessaie dans quelques minutes.', suite)); return true; }
    const attendu = actualiser(), debut = generation;
    const donne = f.get('motdepasse') || '';
    // Pendant scrypt, le fichier ou les sessions peuvent avoir été révoqués.
    const correct = await verifierMot(attendu, donne, ip);
    if (!correct || actualiser()?.version !== attendu.version || generation !== debut) {
      noterEchec(ip);
      await new Promise(r => setTimeout(r, 400));
      if (bloque(ip)) { repondre(res, 429, 'text/html; charset=utf-8', page('Trop d’essais. Réessaie dans quelques minutes.', suite)); return true; }
      repondre(res, 401, 'text/html; charset=utf-8', page(attendu ? 'Mot de passe incorrect.' : 'Accès non configuré sur le PC.', suite));
      return true;
    }
    echecs.delete(ip);
    const jeton = ouvrirSession();
    res.writeHead(303, { Location: suite, 'Set-Cookie': cookie(req, jeton), 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }
  if (p === '/acces/deconnexion') {
    const j = lireCookie(req, NOM_COOKIE); if (j) sessions.delete(j);
    res.writeHead(303, { Location: '/', 'Set-Cookie': cookie(req, ''), 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }
  if (local) return false;
  if (sessionValide(req)) return false;
  if (p === '/acces' || veutHtml(req)) {
    const suite = suiteSure(p + (u.search || ''));
    repondre(res, 401, 'text/html; charset=utf-8', page('', suite));
    return true;
  }
  repondre(res, 401, 'application/json; charset=utf-8', JSON.stringify({ erreur: 'mot de passe requis' }));
  return true;
}

// Le processus de commande ne possède aucune session. Une nouvelle date de
// modification signale la révocation aux serveurs, sans réécrire leur secret.
function revoquerAppareils() {
  const f = fichierMotDePasse();
  const avant = fs.statSync(f);
  if (!avant.isFile()) throw Error('Fichier d’accès non valide.');
  const maintenant = Date.now();
  fs.utimesSync(f, avant.atime, new Date(Math.abs(maintenant - avant.mtimeMs) < 2000 ? maintenant - 4000 : maintenant));
  if (fs.statSync(f).mtimeMs === avant.mtimeMs) throw Error('Date du fichier d’accès inchangée.');
  revoquerSessions();
}
async function saisie() {
  const input = process.stdin;
  if (!input.isTTY) {
    let ligne = '';
    input.setEncoding('utf8');
    for await (const bloc of input) {
      ligne += bloc;
      if (ligne.length > 1026) throw Error('Entrée trop longue.');
    }
    return ligne.replace(/\r?\n$/, '');
  }
  // Readline gère le clavier en mode brut. Sa sortie muette évite l'écho
  // du secret et l'historique reste désactivé.
  const output = new (require('node:stream').Writable)({ write(_b, _e, fin) { fin(); } });
  const rl = require('node:readline').createInterface({ input, output, terminal: true, historySize: 0 });
  rl.on('SIGINT', () => rl.close());
  const demander = texte => new Promise((ok, ko) => {
    process.stderr.write(texte);
    const annuler = () => ko(Error('Saisie interrompue.'));
    rl.once('close', annuler);
    rl.question('', mot => {
      rl.off('close', annuler);
      process.stderr.write('\n');
      ok(mot);
    });
  });
  try {
    const mot = await demander('Nouveau mot de passe (15 caractères minimum) > ');
    if (mot !== await demander('Confirmation > ')) throw Error('Les deux saisies sont différentes.');
    return mot;
  } finally { rl.close(); }
}
async function cli(args) {
  if (args.length === 1 && args[0] === '--configurer') {
    await configurer(await saisie());
    console.log('Vérificateur enregistré. Les anciennes sessions seront refusées.');
  } else if (args.length === 1 && args[0] === '--revoquer') {
    revoquerAppareils();
    console.log('Tous les appareils devront se reconnecter dès la prochaine requête.');
  } else {
    console.error('Utilisez node acces-atelier.js --configurer ou --revoquer. Aucun mot de passe en argument.');
    process.exitCode = 2;
  }
}
module.exports = { verifier, estBoucle, sessionValide, fichierMotDePasse, fichierSuspension, estSuspendu,
  verificateurConfigure, configurer, revoquerSessions, revoquerAppareils };
if (require.main === module) cli(process.argv.slice(2)).catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
