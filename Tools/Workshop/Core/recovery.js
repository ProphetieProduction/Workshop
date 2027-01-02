'use strict';
// Only an explicit delivery can be replayed. A title, a dirty file or even
// a matching work-in-progress commit is not an instruction to submit.
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
function signature(t,proof){
  return JSON.stringify([t.projet,t.titre,t.details,t.livrable,t.role,proof]);
}
function begin(db,t,proof,pass,note,sha=null){
  const token=randomUUID();
  const result=db.prepare('INSERT INTO pending_delivery(passe,token,scope,note,sha) '+
    'SELECT id,?,?,?,? FROM passes WHERE id=? AND fin IS NULL AND bail>?')
    .run(token,signature(t,proof),note,sha,pass,new Date().toISOString());
  if(!result.changes)throw Error('Delivery lease expired');
  return token;
}
function check(db,row,t,proof,who){
  const p=db.prepare('SELECT * FROM passes WHERE tache=? ORDER BY n DESC LIMIT 1').get(t.id);
  if(p?.id!==row.passe||p.bot!==who||!['processus-interrompu','bail-expire'].includes(p.motif)||
     !['envoyee','bloquee'].includes(t.etat)||row.scope!==signature(t,proof)||
     !db.prepare('SELECT 1 FROM pending_delivery WHERE token=? AND claim=?').get(row.token,row.claim))
    throw Error('Reprise périmée ou tâche modifiée');
}
function evidence(row,v,cites){
  const matches=cites?.filter(c=>row.sha?c.sha===row.sha:c.message.split(/\r?\n/).includes('Workshop-Delivery: '+row.token));
  if(!v?.verifie||matches?.length!==1)throw Error('Remise interrompue sans preuve exacte');
  execFileSync('git',['-C',v.depot,'merge-base','--is-ancestor',matches[0].sha,'HEAD'],
    {windowsHide:true,timeout:15000,stdio:'ignore'});
}
function resume(db,T,log){
  const rows=db.prepare('SELECT d.*,p.tache,p.bot,p.motif FROM pending_delivery d JOIN passes p ON p.id=d.passe '+
    'WHERE p.fin IS NOT NULL AND d.until_ms<=?').all(Date.now());
  for(const row of rows){
    row.claim=randomUUID();
    if(!db.prepare('UPDATE pending_delivery SET claim=?,until_ms=? WHERE token=? AND until_ms<=?')
      .run(row.claim,Date.now()+300000,row.token,Date.now()).changes)continue;
    try{
      if(!['processus-interrompu','bail-expire'].includes(row.motif))continue;
      T.changer(row.tache,'finir',row.bot,row.note,{recovery:row});
      log('reprise',row.passe+' '+row.tache+' : remise récupérée');
    }catch(e){
      log('reprise',row.passe+' '+row.tache+' : '+e.message.split('\n')[0].slice(0,200));
    }finally{
      db.prepare('DELETE FROM pending_delivery WHERE token=? AND claim=?').run(row.token,row.claim);
    }
  }
}
module.exports={begin,check,evidence,resume};
