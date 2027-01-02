'use strict';

// Le découpage TCP ne correspond pas aux caractères. Conserver les octets
// jusqu'à la fin, avec la même limite que pour une requête non fragmentée.
function lireCorps(req, max) {
  return new Promise((resolve, reject) => {
    const fragments = [];
    let taille = 0, fini = false;
    function refuser(statut, message) {
      if (fini) return;
      fini = true;
      fragments.length = 0;
      reject(Object.assign(new Error(message), { statut }));
    }
    req.on('error', () => refuser(400, 'Lecture interrompue'));
    req.on('aborted', () => refuser(400, 'Lecture interrompue'));
    req.on('data', morceau => {
      if (fini) return; // drainer le reste pour que le client puisse lire le 413
      taille += morceau.length;
      if (taille > max) return refuser(413, 'Corps trop gros');
      fragments.push(morceau);
    });
    req.on('end', () => {
      if (fini) return;
      try {
        const texte = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(fragments, taille));
        const corps = texte ? JSON.parse(texte) : {};
        if (!corps || typeof corps !== 'object' || Array.isArray(corps)) return refuser(400, 'Objet JSON attendu');
        fini = true;
        resolve(corps);
      } catch { refuser(400, 'JSON ou UTF-8 illisible'); }
    });
  });
}
module.exports = lireCorps;
