#!/usr/bin/env node
// Le registre vit dans taches.db. Une ligne par décision approuvée, un seul défi par cycle.
// Pas de file, de minuteur ni de modèle en plus. Les anciennes éditions restent consultables.
'use strict';
const T = () => require('./taches');
const I = () => T()._interne;
const fail = msg => { throw I().refus(msg); };
const apres30 = date => new Date(Date.parse(date) + 30 * 86400000).toISOString();

function assurer(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS cycles_recettes (
    id TEXT NOT NULL, cycle INTEGER NOT NULL, projet TEXT NOT NULL,
    version TEXT NOT NULL, auteur TEXT NOT NULL, decouverte TEXT NOT NULL, source TEXT NOT NULL,
    reference TEXT NOT NULL, preuve TEXT NOT NULL, livrable TEXT,
    approuvee TEXT NOT NULL, par TEXT NOT NULL, prochaine TEXT NOT NULL,
    tache TEXT UNIQUE REFERENCES taches(id), rapport TEXT, testeur TEXT, essai TEXT,
    PRIMARY KEY (id, cycle)
  );
  CREATE INDEX IF NOT EXISTS recettes_dues ON cycles_recettes(prochaine) WHERE tache IS NULL;
  CREATE TRIGGER IF NOT EXISTS recette_garde BEFORE UPDATE OF etat ON taches
  WHEN OLD.etat <> NEW.etat AND EXISTS(SELECT 1 FROM cycles_recettes WHERE tache=OLD.id)
  BEGIN
    SELECT CASE
      WHEN OLD.etat='validee' THEN RAISE(ABORT,'Recipe already reviewed. Challenge its current revision.')
      WHEN NEW.etat='fusionnee' THEN RAISE(ABORT,'A recipe challenge needs its own verdict.')
      WHEN NEW.etat='validee' AND NOT EXISTS (
        SELECT 1 FROM cycles_recettes c JOIN cycles_recettes n ON n.id=c.id AND n.cycle=c.cycle+1
        WHERE c.tache=OLD.id
      ) THEN RAISE(ABORT,'Review the recipe evidence before approval.')
    END;
  END;`);
}

const courant = (db,id) => db.prepare('SELECT * FROM cycles_recettes WHERE id=? ORDER BY cycle DESC LIMIT 1').get(id) || fail('Unknown recipe: '+id);
const texte = (r,k) => (typeof r?.[k]==='string' && r[k].trim()) || fail('Expected '+k);
function ajouterCycle(db, r, qui, quand) {
  db.prepare(`INSERT INTO cycles_recettes(id,cycle,projet,version,auteur,decouverte,source,reference,preuve,livrable,approuvee,par,prochaine)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(r.id,r.cycle,r.projet,r.version,r.auteur,r.decouverte,r.source,r.reference,r.preuve,r.livrable,quand,qui,apres30(quand));
  return courant(db,r.id);
}

