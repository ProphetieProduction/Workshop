// Mode anglais : aucun indice du français dans les outils (Steve, 28 nov. 2026, 11 h 52, lives sur X).  node test-langue-dom.js [--captures [dossier]]
// Lance une instance d'essai de l'Accueil (ACCUEIL_ESSAI=1, données et photo d'arborescence dans %TEMP% : l'observateur ne voit
// pas le vrai dépôt, donc un nom de dossier réel ne peut pas faire échouer le test) et du Catalogue (lecture seule), choix de langue
// dans un fichier de %TEMP% (absent = anglais ; jamais le vrai choix.json), puis ouvre chaque outil dans Chrome headless (CDP, zéro dépendance)
// et cherche des mots français courants dans le DOM RENDU : texte (visible ou caché), <title>, title / aria-label / placeholder / alt / label,
// et dans la console du navigateur. Exclus : <script>, <style>, <code>, <kbd>, <pre>, <textarea>, les champs saisis (valeurs) et tout
// élément marqué translate="no" (noms de fichiers, données de Steve : elles restent telles quelles).
// Vérifie aussi le sélecteur : fermé = « 🌐 EN » seul, aucune autre langue dans le DOM ; la liste n'apparaît qu'au clic.
// --captures : une capture PNG par outil (défaut %TEMP%\langue-cap\<outil>-en.png).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const ICI = __dirname, DIR_PROGRAMME = path.resolve(ICI, '..', '..'), ENGINE = path.resolve(DIR_PROGRAMME, '..', '..');
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const i = process.argv.indexOf('--captures');
const CAPTURES = i < 0 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? path.resolve(process.argv[i + 1]) : path.join(os.tmpdir(), 'langue-cap'));
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'test-langue-dom-'));
const dodo = ms => new Promise(r => setTimeout(r, ms));
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const repond = (port, chemin) => new Promise(ok => http.get({ host: '127.0.0.1', port, path: chemin }, r => { r.resume(); ok(r.statusCode < 500); }).on('error', () => ok(false)));

// Mots français courants (et accents). Sert aussi dans la page (copié tel quel par toString).
function francais(s) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/[éèêëàâçùûôîïœ«»]/i.test(s)) return 'accent';
  if (/\bfr-(CA|FR)\b|fran[cç]ais|qu[ée]b[ée]c/i.test(s)) return 'langue française nommée';
  const m = /(^|[^\p{L}])(le|la|les|des|du|une|aucun|aucune|pour|avec|sans|dans|sur|est|sont|pas|ici|rien|tâche|taches?|ouvrir|fermer|enregistrer|chargement|erreur|fichier|dossier|choisir|annuler|oui|voir|retour|nouvelle|clique|cliquez|glisse|glissez|lecture|aperçu|introuvable|refusé|semaine|jours?|repos|marche|course|saut|assis|geste|mouvement|captures?|personnages?|modèles?)(?=$|[^\p{L}])/iu.exec(s);
  return m ? m[2] : null;
}

