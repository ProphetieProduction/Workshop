// Perfect Motion, module du Workshop (Steve, 23-26 nov. 2026) : l'atelier qui MODIFIE une animation, sans Blender.
// Servi par le serveur du Workshop sous /m/perfectmotion/ (aucun port à lui). Le TRI se fait au Catalogue (seul écrivain des statuts).
//
// Sources : Catalog/Characters/Body/Base/<groupe>/<corps>/Animations/*.fbx et Catalog/Characters/Animations/<article>/index.json (clips[] : fichier, clip, source…), lu par noyau/clips.js. Sans index : paquet brut.
// Enregistrer (le navigateur écrit un .glb : le squelette riggé du modèle choisi + l'animation retouchée ; rien d'externe) :
//   - « sous » : une NOUVELLE animation dans Catalog/Characters/Animations/Retouches/<Modèle>/<nom>.glb, « à valider » ; l'originale ne bouge pas.
//   - « remplacer » : le FBX d’un corps reste intact, la retouche le remplace à la lecture. Pour un pack indexé, l'originale est DÉPLACÉE dans Archives/Catalogue/Animations/… (jamais effacée) et marquée
//     « éliminé » au Catalogue avec « remplacée par … » (elle ne traîne plus parmi les bonnes). Une retouche remplacée part aussi aux Archives.
// L'article Retouches a sa fiche.json et son index.json, tenus ICI (le script du spécialiste des personnages ne les régénère pas).
// API (sous /m/perfectmotion/api/) : GET clips · POST enregistrer { source, nom, mode: 'sous'|'remplacer', modele, base64 }
'use strict';
// Messages affichés par la page (erreurs) : langue de l'interface (noyau/langue, clés perfectmotion.srv.*).
function noyau(rel) {
  try { return require('../../../Workshop/Core/' + rel); } catch (e1) {
    try { return require('../../../Workshop/Interface/noyau/' + rel); } catch (e2) { throw e1; }
  }
}
const LT = (k, v) => { try { return noyau('langue/serveur.js').t('perfectmotion.srv.' + k, v); } catch (e) { return k; } };
const fs = require('fs');
const path = require('path');
const ET = noyau('etats.js');
const CL = noyau('clips.js');
const ENGINE = noyau('chemins.js').ENGINE;
const WB = require('./personnages-wannabe.js').creerApi(ENGINE, () => require('../../../Workshop/Chantier/module.js').personnages().filter(x=>x.groupe==='Wannabe'));
const RACINE = () => path.resolve(process.env.PERFECTMOTION_ANIMATIONS || path.join(ENGINE, 'Catalog', 'Characters', 'Animations'));
const ARCHIVES = () => path.resolve(process.env.PERFECTMOTION_ARCHIVES || path.join(ENGINE, 'Archives', 'Catalogue', 'Animations'));
const RETOUCHES = 'Retouches', SOURCES = 'Sources';
const LISIBLES = new Set(['.fbx', '.glb']);
const FI = ET.FICHE;
const posix = p => p.split(path.sep).join('/');
const relEngine = abs => posix(path.relative(ENGINE, abs));
const err = (m, s) => Object.assign(new Error(m), { statut: s || 400 });
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

function lireJson(f) { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
function ecrireJson(f, o) { const t = JSON.stringify(o, null, 2) + '\n'; fs.writeFileSync(f + '.tmp', t, 'utf8'); fs.renameSync(f + '.tmp', f); }
function fichiersDe(dir, prof) {
  const l = [];
  if (prof > 5) return l;
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return l; }
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name === 'Essais') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) l.push(...fichiersDe(p, prof + 1));
    else if (LISIBLES.has(path.extname(e.name).toLowerCase())) l.push(p);
  }
  return l;
}