function inscrire(r,qui) {
  const db=T().ouvrir();
  return I().enTransaction(db,()=>{
    const id=texte(r,'id'), projet=require('./projets').resoudre(db,texte(r,'projet'));
    if (!projet || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) fail('Expected known project and lowercase recipe id');
    qui=I().botCle(qui);
    if (!T().PROPRIETAIRE.includes(qui) && qui!==I().chargeDe(db,projet)) fail('Owner or project lead required');
    const version=texte(r,'version'), auteur=texte(r,'auteur'), decouverte=texte(r,'decouverte');
    const source=texte(r,'source'), reference=texte(r,'reference'), preuve=texte(r,'preuve');
    const livrable=r.livrable || null;
    if (livrable && !['motion','fabrication'].includes(livrable)) fail('Unknown delivery type');
    const maintenant=I().maintenant();
    if (!/^\d{4}-\d\d-\d\d(?:T.*)?$/.test(decouverte) || !Number.isFinite(Date.parse(decouverte)) || Date.parse(decouverte)>Date.parse(maintenant))
      fail('Invalid discovery date');
    const avant=db.prepare('SELECT * FROM cycles_recettes WHERE id=? ORDER BY cycle DESC LIMIT 1').get(id);
    const valeurs={id,projet,version,auteur,decouverte,source,reference,preuve,livrable};
    if (avant?.cycle===0 && !avant.tache)
      return ajouterCycle(db,{...valeurs,cycle:1},qui,maintenant);
    if (avant) {
      if (Object.keys(valeurs).every(k=>avant[k]===valeurs[k])) return avant;
      fail('Recipe already registered. Review it instead of overwriting its history.');
    }
    return ajouterCycle(db,{...valeurs,cycle:1},qui,maintenant);
  });
}
const reprise=(id,etat)=>etat==='jetee' ? 'Review suspended. To resume, run node Tools/Workshop/Core/taches.js rouvrir '+id+' --qui proprietaire "resume review"' : null;
function liste() {
  return T().ouvrir().prepare(`SELECT c.id,version,auteur,decouverte,source,reference,preuve,livrable,approuvee,par,prochaine,c.cycle,tache,projet,
    (SELECT etat FROM taches WHERE id=c.tache) AS etat
    FROM cycles_recettes c JOIN (SELECT id,max(cycle) cycle FROM cycles_recettes GROUP BY id) a USING(id,cycle)
    ORDER BY prochaine,id`).all().map(r=>({...r,warning:reprise(r.tache,r.etat)}));
}
// Only unambiguous delivery types can supply workshop history. Pass time includes retries.
// No token attribution from dispatch settings, no substitution of wall time for paid usage.
function usage(db,r) {
  if (!r.livrable) return null;
  const since=r.approuvee || new Date(Date.parse(r.prochaine)-30*86400000).toISOString();
  const tasks=db.prepare(`SELECT t.id,t.etat,t.maj,t.note,
    (SELECT count(*) FROM historique WHERE tache=t.id AND action='refuser') refusals,
    count(p.id) attempts, count(u.passe) metered, sum(u.input_tokens) inputs, sum(u.output_tokens) outputs,
    sum(unixepoch(p.fin,'subsec')-unixepoch(p.debut,'subsec')) seconds
    FROM taches t LEFT JOIN passes p ON p.tache=t.id AND p.fin IS NOT NULL
    LEFT JOIN usage_passes u ON u.passe=p.id
    WHERE t.livrable=? AND t.cree>=? GROUP BY t.id ORDER BY t.maj DESC`).all(r.livrable,since);
  const accepted=tasks.filter(t=>t.etat==='validee').length;
  const sum=k=>tasks.reduce((n,t)=>n+(t[k]||0),0);
  const measured=tasks.filter(t=>t.seconds!=null).length;
  const attempts=sum('attempts'), metered=sum('metered');
  const complete=accepted && measured===tasks.length;
  return {scope:r.livrable, since, tasks:tasks.length, accepted, measured, attempts,
    refusals:sum('refusals'), passSecondsPerAccepted:complete ? sum('seconds')/accepted : null,
    metered, tokens:metered ? {inputs:sum('inputs'),outputs:sum('outputs')} : null,
    tokensPerAccepted:complete && metered===attempts ? {inputs:sum('inputs')/accepted,outputs:sum('outputs')/accepted} : null,
    recent:tasks.slice(0,10)};
}
// Opt-in studies use the ordinary assignment, finish note and lead review.
function conclusion(note) {
  const parts=String(note || '').split('|').map(s=>s.trim());
  const [decision,result,target]=parts;
  if (parts.length!==3 || !['keep','revisit','retire'].includes(decision) || !result || !target)
    fail('Trial finish: keep | observation | committed source path, revisit | observation | next check, or retire | observation | reason');
  if (decision!=='keep') return null;
  if (/(?:^|\/)workspace\/|^(?:databases|\.git)\/|[:\\\x00-\x1f]/i.test(target) || target.split('/').some(s=>!s || s==='.' || s==='..'))
    fail('Keep a permanent source path relative to the project repository, outside scratch storage');
  return target;
}
function preuveConservee(target,v,cites) {
  if (!v.verifie || !cites?.length) fail('Keeping a result requires a source commit citing the task');
  const cp=require('node:child_process');
  const args=['-C',v.depot,'--literal-pathspecs','ls-tree','-z',cites[0].sha,'--',target];
  const item=cp.execFileSync('git',args,{encoding:'utf8',windowsHide:true,timeout:20000});
  if (!/^100(?:644|755) blob /.test(item) || item.split('\t').slice(1).join('\t')!==target+'\0')
    fail('No permanent source file at '+target+' in the delivery commit');
  const touched=cp.execFileSync('git',['-C',v.depot,'--literal-pathspecs','diff-tree','--stdin','--root','-r','--name-only','--no-commit-id','-z','--',target],
    {input:cites.map(c=>c.sha+'\n').join(''),encoding:'utf8',windowsHide:true,timeout:20000});
  if (!touched.split('\0').includes(target)) fail('Source unchanged by this trial: '+target);
}
function experiences(recipe,inventory=inventaire()) {
  const retained=inventory.filter(r=>!recipe||r.id===recipe).flatMap(r=>(r.studies||[]).map(conclusion=>
    ({experience:r.id,source:r.source,conclusion})));
  const tasks=T().ouvrir().prepare(`SELECT t.id,t.experience,t.projet,t.titre,t.etat,h.qui,h.note AS conclusion
    FROM taches t LEFT JOIN historique h ON h.id=(SELECT max(i.id) FROM historique i WHERE i.tache=t.id AND i.action='finir')
    WHERE t.experience IS NOT NULL AND (? IS NULL OR t.experience=?) ORDER BY t.n DESC`).all(recipe??null,recipe??null);
  return tasks.concat(retained);
}
function voir(id) {
  const db=T().ouvrir(), inventory=inventaire();
  if(!db.prepare('SELECT 1 FROM cycles_recettes WHERE id=?').get(id)){
    const draft=inventory.find(item=>item.id && item.id===id);
    if(!draft) fail('Unknown recipe: '+id);
    return {...draft,experiences:experiences(id,inventory),cycle:null,prochaine:null,tache:null,historique:[],warning:'No review scheduled.'};
  }
  const r=courant(db,id);
  const historique=db.prepare('SELECT * FROM cycles_recettes WHERE id=? ORDER BY cycle DESC').all(id)
    .map(row=>({...row,rapport:row.rapport && JSON.parse(row.rapport)}));
  const etat=r.tache && I().trouver(db,r.tache).etat;
  const review=r.tache && db.prepare(`SELECT p.id,p.fin,p.motif,
    unixepoch(p.fin,'subsec')-unixepoch(p.debut,'subsec') AS seconds,u.input_tokens,u.output_tokens
    FROM passes p LEFT JOIN usage_passes u ON u.passe=p.id WHERE p.tache=? ORDER BY p.n`).all(r.tache);
  let warning=reprise(r.tache,etat);
  if(r.source.endsWith('/RECIPE.md')){
    const local=inventory.find(item=>item.id===id);
    if(local) Object.assign(historique[0],{bot:local.bot,revision:local.revision,state:local.state});
    if(!local||local.version!==r.version||local.source!==r.source)
      warning=[warning,'Local method differs from the registered reference. Recover the registered control before comparing.'].filter(Boolean).join(' ');
  }
  return { ...historique[0], etat, warning, experiences:experiences(id,inventory), usage:usage(db,r), review, historique };
}

