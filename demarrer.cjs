'use strict';
// Sonde du lanceur. N'ouvre rien et ne contacte que la boucle locale.
// 0 = URL vérifiée, 2 = connexion refusée avant démarrage, 1 = autre erreur.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: attendre } = require('node:timers/promises');

function configuration(env = process.env) {
  if (Number(process.versions.node.split('.')[0]) < 24 || !process.getBuiltinModule('node:sqlite')) {
    throw new Error('Node.js 24 ou plus récent avec node:sqlite est requis.');
  }
  const { version } = require('./Tools/Workshop/edition-publique.json');
  if (version !== require('./Tools/Workshop/Core/version.js')) throw new Error('Version du programme incorrecte.');
  const port = env.WORKSHOP_PORT || '48000';
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) throw new Error('WORKSHOP_PORT invalide.');
  const lan = env.WORKSHOP_LAN === '1';
  if (lan && (env.WORKSHOP_LOCAL_ONLY === '1' ||
      ['WORKSHOP_TLS_CERT', 'WORKSHOP_TLS_KEY', 'WORKSHOP_ACCES_FICHIER'].some(k =>
        !env[k] || !path.isAbsolute(env[k]) || !fs.statSync(env[k], { throwIfNoEntry: false })?.isFile()))) {
    throw new Error('Configuration LAN incomplète ou incompatible avec WORKSHOP_LOCAL_ONLY. Voir README.md.');
  }
  const sonde = (lan ? 'https' : 'http') + '://127.0.0.1:' + port;
  const instance = crypto.createHash('sha256').update(path.resolve(__dirname).toLowerCase(), 'utf8').digest('hex').slice(0, 16);
  if (!lan) return { sonde, origine: sonde, instance, version };
  // L'API reste sondée en boucle locale. Vérifier le certificat du serveur
  // pour l'IP privée affichée dans le navigateur, même si 127.0.0.1 n'y figure pas.
  const ca = fs.readFileSync(env.WORKSHOP_TLS_CERT);
  const cert = new crypto.X509Certificate(ca);
  const ip = Object.values(require('node:os').networkInterfaces()).flat()
    .find(a => a?.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)
      && cert.checkIP(a.address))?.address;
  if (!ip) throw new Error('Le certificat doit couvrir une IPv4 privée de cette machine.');
  const tls = {
    ca, allowPartialTrustChain: true, rejectUnauthorized: true,
    checkServerIdentity(_host, recu) {
      if (!cert.raw.equals(recu.raw)) return new Error('Certificat du serveur inattendu.');
      return require('node:tls').checkServerIdentity(ip, recu);
    }
  };
  return { sonde, origine: 'https://' + ip + ':' + port, instance, version, tls };
}

function verifierReponse(code, type, corps, cible) {
  if (code !== 200 || !/^application\/json(?:\s*;|$)/i.test(type || '')) throw new Error('Réponse HTTP inattendue.');
  const ping = JSON.parse(corps);
  if (ping?.ok !== true || ping.outil !== 'Accueil' || ping.instance !== cible.instance ||
      ping.version !== cible.version) {
    throw new Error('Autre instance ou version incompatible.');
  }
}

function sonder(cible) {
  const client = cible.origine.startsWith('https:') ? require('node:https') : require('node:http');
  return new Promise((resolve, reject) => {
    const req = client.get(cible.sonde + '/api/ping', {
      agent: false, signal: AbortSignal.timeout(1800), ...cible.tls
    }, res => {
      const blocs = [];
      let taille = 0;
      res.on('error', reject);
      res.on('data', bloc => {
        taille += bloc.length;
        if (taille > 4096) res.destroy(new Error('Réponse trop longue.'));
        else blocs.push(bloc);
      });
      res.on('end', () => {
        try {
          verifierReponse(res.statusCode, res.headers['content-type'], Buffer.concat(blocs).toString('utf8'), cible);
          resolve(true);
        } catch (e) { reject(e); }
      });
    });
    req.on('error', e => e.code === 'ECONNREFUSED' ? resolve(false) : reject(e));
  });
}

async function verifier(cible, demarrage) {
  const limite = Date.now() + 20000;
  do {
    try { if (await sonder(cible)) return cible.origine; }
    catch { throw new Error('Service étranger ou réponse non vérifiable sur ' + cible.origine + '. Aucune ouverture.'); }
    if (!demarrage) return null;
    await attendre(300);
  } while (Date.now() < limite);
  throw new Error('Délai de démarrage dépassé. Consultez la console du serveur.');
}

module.exports = { configuration, verifierReponse, verifier };
if (require.main === module) {
  Promise.resolve().then(() => verifier(configuration(), process.argv[2] === '--attendre')).then(url => {
    if (url) console.log(url);
    else process.exitCode = 2;
  }).catch(e => { console.error(e.message); process.exitCode = 1; });
}
