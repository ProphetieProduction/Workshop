'use strict';

// One local execution slot, not a bot record. No role, prompt or task title
// alone can request an operation. Only a structured order creates the binding.
const {randomUUID} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const path = require('node:path');
const {Worker} = require('node:worker_threads');
const {draftFor} = require(require('./installation').resolve('Launcher/Tools'));
const T = () => require('./taches');
const slot = 'genie-fonction';
const role = 'developpeur:genie-fonction';
const token = Symbol('local function pass');
const jobs = new Set();
const installed = db => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='commandes_fonctions'").get();
const order = (db, id) => installed(db) && db.prepare('SELECT * FROM commandes_fonctions WHERE tache=?').get(id);
const read = id => JSON.parse(order(T().ouvrir(), id)?.resultat || 'null');
const history = row => JSON.parse(row.historique || '[]');
const conflict = message => Object.assign(Error(message),{statut:409});

function command(request) {
  const fields = ['projet','demandeur','operation','input','cle','deps'];
  const draft = draftFor(request?.operation);
  if (!request || Object.getPrototypeOf(request) !== Object.prototype ||
      Object.keys(request).some(k => !fields.includes(k)) || !draft ||
      ![request.projet, request.demandeur].every(x => typeof x === 'string' && x.trim()) ||
      (request.cle !== undefined && !(typeof request.cle === 'string' && /^[a-zA-Z0-9_.-]{1,96}$/.test(request.cle))) ||
      (request.deps !== undefined && (!Array.isArray(request.deps) || request.deps.some(x => typeof x !== 'string' || !/^T-[0-9]+$/.test(x)))))
    throw Error('Invalid local operation or order.');
  const input = JSON.stringify(draft.normalize(request.input));
  const {projet, demandeur, operation, cle = randomUUID(), deps = []} = request;
  const tasks = T(), db = tasks.ouvrir();
  return tasks.enLot(() => {
    // Created only by an explicit order. A normal clock tick needs no migration.
    db.exec('CREATE TABLE IF NOT EXISTS commandes_fonctions (' +
      'tache TEXT PRIMARY KEY REFERENCES taches(id), projet TEXT NOT NULL, demandeur TEXT NOT NULL,' +
      'cle TEXT NOT NULL, operation TEXT NOT NULL, entree TEXT NOT NULL, deps TEXT NOT NULL,' +
      'ticket TEXT UNIQUE NOT NULL, resultat TEXT, UNIQUE(projet,cle))');
    const prior = db.prepare('SELECT * FROM commandes_fonctions WHERE projet=? AND cle=?').get(projet, cle);
    if (prior) {
      const original=history(prior)[0] || prior;
      if (prior.demandeur !== demandeur || prior.operation !== operation || !isDeepStrictEqual(JSON.parse(original.entree),JSON.parse(input)) || prior.deps !== JSON.stringify(deps))
        throw Error('Order key already used with different parameters.');
      return tasks.voir(prior.tache).tache;
    }
    if (db.prepare('SELECT 1 FROM bots WHERE nom=? OR role=?').get(slot,role))
      throw Error('Local executor conflicts with a registered bot.');
    // ajouter enforces the existing lead/owner guard on sans_code and dependencies.
    const task = tasks.ajouter({projet, demandeur, role, source:'atelier', titre:draft.title+(request.input.settings.name?' · '+request.input.settings.name:''),
      details:operation + ' ' + input, preuve:{sans_code:true}, deps});
    if (task.projet !== projet) throw Error('Use the canonical project key.');
    db.prepare('INSERT INTO commandes_fonctions(tache,projet,demandeur,cle,operation,entree,deps,ticket) VALUES(?,?,?,?,?,?,?,?)')
      .run(task.id, projet, demandeur, cle, operation, input, JSON.stringify(deps), randomUUID());
    return task;
  });
}

function reviewable(db){
  if(!installed(db))return new Set();
  return new Set(db.prepare("SELECT c.tache FROM commandes_fonctions c JOIN taches t ON t.id=c.tache WHERE c.resultat IS NOT NULL AND t.etat IN ('envoyee','finie')")
    .all().map(x=>x.tache));
}
function pending(db) {
  if (!installed(db)) return new Set();
  // A plain refusal carries feedback only. It cannot replay an unchanged result.
  return new Set(db.prepare("SELECT c.tache FROM commandes_fonctions c JOIN taches t ON t.id=c.tache WHERE c.resultat IS NULL AND t.etat IN ('envoyee','en-cours')")
    .all().map(x => x.tache));
}

function validate(db, id, delivered=false) {
  const row = order(db, id);
  const task = db.prepare('SELECT * FROM taches WHERE id=?').get(id);
  const draft=draftFor(row?.operation);
  if (!draft || row.projet !== task.projet || task.role !== role ||
      !task.sans_code || task.verification || task.experience || task.livrable !== 'standard' ||
      task.details !== row.operation + ' ' + row.entree || !/^[a-f0-9-]{36}$/.test(row.ticket))
    throw Error('Invalid draft order or changed task. Review required.');
  if (!!row.resultat!==delivered) throw conflict('Reopen the current draft before reviewing.');
  const past=history(row), identity=past[0]?.ticket||row.ticket;
  if(!/^[a-f0-9-]{36}$/.test(identity))throw Error('Invalid draft identity.');
  return {ticket:row.ticket,identity,revision:past.length+1,previous:past.at(-1)?.proof,
    operation:row.operation,input:draft.normalize(JSON.parse(row.entree))};
}