function ouvrirDefi(db,r,motif) {
  if (r.tache) {
    const t=I().trouver(db,r.tache);
    if (reprise(t.id,t.etat)) fail(reprise(t.id,t.etat));
    return t;
  }
  const cli='node Tools/Workshop/Core/recettes.js';
  const t=T().ajouter({projet:r.projet,demandeur:'atelier',source:'atelier',priorite:'normale',
    titre:'Recipe challenge · '+r.id+' · '+r.version,
    details:[
      'Review '+r.id+' cycle '+r.cycle+' ('+motif+'). Read '+cli+' voir '+r.id+' for the source, reference case, previous results and available measurements.',
      'Follow Sources/Master_Templates/Tool/Template Tool.md (30-day challenge). Check recent changes, actual friction, attempts, time and measured tokens. Unknown is not zero.',
      'Compare current and challenger in isolation. Put disposable files in Tools/Workshop/Workspace/Temp/<task-id>/. Keep observations in the comparison report. Do not change production. If inconclusive, block with the missing check.',
      'Run '+cli+' exemple for the report format. Before finishing submit '+cli+' proposer <task-id> <report.json> --qui <your-name>. This comparison is a no-code task.'
    ].join('\n'),preuve:{sans_code:true}});
  if (t.livrable!=='standard') fail('Unexpected asset delivery for recipe review');
  db.prepare('UPDATE cycles_recettes SET tache=? WHERE id=? AND cycle=?').run(t.id,r.id,r.cycle);
  return t;
}
function defier(id,motif) {
  return T().enLot(()=>{ const db=T().ouvrir(); return ouvrirDefi(db,courant(db,id),texte({motif},'motif')); });
}
function echeances() {
  const db=T().ouvrir(), maintenant=I().maintenant();
  const dues=db.prepare('SELECT id,cycle FROM cycles_recettes c WHERE tache IS NULL AND prochaine<=? AND NOT EXISTS(SELECT 1 FROM cycles_recettes n WHERE n.id=c.id AND n.cycle>c.cycle) ORDER BY prochaine,id').all(maintenant);
  if (!dues.length) return [];
  return T().enLot(()=>dues.flatMap(d=>{
    const r=courant(db,d.id);
    return r.cycle!==d.cycle || r.tache ? [] : [ouvrirDefi(db,r,'30 days')];
  }));
}