// ---------- Chrome headless (CDP) ----------
async function chrome() {
  const port = await portLibre(), prof = fs.mkdtempSync(path.join(T, 'chrome-'));
  const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + prof, '--window-size=1600,900', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--mute-audio', '--no-first-run', '--hide-scrollbars', '--lang=en-US', 'about:blank'], { stdio: 'ignore' });
  let liste;
  for (let k = 0; k < 75; k++) { try { liste = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); if (liste.find(t => t.type === 'page')) break; } catch (e) { /* attend */ } await dodo(200); }
  const ws = new WebSocket(liste.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const att = new Map(), consoleMsgs = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && att.has(d.id)) { att.get(d.id)(d); att.delete(d.id); }
    if (d.method === 'Runtime.consoleAPICalled') consoleMsgs.push(d.params.type + ' ' + d.params.args.map(a => a.value !== undefined ? a.value : a.description || '').join(' '));
    if (d.method === 'Runtime.exceptionThrown') consoleMsgs.push('exception ' + ((d.params.exceptionDetails.exception || {}).description || d.params.exceptionDetails.text)); };
  const C = (method, params) => new Promise(r => { const n = ++id; att.set(n, r); ws.send(JSON.stringify({ id: n, method, params: params || {} })); });
  await C('Page.enable'); await C('Runtime.enable');
  await C('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const ev = async js => { const r = await C('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true }); if (r.result && r.result.exceptionDetails) throw new Error('eval : ' + JSON.stringify(r.result.exceptionDetails.exception && r.result.exceptionDetails.exception.description)); return r.result && r.result.result ? r.result.result.value : undefined; };
  return {
    consoleMsgs, ev,
    async aller(url, ms) { consoleMsgs.length = 0; await C('Page.navigate', { url }); await dodo(ms || 3500); },
    async capture(f) { const r = await C('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); },
    async clic(sel) { const p = await ev('(()=>{const e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return null;const b=e.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];})()');
      if (!p) return false; for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await C('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 }); await dodo(500); return true; },
    fermer() { try { ws.close(); } catch (e) { /* */ } try { ch.kill(); } catch (e) { /* */ } },
  };
}

// Dans la page : toutes les chaînes d'interface (texte, attributs, titre), avec un chemin lisible pour le rapport.
const SONDE = '(' + function (francaisSrc) {
  const francais = eval('(' + francaisSrc + ')'); // eslint-disable-line no-eval
  const SAUTER = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'KBD', 'PRE', 'TEXTAREA', 'TEMPLATE']); // le texte SVG compte (étiquettes de la scène)
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'label', 'data-tip'];
  const fautes = [], vus = new Set();
  const chemin = el => { const p = []; for (let e = el; e && e.nodeType === 1 && p.length < 4; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : e.classList && e.classList[0] ? '.' + e.classList[0] : '')); return p.join('>'); };
  const noter = (ou, s) => { const m = francais(s); const cle = ou + '|' + s; if (m && !vus.has(cle)) { vus.add(cle); fautes.push(ou + ' [' + m + '] « ' + String(s).replace(/\s+/g, ' ').trim().slice(0, 90) + ' »'); } };
  noter('title', document.title);
  (function parcourir(racine) {
    const w = document.createTreeWalker(racine, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(n) {
      if (n.nodeType === 1 && (SAUTER.has(n.tagName.toUpperCase()) || n.getAttribute('translate') === 'no')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT; } });
    for (let n = w.currentNode; n; n = w.nextNode()) {
      if (n.nodeType === 3) { if (n.parentElement && !SAUTER.has(n.parentElement.tagName.toUpperCase())) noter(chemin(n.parentElement), n.nodeValue); continue; }
      for (const a of ATTRS) if (n.hasAttribute && n.hasAttribute(a)) noter(chemin(n) + '@' + a, n.getAttribute(a));
      if (n.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(n.type)) noter(chemin(n) + '@value', n.value);
      if (n.shadowRoot) parcourir(n.shadowRoot);
      if (n.tagName === 'IFRAME') { try { if (n.contentDocument && n.contentDocument.body) parcourir(n.contentDocument.body); } catch (e) { /* autre origine */ } }
    }
  })(document.documentElement);
  return fautes;
} + ')(' + JSON.stringify(francais.toString()) + ')';

