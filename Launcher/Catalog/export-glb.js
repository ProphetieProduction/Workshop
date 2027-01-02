'use strict';
const path = require('node:path');
const {createHash} = require('node:crypto');
const {slug} = require('./catalogue');
const {validate} = require('./glb');
const travel = require('./travel');

function text(value) {
  return typeof value==='string' && value.trim() ? value.trim() : null;
}
function sourceLabel(value) {
  const label=text(value);
  if (!label) return null;
  if (/^https?:\/\//i.test(label)) {
    const url=new URL(label);
    return url.origin+url.pathname;
  }
  return path.win32.basename(label);
}

// Produce only the public delivery fields. A new review can cover modified
// bytes, so the initial import digest and the delivered digest are distinct.
function reviewedGLB(record, bytes, filename) {
  const sha256=createHash('sha256').update(bytes).digest('hex');
  if (record.statut!=='retenu' || record.reviewedGlb!==sha256)
    throw Object.assign(Error('Review the current GLB before exporting.'),{code:'REVIEW_REQUIRED'});
  const doc=validate(bytes);
  const name=text(record.nom) || path.basename(filename,path.extname(filename));
  const stem='model-'+slug(name).slice(0,80)+'-'+sha256.slice(0,12);
  const imported=record.provenance || {};
  const metadata={
    schema:'grok.catalog.glb.v1',
    id:text(record.id) || (Number.isSafeInteger(record.id) ? String(record.id) : null) || 'sha256:'+sha256,
    name,
    file:stem+'.glb',
    bytes:bytes.length,
    sha256,
    source:{
      filename:sourceLabel(imported.source) || path.basename(filename),
      origin:sourceLabel(record.origine) || sourceLabel(record.source?.origine),
      importedAt:text(imported.importedAt) && Number.isFinite(Date.parse(imported.importedAt)) ? imported.importedAt : null,
      sha256:/^[a-f0-9]{64}$/i.test(imported.sha256) ? imported.sha256 : null
    },
    review:{status:'kept',sha256:record.reviewedGlb},
    license:text(record.licence) || text(record.license) || text(record.source?.licence) || text(record.source?.license)
  };
  const f=record.fabrication;
  // Never carry an older print's controls onto replacement geometry.
  if(f?.method==='Fabrication' && f.glb===sha256 && (f.qa?.joints?.length || Object.keys(f.joints||{}).length)){
    if(f.qa?.passed!==true || !Array.isArray(f.qa.joints) || !f.joints ||
        createHash('sha256').update(JSON.stringify(f)).digest('hex')!==record.fabricationHash)
      throw Error('Fabrication controls changed. Recheck the original print.');
    const joints=travel.joints(doc,f.joints);
    if(f.qa.joints.length!==joints.length || !joints.every(j=>f.qa.joints.includes(j.name)))
      throw Error('Joint inspection does not match the print.');
    metadata.motion={joints,sha256:createHash('sha256').update(travel.receipt(sha256,joints)).digest('hex')};
  }
  return {stem,metadata};
}
module.exports={reviewedGLB};