// Evidence is attached to a live pass, then frozen until the lead accepts or refuses.
const exemple={
  version:'current version', verdict:'renew or adopt', research:'dated findings and sources',
  friction:'observations and limits of available data', criterion:'quality floor and deciding measure',
  subject:'same reference case', challenger:'alternative tested',
  current:{attempts:1,accepted:1,seconds:12,inputTokens:null,outputTokens:null,output:'reference to observed output'},
  candidate:{attempts:1,accepted:1,seconds:11,inputTokens:null,outputTokens:null,output:'reference to alternative output'},
  reason:'observed differences, costs, limitations and reason to revisit',
  adoption:{version:'new version',credit:'contributor',source:'reusable revision',reference:'retained result',contrast:'second comparison',handoff:'independent correction',approval:'creative clearance or scope without creative change'}
};
function verifier(r,p) {
  if (r.version!==p?.version || !['renew','adopt'].includes(p.verdict)) fail('Expected current version and renew or adopt');
  for (const k of ['research','friction','criterion','subject','challenger','reason']) texte(p,k);
  for (const side of ['current','candidate']) {
    const s=p[side];
    texte(s,'output');
    if (!Number.isSafeInteger(s.attempts) || s.attempts<1 || !Number.isSafeInteger(s.accepted) || s.accepted<0 || s.accepted>s.attempts ||
        !Number.isFinite(s.seconds) || s.seconds<=0) fail('Expected measured attempts, accepted count and total seconds');
    for (const k of ['inputTokens','outputTokens']) if (s[k]!==null && (!Number.isSafeInteger(s[k]) || s[k]<0)) fail('Use measured '+k+' or null');
  }
  if (p.verdict==='renew' && !p.current.accepted) fail('Inconclusive comparison');
  if (p.current.output===p.candidate.output || p.reason===exemple.reason || p.current.output===exemple.current.output)
    fail('Include distinct observed results and actual conclusions');
  if (p.verdict==='adopt') {
    for (const k of Object.keys(exemple.adoption)) texte(p.adoption,k);
    if (p.adoption.version.trim()===r.version || !p.candidate.accepted) fail('Expected new revision and accepted challenger');
  }
}
function proposer(id,p,qui) {
  const db=T().ouvrir();
  return I().enTransaction(db,()=>{
    const t=I().trouver(db,id), r=db.prepare('SELECT * FROM cycles_recettes WHERE tache=?').get(t.id);
    qui=I().botCle(qui);
    const essai=db.prepare('SELECT id FROM passes WHERE tache=? AND bot=? AND fin IS NULL AND bail>?').get(t.id,qui,I().maintenant());
    if (!r || t.etat!=='en-cours' || !essai) fail('Recipe challenge and active assignee required');
    verifier(r,p);
    if (p.verdict==='adopt' && db.prepare('SELECT 1 FROM cycles_recettes WHERE id=? AND version=?').get(r.id,p.adoption.version.trim())) fail('Revision already used');
    db.prepare('UPDATE cycles_recettes SET rapport=?,testeur=?,essai=? WHERE tache=?').run(JSON.stringify({...p,observedUsage:usage(db,r)}),qui,essai.id,t.id);
    return {tache:t.id,id:r.id,verdict:p.verdict};
  });
}
// Called inside the ordinary task transaction, also for the owner's triage.
function transition(db,t,action,qui,quand,auto) {
  if (!['finir','valider'].includes(action)) return '';
  const r=db.prepare('SELECT * FROM cycles_recettes WHERE tache=?').get(t.id);
  if (!r) return '';
  if (!r.rapport || auto || t.projet!==r.projet || courant(db,r.id).cycle!==r.cycle) fail('Recipe comparison requires current evidence and manual review');
  const p=JSON.parse(r.rapport);
  verifier(r,p);
  if (action==='finir') {
    if (!db.prepare('SELECT 1 FROM passes WHERE id=? AND bot=? AND fin IS NULL AND bail>?').get(r.essai,qui,quand))
      fail('Submit a fresh comparison for this pass');
    return ' ['+p.verdict+' · node Tools/Workshop/Core/recettes.js voir '+r.id+']';
  }
  const prochain={...r,cycle:r.cycle+1};
  if (p.verdict==='adopt') Object.assign(prochain,{version:p.adoption.version.trim(),source:p.adoption.source,reference:p.adoption.reference,preuve:t.id});
  ajouterCycle(db,prochain,qui,quand);
  return '';
}

