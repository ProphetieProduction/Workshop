'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {crc32} = require('node:zlib');
const {isDeepStrictEqual} = require('node:util');
const operation = 'level-design.apartmentDraft';

// Reuse the tool's own enums, bounds and defaults before reserving a pass.
function normalize(input) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).length !== 1 || !Object.hasOwn(input, 'settings') ||
      !input.settings || Object.getPrototypeOf(input.settings) !== Object.prototype)
    throw Error('Expected only apartment settings.');
  const settings = require('../../Tools/LevelDesign/apartment').resume({
    schema: 'grok.level.apartment/1', settings: input.settings
  });
  return {settings};
}

// Read the four stored entries emitted by LevelDesign without extracting any
// paths. Rebuilding its deterministic archive also checks the central directory.
function inspect(archive, input) {
  const zip = fs.readFileSync(archive);
  const files = {};
  let offset = 0;
  for (const name of ['apartment.glb', 'apartment.json', 'apartment.blueprint.json', 'apartment.provenance.json']) {
    if (zip.readUInt32LE(offset) !== 0x04034b50 || zip.readUInt32LE(offset + 6) !== 0)
      throw Error('Invalid apartment archive header.');
    const size = zip.readUInt32LE(offset + 18);
    const end = offset + 30 + zip.readUInt16LE(offset + 26);
    const bytes = zip.subarray(end, end + size);
    if (zip.toString('utf8', offset + 30, end) !== name || zip.readUInt16LE(offset + 28) ||
        bytes.length !== size || crc32(bytes) !== zip.readUInt32LE(offset + 14))
      throw Error('Damaged apartment entry: ' + name);
    files[name] = bytes;
    offset = end + size;
  }
  const tool = require('../../Tools/LevelDesign/apartment');
  const doc = JSON.parse(files['apartment.json']);
  const provenance = JSON.parse(files['apartment.provenance.json']);
  const study = doc.provenance.parameters.study;
  require('../Portable').verify(files['apartment.glb'], doc);
  if (!zip.equals(tool.mesh.archive(files)) || doc.catalogId !== null || doc.file !== 'apartment.glb' ||
      !isDeepStrictEqual(tool.resume(doc), input.settings) || !study.checks.every(row => row.clear) ||
      !isDeepStrictEqual(study.blueprint, JSON.parse(files['apartment.blueprint.json'])) ||
      provenance.output.sha256 !== doc.sha256) throw Error('Apartment draft does not match the order.');
  return {files,proof:{operation, recipe: doc.provenance.recipe, glb: doc.file, companion: 'apartment.json',
    glbBytes: doc.byteLength, glbSha256: doc.sha256, bytes: zip.length,
    sha256: createHash('sha256').update(zip).digest('hex')}};
}

const receipt=(archive,input)=>inspect(archive,input).proof;
const root=()=>require('../../Tools/LevelDesign/workspace').draftsRoot();
const env=job=>({LEVELDESIGN_WORKSPACE:path.join(root(),'genie',job.ticket)});
const run=p=>require('../../Tools/LevelDesign/api').run('apartment',{settings:p.settings,exportDraft:true});
function deliver(job,invoke){
  const workspace=root();
  let archive;
  if(fs.existsSync(workspace)){
    const entries=fs.readdirSync(workspace,{withFileTypes:true});
    if(entries.length!==1||!entries[0].isDirectory()||!entries[0].name.startsWith('apartment-'))
      throw Error('Interrupted draft requires review.');
    archive=path.join(workspace,entries[0].name,'apartment.zip');
  }else{
    fs.mkdirSync(path.dirname(workspace),{recursive:true});
    fs.mkdirSync(workspace);
    archive=invoke(job.input).archive;
  }
  const rel=path.relative(workspace,archive).split(path.sep).join('/');
  if(!/^apartment-[a-zA-Z0-9-]+\/apartment\.zip$/.test(rel)||
    fs.realpathSync(archive)!==path.join(fs.realpathSync(workspace),rel))throw Error('Unexpected draft path.');
  return {...receipt(archive,job.input),archive:'genie/'+job.ticket+'/'+rel};
}
function pair(job,proof){
  const prefix='genie/'+job.ticket+'/';
  if(!proof.archive.startsWith(prefix)||!/^apartment-[a-zA-Z0-9-]+\/apartment\.zip$/.test(proof.archive.slice(prefix.length)))
    throw Error('Invalid apartment receipt.');
  const file=path.join(root(),proof.archive);
  if(fs.realpathSync(file)!==path.join(fs.realpathSync(root()),proof.archive))throw Error('Unexpected draft path.');
  const {files,proof:check}=inspect(file,job.input);
  if(check.sha256!==proof.sha256)throw Error('Apartment changed after delivery.');
  return {glb:files[check.glb],json:files[check.companion]};
}
module.exports={operation,normalize,receipt,run,env,deliver,pair,inputs:'settings',title:'Level Design · Apartment draft',
  controls:()=>require('../../Tools/LevelDesign/apartment').options};