// Compare-and-swap against the exact delivery viewed by the lead. Historical
// receipts stay attached to the order and its original idempotency key.
function review(id,sha256){
  const db=T().ouvrir(), job=validate(db,id,true),proof=read(id);
  if(sha256!==undefined&&sha256!==proof.sha256)throw conflict('This delivery has changed. Reopen it.');
  return {job,proof};
}
function pair(id,sha256){
  const {job,proof}=review(id,sha256);
  return draftFor(job.operation).pair(job,proof);
}
// Handoff for a tool's explicit Keep or casting workflow. Reading the review
// preview alone never authorizes this handoff or writes to the Catalogue.
function approvedPair(id,sha256){
  if(!sha256||T().voir(id).tache.etat!=='validee')throw conflict('An approved revision is required.');
  return pair(id,sha256);
}
function approvals(db,task,sha256){
  if(!order(db,task.id))return;
  if(sha256===null)throw conflict('Open this draft in the Wishlist before approving it.');
  pair(task.id,sha256);
}
function inspection(id){
  const {job,proof}=review(id);
  const task=T().voir(id).tache;
  return {id,etat:task.etat,projet:task.projet,titre:task.titre,operation:job.operation,revision:job.revision,
    settings:{...job.input.settings,...proof.view},controls:draftFor(job.operation).controls(),proof};
}
function correct(id,who,{sha256,settings,reason}={}){
  const tasks=T(),db=tasks.ouvrir(),I=tasks._interne;
  if(!sha256||typeof reason!=='string'||!reason.trim()||reason.length>1200)throw Error('Expected a review and a reason.');
  return tasks.enLot(()=>{
    const {job,proof}=review(id,sha256);
    const task=I.trouver(db,id),row=order(db,id);
    if(!I.PROPRIETAIRE.includes(I.nom(who))&&(!I.botCle(who)||I.botCle(who)!==I.chargeDe(db,row.projet)))
      throw I.refus('Only the owner or project lead can revise this order.');
    const draft=draftFor(row.operation);
    const next=draft.normalize({settings});
    if(isDeepStrictEqual(next,job.input))throw conflict('Change at least one setting.');
    if(draft.checkRevision)draft.checkRevision(job.input,next,proof);
    if(task.etat==='finie'){
      const refused=tasks.changer(id,'refuser',who,reason);
      if(refused.etat==='bloquee')return refused;
    }else if(task.etat!=='envoyee')throw conflict('This task is not awaiting corrections.');
    const past=history(row);
    past.push({ticket:row.ticket,entree:row.entree,proof,reason,who});
    if(!Object.hasOwn(row,'historique'))db.exec('ALTER TABLE commandes_fonctions ADD COLUMN historique TEXT');
    const input=JSON.stringify(next);
    db.prepare('UPDATE commandes_fonctions SET historique=?, ticket=?, entree=?, resultat=NULL WHERE tache=?')
      .run(JSON.stringify(past),randomUUID(),input,id);
    db.prepare('UPDATE taches SET details=?,maj=?,note=? WHERE id=?').run(row.operation+' '+input,I.maintenant(),reason,id);
    return I.trouver(db,id);
  });
}

function produce(job) {
  return new Promise((resolve,reject) => {
    // Worker-local environment. Other tools never see this job's private path.
    const worker = new Worker(path.join(__dirname, 'fonction-brouillon.js'), {
      workerData:job, env:draftFor(job.operation).env(job), execArgv:[]
    });
    const timer = setTimeout(() => { reject(Error('Local operation timed out.')); worker.terminate(); }, 120000);
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => { clearTimeout(timer); reject(Error('Local operation stopped before delivery.')); });
  });
}

function dispatch(task, pass) {
  const tasks = T(), db = tasks.ouvrir();
  const active = () => db.isOpen !== false && tasks.ouvrir() === db && db.prepare(
    "SELECT 1 FROM passes WHERE id=? AND tache=? AND bot=? AND outil='fonction' AND fin IS NULL AND bail>?")
    .get(pass.id, task.id, slot, tasks._interne.maintenant());
  async function run() {
    try {
      const job = validate(db, task.id);
      const result = await produce(job);
      if (!active()) return;
      tasks.enLot(() => {
        // Keep the result and the existing 'finir' transition atomic. A stale
        // reservation can neither close a replacement pass nor write its receipt.
        const latest = validate(db, task.id);
        if (JSON.stringify(job) !== JSON.stringify(latest)) throw Error('Order changed during execution.');
        const note = draftFor(job.operation).title + ' · R'+job.revision+' · '+(result.archive||result.directory)+' · GLB SHA256 '+result.glbSha256;
        tasks.changer(task.id, 'finir', slot, note, {passe:pass.id, fonction:token});
        db.prepare('UPDATE commandes_fonctions SET resultat=? WHERE tache=?').run(JSON.stringify(result), task.id);
      });
    } catch (e) {
      if (active()) tasks.changer(task.id, 'bloquer', slot, String(e.message).split('\n')[0].slice(0,300), {passe:pass.id});
    }
  }
  const job = run().catch(e => console.error('Local function pass ' + pass.id + ': ' + e.message));
  jobs.add(job);
  job.finally(() => jobs.delete(job));
  return {etat:'envoye', execution:'fonction', bot:slot, tache:task.id, passe:pass.id};
}

module.exports = {slot, role, token, command, pending, order, read, dispatch, inspection, pair, approvedPair, correct, approvals, reviewable,
  busy:()=>jobs.size > 0, wait:()=>Promise.all([...jobs])};
