// t229e6e51d0 : Ajouter un souhait -> carte -> Genie (la base seule ; l'horloge envoie ensuite) ; base, registres et webhook TEMPORAIRES, aucun vrai envoi.
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const { spawn } = require('child_process');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-souhait-'));
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR,'taches.db'), GROK_TACHES_EXPORT: path.join(DIR,'taches-export.json'), GROK_TACHES_SANS_MD:'1' });
const T = require('../Core/taches.js'), RV = require('../Core/genie.js');
const dodo = ms => new Promise(r=>setTimeout(r,ms));
const libre = () => new Promise(ok=>{ const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));}); });
let port, hook, srv, sortie='', ok=0;
function req(method,p,b,headers) { return new Promise((ok,ko)=>{ const d=b===undefined?null:Buffer.from(JSON.stringify(b)); const r=http.request({host:'127.0.0.1',port,path:p,method,headers:Object.assign({Host:'127.0.0.1:'+port},d?{'Content-Type':'application/json','Content-Length':d.length}:{},headers||{})},res=>{let t='';res.setEncoding('utf8');res.on('data',x=>t+=x);res.on('end',()=>{let j;try{j=JSON.parse(t)}catch(e){j=t}ok({code:res.statusCode,j})});});r.on('error',ko);r.end(d||undefined); }); }
const post = b => req('POST','/api/souhait',b);
const cas = s => { ok++;console.log('ok   '+s); };
const voir = id => { const r=T.voir(id).tache;T.fermer();return r; };
(async()=>{try{
  port=await libre(); const hp=await libre(), rec=[];
  hook=http.createServer((q,s)=>{let b='';q.on('data',x=>b+=x);q.on('end',()=>{rec.push(JSON.parse(b));s.writeHead(200);s.end('{}');});});await new Promise(r=>hook.listen(hp,'127.0.0.1',r));
  fs.mkdirSync(path.join(DIR,'webhooks'));fs.writeFileSync(path.join(DIR,'webhooks','alpha.json'), JSON.stringify({url:'http://127.0.0.1:'+hp,cle:'essai'}));fs.writeFileSync(path.join(DIR,'webhooks','mark.json'), JSON.stringify({url:'http://127.0.0.1:'+hp,cle:'essai'})); // un fichier par bot (T-000616) ; India n'en a pas
  const env={...process.env,WORKSHOP_PORT:String(port),ACCUEIL_ESSAI:'1',ACCUEIL_WEBHOOK:path.join(DIR,'absent.json'),
    ACCUEIL_PUBLIES:path.join(DIR,'publies.json'),ACCUEIL_CONFLITS:path.join(DIR,'conflits.json'),
    ACCUEIL_WEBHOOKS:path.join(DIR,'webhooks'),ACCUEIL_PASSES:'',ACCUEIL_FENETRE_MS:'600000',GROK_DONNEES:path.join(DIR,'donnees'),GROK_PALIERS:path.join(DIR,'prophetie')};
  fs.mkdirSync(env.GROK_DONNEES);fs.mkdirSync(env.GROK_PALIERS);
  srv=spawn(process.execPath,['serveur.js'],{cwd:__dirname,env,windowsHide:true,stdio:['ignore','pipe','pipe']});srv.stdout.on('data',x=>sortie+=x);srv.stderr.on('data',x=>sortie+=x);
  let pret=false;for(let i=0;i<60&&!pret;i++){await dodo(200);pret=await req('GET','/api/ping').then(x=>x.code===200,()=>false);}assert.ok(pret,sortie);
  assert.strictEqual((await req('GET','/api/wishlist')).j.ecriture,true);
  for(const geste of [undefined,'corriger','pas']) { const r=await post({idee:'Erreur',geste});assert.strictEqual(r.code,400); }
  assert.strictEqual(T.tableau().length,0);T.fermer();assert.strictEqual(rec.length,0);
  cas('sans confirmation, Corriger, Pas une tâche : rien en base, aucun réveil');
  assert.strictEqual((await req('POST','/api/souhait',{geste:'wish',idee:'Erreur'},{Origin:'https://ailleurs.example'})).code,403);
  let r=await post({geste:'urgent',idee:'Construire une montgolfière violette',projet:'grok-engine',pour:'alpha',details:'Toute la nacelle en osier'});
  assert.strictEqual(r.code,200,JSON.stringify(r.j));const a=r.j.resultat;assert.strictEqual(a.resultat,'nouvelle');const t=voir(a.id);
  assert.strictEqual(t.priorite,1);assert.strictEqual(t.demandeur,'steve');assert.deepStrictEqual([t.palier,t.role],['ouvrier',null],'pour:alpha traduit (T-000760) : aucun nom stocké');assert.ok(t.details.includes('nacelle'));
  assert.strictEqual(r.j.reveil,undefined);assert.strictEqual(r.j.phraseReveil,undefined);assert.strictEqual(rec.length,0,'le souhait n\'envoie rien : l\'horloge décide');
  assert.ok(T.voir(a.id).historique.some(h=>h.qui==='genie'));T.fermer();
  cas('Wish urgent : nouvelle tâche par Genie (pas ajouter), détails gardés, urgence ; aucun envoi à côté de l\'horloge');
  r=await post({geste:'wish',idee:'Construire une montgolfière violette',projet:'grok-engine',pour:'bravo'});
  assert.ok(['fusionnee','question'].includes(r.j.resultat.resultat),JSON.stringify(r.j));
  if(r.j.resultat.resultat==='fusionnee') assert.strictEqual(r.j.resultat.cible,a.id);
  assert.strictEqual(rec.length,0);
  cas('doublon : Genie fusionne ou questionne ; jamais une tâche directe ni un envoi');
  r=await post({geste:'wish',idee:'Installer une fontaine de chocolat'});
  assert.strictEqual(r.j.resultat.resultat,'question');assert.strictEqual(rec.length,0);
  cas('sans bot/projet : question de Genie, Steve doit répondre, aucun envoi');
  assert.deepStrictEqual(RV.lireWebhook('india'),{absent:true,essai:true});assert.strictEqual(RV.dossierWebhooks(),null);assert.strictEqual(rec.length,0);
  cas('base d’essai : Genie ne voit aucun vrai webhook, aucun vrai bot ne reçoit rien');
  if(process.argv.includes('--navigateur')){fs.writeFileSync(path.join(os.tmpdir(),'souhait-port.json'),JSON.stringify({port,dir:DIR}));console.log('NAVIGATEUR port '+port);await new Promise(r=>{process.on('SIGTERM',r);setTimeout(r,240000)});}
  console.log(ok+' cas ok');
}catch(e){console.error(e.stack+'\n'+sortie.slice(-1800));process.exitCode=1;}finally{if(srv)srv.kill();if(hook)hook.close();T.fermer();await dodo(300);try{fs.rmSync(DIR,{recursive:true,force:true})}catch(e){}}})();