// Chaque corps possède ses FBX, sans index. Leur nom de fichier identifie aussi les états du jeu.
const BASE = () => path.resolve(RACINE(), '..', 'Body', 'Base');
function enfants(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => !e.name.startsWith('.')); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function clipsCorps(res, articles) {
  for (const groupe of enfants(BASE()).filter(e => e.isDirectory())) {
    const groupeDir = path.join(BASE(), groupe.name);
    for (const corps of enfants(groupeDir).filter(e => e.isDirectory())) {
      const dir = path.join(groupeDir, corps.name);
      if (!fs.existsSync(path.join(dir, 'fiche.json'))) continue;
      const fbxs = enfants(path.join(dir, 'Animations')).filter(e => e.isFile() && /\.fbx$/i.test(e.name));
      if (!fbxs.length) continue;
      const article = 'Body/Base/' + groupe.name + '/' + corps.name, verdicts = CL.statutsClips(dir);
      articles.push({ article, nom: corps.name, n: fbxs.length });
      for (const f of fbxs) {
        const fichier = 'Animations/' + f.name, v = verdicts[fichier] || {};
        res.push({ id: article + '/' + fichier, article, corps: corps.name, source: 'Tripo', nom: path.parse(f.name).name,
          chemin: relEngine(path.join(dir, fichier)), statut: FI.connu(v.statut) ? v.statut : FI.A_VALIDER });
      }
    }
  }
}
function clips() {
  const R = RACINE(), res = [], articles = [], remplaces = new Set();
  clipsCorps(res, articles);
  let dirs = enfants(R).filter(d => d.isDirectory());
  if (!res.length && !fs.existsSync(R)) return { clips: [], articles: [], erreur: LT('dossierIntrouvable', { x: relEngine(R) }) };
  // Catalog/Characters/Animations/Sources/<pack> (migration du 13 déc. 2026) : chaque pack reste un article à lui, nommé « Sources/<pack> »
  dirs = dirs.flatMap(d => d.name === SOURCES && !fs.existsSync(path.join(R, d.name, 'fiche.json'))
    ? (() => { try { return fs.readdirSync(path.join(R, d.name), { withFileTypes: true }).filter(x => x.isDirectory() && !x.name.startsWith('.')).map(x => ({ name: SOURCES + '/' + x.name })); } catch (e) { return []; } })()
    : [{ name: d.name }]);
  for (const d of dirs) {
    const dir = path.join(R, ...d.name.split('/')), ff = path.join(dir, 'fiche.json');
    if (!fs.existsSync(ff)) { articles.push({ article: d.name, nom: d.name, n: 0, brut: true, sansFiche: true, fichiers: fichiersDe(dir, 0).length }); continue; }
    let fiche = {}; try { fiche = lireJson(ff); } catch (e) { fiche = {}; }
    const liste = CL.clipsDe(dir);
    if (!liste) { articles.push({ article: d.name, nom: fiche.nom || d.name, licence: fiche.licence || '', n: 0, brut: true, fichiers: fichiersDe(dir, 0).length }); continue; }
    const verdicts = CL.statutsClips(dir);
    const retouches = new Map();
    if (d.name === RETOUCHES) {
      for (const c of lireJson(path.join(dir, 'index.json')).clips) retouches.set(c.fichier, c);
    }
    articles.push({ article: d.name, nom: fiche.nom || d.name, licence: fiche.licence || '', n: liste.length });
    for (const c of liste) {
      const v = verdicts[c.fichier] || {};
      const retouche = retouches.get(c.fichier);
      if (retouche?.remplace && v.statut !== FI.ELIMINE) remplaces.add(retouche.remplace);
      res.push({ id: d.name + '/' + c.fichier, article: d.name, source: c.source || d.name, nom: c.nom, chemin: relEngine(path.join(dir, c.fichier)),
        corps: retouche ? c.fichier.split('/')[0] : undefined, remplace: retouche?.remplace, depuis: retouche?.depuis,
        images: c.images, statut: FI.connu(v.statut) ? v.statut : FI.A_VALIDER, remplace_par: v.remplace_par || '' });
    }
  }
  return { clips: res.filter(c => !remplaces.has(c.id)), articles };
}