const { inventaire } = require(require('./installation').resolve('Launcher/Recipes'));

function suivre(){
  const rows=inventaire().filter(r=>r.state==='active');
  const db=T().ouvrir();
  return I().enTransaction(db,()=>{
    const start=I().maintenant(), added=[];
    for(const r of rows){
      const old=db.prepare('SELECT * FROM cycles_recettes WHERE id=? ORDER BY cycle DESC LIMIT 1').get(r.id);
      if(old){
        // A move can change only the pointer of an unchanged, unapproved observation.
        if(old.cycle===0&&!old.tache&&!old.approuvee&&!old.par&&old.version===r.version&&
           old.source.endsWith('/RECIPE.md')&&old.source!==r.source)
          db.prepare('UPDATE cycles_recettes SET source=?,reference=? WHERE id=? AND cycle=0').run(r.source,r.reference,r.id);
        // Repoint only an untouched first observation from the former entrance.
        if(old.cycle===0&&!old.tache&&!old.approuvee&&!old.par&&old.preuve.startsWith('Initial observation ')&&
           old.source.replace(/\/(README|LISEZMOI)\.md$/,'/RECIPE.md')===r.source&&old.source!==r.source)
          db.prepare('UPDATE cycles_recettes SET source=?,version=?,reference=? WHERE id=? AND cycle=0')
            .run(r.source,r.version,r.reference,r.id);
        continue;
      }
      // No owner decision yet. Empty approval fields and cycle 0 are intentional.
      const delivery=r.id==='fabrication'?'fabrication':r.id==='perfect-motion'?'motion':null;
      db.prepare(`INSERT INTO cycles_recettes
        (id,cycle,projet,version,auteur,decouverte,source,reference,preuve,livrable,approuvee,par,prochaine)
        VALUES(?,0,'grok-engine',?,?,?,?,?,?,?,'','',?)`).run(
          r.id,r.version,r.author,r.discovered==='unknown'?'':r.discovered,r.source,r.reference,'Initial observation '+start+' · '+r.evidence,delivery,apres30(start));
      added.push(r.id);
    }
    return added;
  });
}

module.exports={experiences,conclusion,preuveConservee,inventaire,suivre,assurer,inscrire,liste,voir,defier,echeances,proposer,transition};
if (require.main===module) {
  try {
    const {values:v,positionals:[cmd,id,file]}=require('node:util').parseArgs({
      allowPositionals:true,options:Object.fromEntries(['id','projet','version','auteur','decouverte','source','reference','preuve','livrable','qui'].map(k=>[k,{type:'string'}]))
    });
    const lire=f=>JSON.parse(require('node:fs').readFileSync(f,'utf8').replace(/^\uFEFF/,''));
    const actions={
      experiences:()=>experiences(id), inventaire, suivre, liste, voir:()=>voir(id), inscrire:()=>inscrire(id?lire(id):v,v.qui),
      defier:()=>defier(id,file), proposer:()=>proposer(id,lire(file),v.qui),
      exemple:()=>({...exemple,notes:'Omit adoption on renewal. Measure total seconds and tokens including retries, use null for unmeasured tokens.'})
    };
    if (!Object.hasOwn(actions,cmd)) throw Error('inventaire | experiences [recipe-id] | suivre | liste | voir <id> | inscrire <recipe.json> --qui <lead> | defier <id> "<reason>" | exemple | proposer <task> <report.json> --qui <bot>');
    console.log(JSON.stringify(actions[cmd](),null,2));
  } catch(e) { console.error(e.message); process.exitCode=1; }
  finally { T().fermer(); }
}
