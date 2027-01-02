// Journal des erreurs de l'Accueil (T-000648, Proprietaire, 28 nov. 2026) : les erreurs de l'application (réponse 500, exception qui
// fait tomber le serveur) étaient perdues ; la garde ne notait que « serveur absent : relance ». Une ligne par erreur, dans
// Databases/Taches/erreurs-accueil.txt (hors git, voir .gitignore) :
//   heure ISO <TAB> origine <TAB> MÉTHODE chemin (sans ?requête) <TAB> code HTTP ou « - » <TAB> message <TAB> début de la pile
// Jamais d'en-tête, de corps, de cookie, d'adresse complète ni de clé : toute URL du message devient [url], tout « clé=… », « token=… »
// devient « …=[masqué] ». GROK_DONNEES (essais) ou ACCUEIL_ERREURS déplacent le fichier. Plus de 300 Ko : on garde les 500 dernières lignes.
// Un journal qui échoue ne doit jamais faire échouer une requête.
'use strict';
const fs = require('fs');
const path = require('path');

function fichier() {
  if (process.env.ACCUEIL_ERREURS) return path.resolve(process.env.ACCUEIL_ERREURS);
  const C = require('../Core/chemins.js');
  return path.join(C.donneesEssai() || C.DONNEES_DEFAUT, 'erreurs-accueil.txt');
}
const champ = (v, n) => String(v === undefined || v === null ? '' : v).replace(/[\t\r\n]+/g, ' ').trim().slice(0, n);
function masquer(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[url]')
    .replace(/\b(cl[ée]|key|token|secret|authorization|mot ?de ?passe|password)(\s*[=:]\s*|\s+)\S+/gi, (m, k, sep) => k + (sep.trim() || ' ') + '[masqué]');
}
function pile(e) {
  const l = String((e && e.stack) || '').split('\n').slice(1, 4).map(x => x.trim().replace(/^at\s+/, ''));
  return masquer(l.join(' | '));
}
// origine : 'requete' | 'reponse-500' | 'exception' | 'promesse' ; req : { method, url } ; code : statut HTTP ; e : l'erreur (facultative)
function journaliser(origine, req, code, e) {
  try {
    const f = fichier(), url = req && req.url ? String(req.url).split('?')[0] : '-';
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const message = e ? (e && e.message !== undefined ? e.message : e) : '';
    fs.appendFileSync(f, [new Date().toISOString(), champ(origine, 20), req ? champ((req.method || '?') + ' ' + masquer(url), 160) : '-', code || '-', champ(masquer(message), 200), e ? champ(pile(e), 300) : ''].join('\t') + '\n', 'utf8');
    if (fs.statSync(f).size > 300000) { const L = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); fs.writeFileSync(f, L.slice(-500).join('\n') + '\n', 'utf8'); }
  } catch (x) { /* voir l'en-tête */ }
}
// Au serveur : toute réponse 500 (sa cause si on la connaît), puis les exceptions qui l'arrêtent. L'arrêt reste un arrêt (code 1) :
// la garde relance le serveur comme avant ; seule la cause est désormais gardée.
function installer(proc) {
  proc.on('uncaughtException', (e, origine) => { journaliser(origine === 'unhandledRejection' ? 'promesse' : 'exception', null, 0, e); proc.exit(1); });
}
// À appeler au début du gestionnaire de requêtes : note la réponse 500 une fois qu'elle est partie ; req._cause = l'erreur attrapée.
function surveiller(req, res) {
  res.on('finish', () => { if (res.statusCode >= 500) journaliser('reponse-500', req, res.statusCode, req._cause); });
}
module.exports = { journaliser, installer, surveiller, fichier, masquer };