function trouver(liste, id) {
  const c = liste.find(c => c.id === id);
  if (!c) throw err(LT('clipIntrouvable', { x: id }), 404);
  const fichier = c.id.slice(c.article.length + 1);
  const dir = c.article.startsWith('Body/Base/') ? path.join(BASE(), c.article.slice('Body/Base/'.length)) : path.join(RACINE(), c.article);
  return { ...c, fichier, dir, abs: path.join(dir, fichier) };
}

// L'article des retouches : créé au besoin (fiche + index), tenu par Perfect Motion.
function articleRetouches() {
  const dir = path.join(RACINE(), RETOUCHES);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'fiche.json'))) ecrireJson(path.join(dir, 'fiche.json'), { nom: 'Animations retouchées (Perfect Motion)', type: 'Animations',
    description: 'Animations modifiées dans Perfect Motion : un .glb par animation (squelette riggé du modèle + animation). index.json tenu par Perfect Motion.', origine: 'Perfect Motion (navigateur, sans Blender)', fait_pour: 'tous les jeux', versions: {}, jeux: {} });
  if (!fs.existsSync(path.join(dir, 'index.json'))) ecrireJson(path.join(dir, 'index.json'), { format: '1 GLB par animation (squelette riggé UE5 du modèle + animation)', outil: 'Perfect Motion', clips: [] });
  return dir;
}
function archiver(abs, copie) {
  const rel = copie || path.relative(RACINE(), abs), ext = path.extname(rel);
  const prefixe = path.join(ARCHIVES(), rel.slice(0, -ext.length) + '_' + Date.now() + '_remplace');
  let dest = prefixe + ext, i = 0;
  while (fs.existsSync(dest)) dest = prefixe + '_' + (++i) + ext;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (copie) fs.copyFileSync(abs, dest, fs.constants.COPYFILE_EXCL);
  else fs.renameSync(abs, dest);
  return relEngine(dest);
}

