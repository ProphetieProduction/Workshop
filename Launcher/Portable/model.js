'use strict';

// Container checks before issuing a receipt. The engine still owns import,
// deformation, material and collision validation.
function glb(b) {
  function check(ok) {
    if(!ok) throw Error('Expected a self-contained GLB 2.0 mesh with JSON and BIN chunks.');
  }
  check(b.length>=28 && b.toString('latin1',0,4)==='glTF' && b.readUInt32LE(4)===2 &&
    b.readUInt32LE(8)===b.length && b.readUInt32LE(16)===0x4e4f534a);
  const end=20+b.readUInt32LE(12);
  check(end%4===0 && end+8<b.length && b.readUInt32LE(end+4)===0x004e4942);
  const size=b.readUInt32LE(end);
  check(size%4===0 && end+8+size===b.length);
  const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(20,end)));
  const length=doc.buffers?.[0]?.byteLength;
  check(doc.asset?.version==='2.0' && doc.buffers?.length===1 && !('uri' in doc.buffers[0]) &&
    Number.isSafeInteger(length) && length>0 && length<=size && length>size-4);
  const index=n=>Number.isSafeInteger(n) && n>=0;
  check(Array.isArray(doc.bufferViews) && doc.bufferViews.every(v=>v.buffer===0 &&
    index(v.byteOffset??0) && index(v.byteLength) && v.byteLength>0 && (v.byteOffset??0)+v.byteLength<=length));
  check((doc.images??[]).every(img=>index(img.bufferView) && doc.bufferViews[img.bufferView] && !('uri' in img)));
  check(doc.nodes?.some(n=>index(n.mesh) && doc.meshes?.[n.mesh]));
  check(Array.isArray(doc.meshes) && doc.meshes.length>0 && doc.meshes.every(mesh=>
    Array.isArray(mesh.primitives) && mesh.primitives.length>0 && mesh.primitives.every(p=>{
      const i=p.attributes?.POSITION, a=doc.accessors?.[i];
      if(!index(i) || a?.type!=='VEC3' || !index(a.count) || a.count===0) return false;
      if(a.bufferView===undefined) return !!(a.sparse || p.extensions?.KHR_draco_mesh_compression);
      const view=doc.bufferViews[a.bufferView], offset=a.byteOffset??0;
      const width=3*({5120:1,5121:1,5122:2,5123:2,5126:4}[a.componentType]);
      const stride=view?.byteStride??width;
      return index(a.bufferView) && view && index(offset) && index(stride) && stride>=width &&
        offset+(a.count-1)*stride+width<=view.byteLength;
    })));
  return {version:'2.0',units:'m',axes:{forward:'+Z',left:'+X',up:'+Y'},
    toStudio:{xyz:['+Z','+X','+Y'],scale:100}};
}

function inspect(bytes,format) {
  if(format!=='glb') throw Error('Use a GLB model.');
  if(!Buffer.isBuffer(bytes)) throw Error('Expected a model Buffer.');
  return glb(bytes);
}
module.exports={inspect};
