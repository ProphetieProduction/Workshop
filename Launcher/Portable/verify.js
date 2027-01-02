#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {verify}=require('.');

function verifyPair(file) {
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  const name=path.basename(file,'.json');
  if(!file.endsWith('.json') || !name || manifest.id!==name || manifest.format!=='glb' || manifest.file!==name+'.glb')
    throw Error('Choose a companion named <id>.json.');
  // Read only the sibling named by the CLI path, never a path supplied in JSON.
  const model=path.join(path.dirname(file),name+'.glb');
  if(!fs.lstatSync(model).isFile()) throw Error('Choose a regular model file.');
  verify(fs.readFileSync(model),manifest);
  return manifest;
}
if(require.main===module) {
  try {
    if(process.argv.length!==3) throw Error('Usage: node Launcher/Portable/verify.js <id>.json');
    const {file,sha256}=verifyPair(process.argv[2]);
    console.log(JSON.stringify({file,sha256,verified:true}));
  } catch(err) {
    console.error(err.message);
    process.exitCode=1;
  }
}
module.exports={verifyPair};