// Reject a renamed blob or an empty animation before archiving a working source.
function animatedGLB(buf) {
  try{
    if(buf.length<32||buf.toString('ascii',0,4)!=='glTF'||buf.readUInt32LE(4)!==2||
       buf.readUInt32LE(8)!==buf.length||buf.toString('ascii',16,20)!=='JSON')return false;
    const end=20+buf.readUInt32LE(12);
    if(end+8>=buf.length||buf.readUInt32LE(end)+end+8!==buf.length||buf.readUInt32LE(end+4)!==0x004e4942)return false;
    const doc=JSON.parse(buf.toString('utf8',20,end)),clip=doc.animations?.[0];
    if(doc.asset?.version!=='2.0'||!clip?.channels?.length||doc.buffers?.length!==1||doc.buffers[0].uri)return false;
    const valid=a=>{
      const v=doc.bufferViews[a.bufferView];
      const n={SCALAR:1,VEC3:3,VEC4:4}[a.type];
      return a.componentType===5126&&a.count>0&&n&&v.buffer===0&&
        (a.byteOffset||0)+4*n*a.count<=v.byteLength&&(v.byteOffset||0)+v.byteLength<=buf.length-end-8;
    };
    return clip.channels.every(c=>{
      const s=clip.samplers[c.sampler],input=doc.accessors[s.input],out=doc.accessors[s.output];
      return doc.nodes[c.target.node]&&input.type==='SCALAR'&&valid(input)&&valid(out)&&
        out.type===({translation:'VEC3',rotation:'VEC4',scale:'VEC3'})[c.target.path]&&
        out.count===input.count*(s.interpolation==='CUBICSPLINE'?3:1);
    });
  }catch{return false;}
}
function enregistrer(b) {
  const liste = clips().clips, src = trouver(liste, b.source), mode = b.mode === 'remplacer' ? 'remplacer' : 'sous';
  const base64 = String(b.base64 || ''); if (!base64) throw err('animation vide');
  const buf = Buffer.from(base64, 'base64');
  if (!animatedGLB(buf)) throw err(LT('pasGlb'));
  // Le modèle = le dossier de son article (Catalog/Characters/<groupe>/<Modèle>/…), jamais le nom du fichier riggé
  // Catalog/Characters/Crowd/<groupe>/<Modèle>, Catalog/Characters/Cast|BaseModels/<Modèle> ; ancien chemin Catalogue/Personnages/<groupe>/<Modèle>
  const segs = String(b.modele || '').split('/').filter(Boolean), iP = segs.indexOf('Personnages'), iC = segs.indexOf('Characters');
  const nomC = iC >= 0 ? segs[iC + (segs[iC + 1] === 'Body' && segs[iC + 2] === 'Base' ? 4 : segs[iC + 1] === 'Crowd' ? 3 : 2)] : null;
  const modele = slug(nomC || (iP >= 0 && segs[iP + 2] ? segs[iP + 2] : (segs.pop() || 'Modele').replace(/\.[^.]+$/, ''))) || 'Modele';
  const nomBrut = String(b.nom || '').trim() || CL.joli(path.basename(src.fichier));
  const nom = slug(nomBrut) || 'animation';
  const fichier = modele + '/' + nom + '.glb';
  const corpsBase = src.article.startsWith('Body/Base/');
  const cibleActuelle = src.article === RETOUCHES && src.fichier === fichier;
  if (mode === 'remplacer' && src.corps && (slug(src.corps) !== modele || nom !== src.nom)) throw err('Invalid replacement');
  const homonyme = liste.some(c => c.corps === modele && c.nom.toLowerCase() === nom.toLowerCase());
  if (mode === 'sous' && homonyme) throw err(LT('existeDeja', { x: nom, m: modele }), 409);
  const dir = articleRetouches(), ix = lireJson(path.join(dir, 'index.json')), abs = path.join(dir, fichier);
  const precedente = ix.clips.find(c => c.fichier === fichier);
  if (fs.existsSync(abs) && !cibleActuelle) throw err(LT('existeDeja', { x: nom, m: modele }), 409);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let archivee = null;
  const originale = mode === 'remplacer' && corpsBase ? archiver(src.abs, src.id) : null;
  if (fs.existsSync(abs)) archivee = archiver(abs); // remplacer une retouche déjà faite : l'ancienne aux Archives
  fs.writeFileSync(abs, buf);
  ix.clips = (ix.clips || []).filter(c => c.fichier !== fichier);
  ix.clips.push({ clip: nom, source: 'Retouches', fichier, modele: String(b.modele || ''),
    remplace: originale ? src.id : precedente?.remplace, depuis: precedente?.depuis || relEngine(src.abs), quand: new Date().toISOString(), images: Number(b.images) || null, duree_s: Number(b.duree) || null });
  ecrireJson(path.join(dir, 'index.json'), ix);
  if (CL.statutsClips(dir)[fichier]) CL.poserStatutClip(dir, fichier, FI.A_VALIDER, 'Perfect Motion');
  const res = { ok: true, mode, chemin: relEngine(abs), id: RETOUCHES + '/' + fichier, archivee };
  if (originale) res.originale = originale;
  else if (mode === 'remplacer' && src.article !== RETOUCHES) {
    res.originale = archiver(src.abs);
    try {
      CL.poserStatutClip(src.dir, src.fichier, FI.ELIMINE, 'steve');
      const ff = path.join(src.dir, 'fiche.json'), f = lireJson(ff); f.clips[src.fichier].remplace_par = res.chemin; f.clips[src.fichier].archive = res.originale; ecrireJson(ff, f);
    } catch (e) { /* le fichier est aux Archives : le Catalogue ne le liste plus de toute façon */ }
  }
  return res;
}

