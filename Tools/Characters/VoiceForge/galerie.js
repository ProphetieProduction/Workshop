// Voice Forge : la lecture des voix du Catalogue (rayon Voix), partagée par le serveur (galerie « Mes voix ») et le moteur
// (direModele : une voix modèle retrouvée par son id). Aucune dépendance vers serveur.js ni moteur.js (pas de boucle).
'use strict';
const fs = require('fs');
const path = require('path');
const N = require('../../../Workshop/Core/noyau.js');

const EXT_SON = ['.wav', '.mp3', '.ogg', '.m4a', '.flac'];
const txt = (v, max) => String(v === undefined || v === null ? '' : v).slice(0, max || 500);
// La galerie : chaque voix du Catalogue avec un son à écouter (démo, sinon un échantillon, sinon un fichier de sa série).
// Deux formats de fiche : l'ancien (reference = nom de fichier, nom, demo) et les voix modèles (Catalog/Characters/Voices/Base, schéma
// « voix-modele/... » : reference = objet { fichier, prompt_retenu: { fichier, texte } }, etat, description_fr ; voir Base/LISEZMOI.md).
// Une fiche illisible ou étrange est sautée, jamais toute la liste. Ordre : approuvées, puis les autres, puis les essais ; alphabétique dans chaque groupe.
const MODELES = () => path.join(require('../../../Workshop/Core/catalogue.js').cheminRayon('Voix'), 'Base');
const chaine = (v, max) => typeof v === 'string' || typeof v === 'number' ? txt(v, max || 500) : '';
const fichierDans = (d, rel) => { if (typeof rel !== 'string' || !rel) return null; const p = path.resolve(d, rel); return p.startsWith(path.resolve(d) + path.sep) && fs.existsSync(p) ? p : null; };
function voixGalerie(a) {
  const d = a.chemin, f = (() => { try { const o = N.lireJson(path.join(d, 'fiche.json')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } })();
  const sons = []; const fouiller = (x, k) => { let e = []; try { e = fs.readdirSync(x, { withFileTypes: true }); } catch (er) { return; }
    for (const y of e) { if (sons.length > 0) return; const p = path.join(x, y.name); if (y.isDirectory()) { if (k < 3) fouiller(p, k + 1); } else if (EXT_SON.includes(path.extname(y.name).toLowerCase())) sons.push(p); } };
  const modele = /^voix-modele\//.test(String(f.schema || '')) || path.resolve(path.dirname(d)).toLowerCase() === path.resolve(MODELES()).toLowerCase();
  if (!modele) {
    const demo = fichierDans(d, f.demo) || (fouiller(d, 0), sons[0] || null);
    return { chemin: d, nom: chaine(f.nom) || a.nom, genre: chaine(f.genre), age: chaine(f.age), langue: chaine(f.langue), tags: Array.isArray(f.tags) ? f.tags : [], description: chaine(f.description, 2000),
      statut: chaine(f.statut), etat: chaine(f.etat) || chaine(f.statut), demo, reglages: f.reglages || null, reference: typeof f.reference === 'string' && f.reference ? path.join(d, f.reference) : null, moteur: chaine(f.moteur) };
  }
  // Voix modèle : id = le dossier ; genre et âge apparent lus dans l'ID (VM-<H|F><âge>-…), sinon vides.
  const id = path.basename(d), m = /^VM-([HF])(\d{1,3})-/i.exec(id);
  const ref = f.reference && typeof f.reference === 'object' ? f.reference : {}, pr = ref.prompt_retenu && typeof ref.prompt_retenu === 'object' ? ref.prompt_retenu : {};
  const cherche = (sous, fin) => { try { const n = fs.readdirSync(path.join(d, sous)).find(x => x.toLowerCase().endsWith(fin)); return n ? path.join(d, sous, n) : null; } catch (e) { return null; } };
  const maitre = fichierDans(d, typeof f.reference === 'string' ? f.reference : ref.fichier) || cherche('reference', '__reference.wav');
  const invite = fichierDans(d, pr.fichier) || cherche('reference', '__prompt_retenu.wav');
  const demo = cherche('ecoute', '__ecoute.mp3') || fichierDans(d, f.demo) || maitre || (fouiller(d, 0), sons[0] || null);
  return { chemin: d, id, nom: id, modele: true, etat: chaine(f.etat) || 'essai', statut: chaine(f.statut), nom_court: chaine(f.nom_court),
    genre: m ? (m[1].toUpperCase() === 'H' ? 'homme' : 'femme') : '', age: m ? m[2] : '', langue: chaine(f.langue), accent: chaine(f.accent),
    tags: Array.isArray(f.tags) ? f.tags : [], description: chaine(f.description_fr, 2000) || chaine(f.description, 2000),
    reference: invite || maitre, maitre, prompt: invite ? { fichier: invite, texte: chaine(pr.texte, 2000) } : null, demo, reglages: null, moteur: chaine(f.moteur) };
}
const groupeGalerie = v => v.etat === 'approuvee' || v.etat === 'verrouillee' ? 0 : v.etat === 'essai' ? 2 : 1;
function galerie() {
  let articles = []; try { articles = N.listerArticles({ rayon: 'Voix' }); } catch (e) { return []; }
  const out = [];
  for (const a of articles) { try { if (a && a.chemin) out.push(voixGalerie(a)); } catch (e) { /* fiche cassée : sautée */ } }
  return out.sort((x, y) => groupeGalerie(x) - groupeGalerie(y) || String(x.nom).localeCompare(String(y.nom), 'fr'));
}
// Une voix modèle par son id (le nom de son dossier dans Characters/Voices/Base), ou null.
function voixModele(id) { return galerie().find(v => v.modele && v.id === id) || null; }

module.exports = { EXT_SON, galerie, voixModele, MODELES };