(async () => {
  assert.ok(fs.existsSync(CHROME), 'Chrome introuvable : ' + CHROME + ' (variable CHROME)');
  const [pA, pC] = [await portLibre(), await portLibre()];
  const base = Object.assign({}, process.env, { WORKSHOP_LANGUE_CHOIX: path.join(T, 'choix.json'), WORKSHOP_NOIDLE: '1', TRI_NOIDLE: '1' });
  delete base.WORKSHOP_PORT;
  fs.mkdirSync(path.join(T, 'webhooks')); fs.mkdirSync(path.join(T, 'donnees'));
  const RAC = path.join(T, 'racine');
  fs.mkdirSync(path.join(RAC, 'known'), { recursive: true });
  const photo = path.join(T, 'arborescence.json');
  fs.writeFileSync(photo, JSON.stringify({ format: 1, titre: 'language-test fixture', racine: RAC, exclus: [], regle: 'Frozen test tree.', dossiers: ['known'] }));
  const envA = Object.assign({}, base, {
    WORKSHOP_PORT: String(pA), ACCUEIL_ESSAI: '1', GROK_DONNEES: path.join(T, 'donnees'), ACCUEIL_POKES: path.join(T, 'pokes.jsonl'), ACCUEIL_WEBHOOKS: path.join(T, 'webhooks'),
    GROK_WEBHOOKS: path.join(T, 'webhooks'), ACCUEIL_PUBLIES: path.join(T, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(T, 'webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_PASSES: '', ACCUEIL_CONFLITS: path.join(T, 'conflits.json'),
    ACCUEIL_ARBORESCENCE: photo, ACCUEIL_RACINE: RAC, ACCUEIL_TEMOIN_DEPOTS: RAC, ACCUEIL_SANS_GARDIEN: '1',
    GROK_TACHES_DB: path.join(T, 'taches.db'), GROK_TACHES_EXPORT: path.join(T, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', VISIONNEUSE_SANS_EXPLORATEUR: '1',
  });
  const envC = Object.assign({}, base, { WORKSHOP_PORT: String(pC), TRI_JOURNAL: path.join(T, 'journal-catalogue.txt'), TRI_ROOTS: path.join(ENGINE, 'Catalog') });
  const procs = [], sorties = {};
  const lancer = (nom, dossier, env) => { const p = spawn(process.execPath, ['serveur.js'], { cwd: dossier, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    sorties[nom] = ''; p.stdout.on('data', x => sorties[nom] += x); p.stderr.on('data', x => sorties[nom] += x); procs.push(p); };
  lancer('accueil', path.join(DIR_PROGRAMME, 'accueil'), envA);
  lancer('catalogue', path.join(require('../chemins.js').PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue'), envC);
  let nav = null, ok = 0, toutes = [];
  const cas = s => { ok++; console.log('ok   ' + s); };
  try {
    for (const [nom, port, p] of [['accueil', pA, '/api/ping'], ['catalogue', pC, '/']]) {
      let pret = false; for (let k = 0; k < 80 && !pret; k++) { await dodo(250); pret = await repond(port, p); }
      assert.ok(pret, nom + " : l'instance d'essai ne répond pas\n" + sorties[nom]);
    }
    nav = await chrome();
    const A = 'http://127.0.0.1:' + pA, CAT = 'http://127.0.0.1:' + pC;
    async function verifier(nom, url, avant, ms) {
      if (url) await nav.aller(url, ms);
      if (avant) { await nav.ev(avant); await dodo(2500); }
      const lang = await nav.ev('document.documentElement.lang');
      const fautes = (await nav.ev(SONDE)) || [];
      const consoleFr = nav.consoleMsgs.filter(m => francais(m)).map(m => 'console : « ' + m.slice(0, 120) + ' »');
      if (CAPTURES) await nav.capture(path.join(CAPTURES, nom + '-en.png'));
      const tout = (lang === 'en' ? [] : ['<html lang="' + lang + '">']).concat(fautes, consoleFr);
      if (tout.length) toutes.push(nom + ' :\n    ' + tout.join('\n    '));
      console.log((tout.length ? 'FR   ' : 'ok   ') + nom + (tout.length ? ' : ' + tout.length + ' trace(s) de français' : ' : aucune trace de français'));
      if (!tout.length) ok++;
    }
    // Accueil, puis ses fenêtres (Babillard, visionneuse)
    await verifier('accueil', A + '/');
    // Sélecteur fermé : « 🌐 EN » seul, aucune autre langue dans le DOM
    const ferme = await nav.ev("(()=>{const s=document.querySelector('#choixLangue');return s?{t:s.innerText.trim(),h:s.innerHTML}:null})()");
    assert.ok(ferme, 'sélecteur #choixLangue absent');
    assert.strictEqual(ferme.t.replace(/\s+/g, ' '), '🌐 EN', 'sélecteur fermé : « 🌐 EN » seulement');
    assert.ok(!/FR|Fran|fr"/.test(ferme.h), 'sélecteur fermé : aucune autre langue dans le DOM (' + ferme.h + ')');
    assert.ok(await nav.clic('#choixLangue .langue-ouvrir'), 'bouton du sélecteur');
    const ouvert = await nav.ev("[...document.querySelectorAll('#choixLangue .langue-liste [data-langue]')].map(b=>b.dataset.langue)");
    assert.deepStrictEqual(ouvert, ['en', 'fr'], 'liste des langues au clic');
    if (CAPTURES) await nav.capture(path.join(CAPTURES, 'selecteur-ouvert-en.png'));
    await nav.clic('#horloge'); // clic dehors : la liste se referme (et disparaît du DOM)
    assert.strictEqual(await nav.ev("document.querySelectorAll('#choixLangue .langue-liste').length"), 0, 'clic dehors : liste refermée');
    cas('sélecteur : fermé « 🌐 EN » seul (aucune autre langue dans le DOM), liste au clic, refermée au clic dehors');
    await verifier('babillard', null, "ouvrirMur && ouvrirMur()");
    await verifier('visionneuse', A + '/', "ouvrirVisionneuse('Outils/Workshop/icones')");
    for (const m of ['soulforge', 'crazythreads', 'perfectmotion', 'voiceforge', 'jukebox']) await verifier(m, A + '/m/' + m + '/', null, m === 'perfectmotion' ? 15000 : 3500); // Perfect Motion : la salle 3D se charge
    await verifier('catalogue', CAT + '/');
    assert.deepStrictEqual(toutes, [], 'du français en mode anglais :\n  ' + toutes.join('\n  '));
    console.log('\ntest-langue-dom : OK (' + ok + ' cas)' + (CAPTURES ? ' ; captures dans ' + CAPTURES : ''));
  } catch (e) {
    console.error(e.message || e); process.exitCode = 1;
  } finally {
    if (nav) nav.fermer();
    for (const p of procs) { try { p.kill(); } catch (e) { /* */ } }
    await dodo(800); try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* fichiers encore ouverts : %TEMP% */ }
  }
})();