function corps(req, limite) { return new Promise((ok, ko) => { let t = ''; req.setEncoding('utf8'); req.on('data', x => { t += x; if (t.length > limite) req.destroy(); }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { ko(err('JSON invalide')); } }); req.on('error', ko); }); }
function envoyer(res, code, o) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); }

// Only a bounded selection of existing motions crosses the local model boundary.
// The model has no access to paths, tools, files, or the Workshop queue.
let generationActive = false;
async function composer(b) {
  if (generationActive) throw err('A motion is already being generated', 409);
  const intention = String(b.prompt || '').replace(/[\x00-\x1f<>]/g, ' ').trim();
  if (!intention || intention.length > 480) throw err('Use 1–480 characters');
  const noms = [...new Set(clips().clips.filter(c => c.corps === b.corps && c.statut !== FI.ELIMINE &&
    /^[\w-]{1,55}$/.test(c.nom)).map(c => c.nom))].slice(0,140);
  if (!noms.length) throw err('Unknown body');
  const dossier = process.env.PERFECTMOTION_MODELS || path.join(ENGINE, 'Productions/Games/Genesis/Saved/WakeModels');
  const cli = path.join(dossier, 'vulkan6800/llama-cli.exe');
  const modele = process.env.PERFECTMOTION_MODEL || 'Qwen3-4B-Q4_K_M.gguf';
  if (!fs.existsSync(cli) || !fs.existsSync(path.join(dossier, modele))) throw err('Local motion model unavailable', 503);
  const system = 'You direct one actor. Translate the request into a timeline of 1 to 5 physical actions in order. Select ONLY exact names from the list. Choose speed 0.65 to 1.5 and seconds 0.8 to 8 per action. Only output a JSON array of triples, for example [["idle",1,1.2],["clap",1.15,3]]. Never explain. Available: '+noms.join(', ');
  const args = ['-m',modele,'-ngl','99','-c','2048','-n','180','-cnv','--simple-io','--single-turn','--jinja','--chat-template-file','Direct.jinja','--no-warmup','--offline','--no-display-prompt','--temp','0.1','-sys',system];
  generationActive = true;
  try {
    const sortie = await new Promise((ok,ko) => {
      const enfant = require('node:child_process').execFile(cli,args,{cwd:dossier,windowsHide:true,timeout:90000,maxBuffer:2e6},(e,out)=>e?ko(err('Local generation failed',503)):ok(out));
      enfant.stdin.on('error',()=>{}); enfant.stdin.end(intention+'\n');
    });
    const texte = sortie.match(/\[\s*\[[^\[\]]*\](?:\s*,\s*\[[^\[\]]*\])*\s*\]/g)?.at(-1);
    let plan;
    try { plan = JSON.parse(texte); } catch { throw err('No usable motion. Try a shorter direction.',422); }
    if (plan.length > 5 || !plan.every(x=>x.length===3 && noms.includes(x[0]) && Number.isFinite(x[1]) && Number.isFinite(x[2]))) throw err('Model selected unavailable motions',422);
    return plan.map(([nom,v,d])=>({nom,vitesse:Math.min(1.5,Math.max(0.65,v)),duree:Math.min(8,Math.max(0.8,d))}));
  } finally { generationActive = false; }
}

