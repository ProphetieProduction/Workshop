'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'workshop-delivery-'));
Object.assign(process.env,{
  GROK_TACHES_DB:path.join(dir,'test.db'), GROK_DONNEES:dir, GROK_TACHES_SANS_MD:'1',
  GROK_TACHES_SANS_EXPORT:'1', GROK_PROJETS:path.join(__dirname,'projets-essai.json'),
  GROK_TACHES_GIT:'1', GROK_DEPOTS:JSON.stringify({'grok-engine':dir,utl:dir})
});
const T = require('./taches'), props = require('../../Tools/Props');
const git = (...args)=>execFileSync('git',['-C',dir,'-c','user.name=Test','-c','user.email=test@example.org',...args]);
const add = (titre,options={})=>T.ajouter({projet:'grok-engine',source:'chat',demandeur:'steve',titre,...options});
try {
  assert.equal(path.resolve(T.fichierBase()),path.join(dir,'test.db'));
  git('init','-q');
  for(const titre of ['Créer un modèle 3D de grille-pain','Modéliser un grille-pain en GLB','Fabriquer un grille-pain']) {
    assert.equal(add(titre).livrable,'fabrication');
    assert.equal(props.requiresDelivery({titre}),true);
  }
  const normal=add('Un bac',{unique:true});
  assert.equal(normal.livrable,'standard');
  const task=add('Un bac',{unique:true,livrable:'fabrication'});
  assert.notEqual(task.id,normal.id);
  assert.equal(add('Un bac',{unique:true,livrable:'fabrication'}).id,task.id);
  assert.throws(()=>add('Boîte',{livrable:'inconnu'}),/livrable/);
  assert.throws(()=>T.fusionner(task.id,normal.id,'steve'),/livrable/);
  T.corriger(task.id,'steve','Autre titre','test');
  assert.equal(T.voir(task.id).tache.livrable,'fabrication');
  const wish=T.souhait({idee:'Objet rouge',livrable:'fabrication',projet:'utl',de:'steve',par:'atelier',separe:true});
  assert.equal(T.voir(wish.id).tache.livrable,'fabrication');
  const cli=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'taches.js'),'ajouter','Vert','--projet','utl','--livrable','fabrication','--de','steve','--json'],{encoding:'utf8'}));
  assert.equal(cli.livrable,'fabrication');
  const motion=add('Au revoir',{livrable:'motion'});
  assert.equal(add('Essai',{details:'Crée une animation de Nelly qui salue.'}).livrable,'motion');
  assert.equal(add('Perfect Motion · Take · Wave').livrable,'motion');
  assert.equal(add('Corriger le lecteur d’animation').livrable,'standard');
  T.corriger(motion.id,'steve','Départ','test');
  assert.equal(T.voir(motion.id).tache.livrable,'motion');
  assert.throws(()=>T.fusionner(motion.id,normal.id,'steve'),/livrable/);
  const mw=T.souhait({idee:'Salut',livrable:'motion',projet:'grok-engine',de:'steve',par:'atelier',separe:true});
  assert.equal(T.voir(mw.id).tache.livrable,'motion');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1100);
  fs.writeFileSync(path.join(dir,'dummy'),'not a recipe');
  git('add','dummy');git('commit','-qm',task.id+' '+cli.id+' '+motion.id);
  assert.throws(()=>T.changer(motion.id,'finir','steve','ok'),/motion\.json/);
  // Catalogue (grok-engine) : Tools/Props et Catalog/Props restent exigés.
  assert.throws(()=>T.changer(task.id,'finir','steve','ok'),/parts\.json/);
  assert.notEqual(T.voir(task.id).tache.etat,'finie');
  // Modèle propre à un jeu (utl) : le commit qui cite la tâche suffit, sans Tools/Props.
  assert.equal(T.changer(cli.id,'finir','steve','ok').etat,'finie');
  console.log('OK — Fabrication intake, edits, merge, retry, CLI, Catalog proof vs game asset');
} finally {
  T.fermer();
  fs.rmSync(dir,{recursive:true,force:true});
}