// One replaceable, local preview. No arbitrary path or executable comes from a client.
function publierPrise(b) {
  const a = b.acteurs, f = b.images, buf = Buffer.from(String(b.donnees || ''),'base64');
  const v2=b.version===2;
  if (b.version!=null && b.version!==1 && !v2) throw err('Invalid take version');
  const stride=216*a+(v2?24:0);
  if (![1,2].includes(a) || !Number.isInteger(f) || f<2 || f>1801 || buf.length!==stride*f) throw err('Invalid take size');
  for (let i=0;i<buf.length;i+=4) if (!(Math.abs(buf.readFloatLE(i))<=5000)) throw err('Invalid joint');
  const entete = Buffer.alloc(16);
  if(v2) for(let j=0;j<f;j++){
    const offset=j*stride+216*a;
    const owner=buf.readFloatLE(offset+4), grip=buf.readFloatLE(offset);
    if(![0,1,2].includes(owner)|| Math.abs(grip)>1 || (a===1 && (grip||owner))) throw err('Invalid interaction');
    for(let i=2;i<6;i++) if(Math.abs(buf.readFloatLE(offset+i*4)-0.5)>0.5) throw err('Invalid facial cue');
  }
  entete.write(v2?'PMV2':'PMV1'); entete.writeUInt32LE(a,4); entete.writeUInt32LE(f,8); entete.writeUInt32LE(30,12);
  const dir=path.join(process.env.LOCALAPPDATA || require('node:os').homedir(),'GrokEngine','PerfectMotion');
  fs.mkdirSync(dir,{recursive:true});
  const cible=path.join(dir,'preview.pmv');
  fs.writeFileSync(cible+'.tmp',Buffer.concat([entete,buf]));
  fs.renameSync(cible+'.tmp',cible);
  return {ok:true, acteurs:a, images:f};
}

async function api(req, res, sous) {
  try {
    if(req.method==='POST' && ['body','takes','composer','prise'].includes(sous)){
      const {host,origin}=req.headers;
      if(origin && origin!=='http://'+host && origin!=='https://'+host) throw err('Invalid origin',403);
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '') || req.headers['sec-fetch-site'] === 'cross-site') throw err('Invalid origin',403);
      if(sous==='body'){
        const {nom,body}=await corps(req,2048);
        envoyer(res,200,{ok:true,personnage:WB.choisirCorps(nom,body,library.bodies())});
      }else if(sous==='takes') envoyer(res,200,{ok:true,take:library.save(await corps(req,30*1024*1024))});
      else if (sous === 'composer') envoyer(res,200,{ok:true,plan:await composer(await corps(req,4096))});
      else envoyer(res,200,publierPrise(await corps(req,1200*1024)));
      return true;
    }
    if(req.method==='GET' && sous==='takes')return envoyer(res,200,{ok:true,takes:library.list()}),true;
    if(req.method==='GET' && sous.startsWith('takes/'))return envoyer(res,200,{ok:true,take:library.read(sous.slice(6))}),true;
    if (req.method === 'GET' && sous === 'jeu') return envoyer(res, 200, { ok: true, base: relEngine(path.join(__dirname, 'jeu')) + '/' }), true; // le mini-jeu, où qu'il soit
    if (req.method === 'GET' && sous === 'clips') { const r = clips(); return envoyer(res, 200, Object.assign({ ok: !r.erreur, etats: FI.codes.map(c => ({ code: c, nom: FI.nomDe(c) })) }, r)), true; }
    if (req.method === 'GET' && sous === 'personnages') return envoyer(res, 200, Object.assign({ ok: true }, WB.listerWannabes())), true;
    if (req.method === 'POST' && sous === 'personnage') return envoyer(res, 200, WB.creerWannabe(await corps(req, 64 * 1024))), true;
    if (req.method === 'POST' && sous === 'etape') return envoyer(res, 200, WB.figerEtape(await corps(req, 64 * 1024))), true;
    if (req.method === 'POST' && sous === 'enregistrer') return envoyer(res, 200, enregistrer(await corps(req, 80 * 1024 * 1024))), true;
    return false;
  } catch (e) { envoyer(res, e.statut || 500, { ok: false, erreur: e.message }); return true; }
}

const library=require('./takes.js').library({root:RACINE,clips,WB,composer});
if (require.main===module) library.cli(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result,null,2)))
  .catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = { library,
  id: 'perfectmotion', nom: 'Perfect Motion', page: path.join(__dirname, 'page.html'), api,
  clips, enregistrer, RETOUCHES, listerWannabes: WB.listerWannabes, creerWannabe: WB.creerWannabe, figerEtape: WB.figerEtape, lireWannabe: WB.lireWannabe, ETAPES: WB.ETAPES,
};
