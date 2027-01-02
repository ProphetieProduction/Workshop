'use strict';
// Loose models may be animated or skinned. Check the container and embedded
// resources here, leaving decoding to the viewer before enabling import.
const CatalogueGLB = (() => {
  const maxBytes = 64 * 1024 * 1024;
  function validate(bytes) {
    const fail = () => { throw Error('Invalid or unsupported self-contained GLB'); };
    if (!(bytes instanceof Uint8Array) || bytes.length < 32 || bytes.length > maxBytes) fail();
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const word = i => view.getUint32(i,true);
    const bin = 20 + word(12);
    if (word(0)!==0x46546c67 || word(4)!==2 || word(8)!==bytes.length ||
        word(16)!==0x4e4f534a || bin%4 || bin+8>bytes.length ||
        word(bin+4)!==0x004e4942 || word(bin)%4 || bin+8+word(bin)!==bytes.length) fail();
    const doc = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(20,bin)));
    const buffer = doc?.buffers?.[0];
    if (doc?.asset?.version!=='2.0' || doc.buffers?.length!==1 || !buffer ||
        buffer.uri!==undefined || !Number.isInteger(buffer.byteLength) ||
        buffer.byteLength<1 || word(bin)<buffer.byteLength || word(bin)-buffer.byteLength>3 ||
        !Array.isArray(doc.meshes) || !doc.meshes.length || !Array.isArray(doc.nodes) ||
        !doc.scenes?.[doc.scene??0]?.nodes?.length) fail();
    for (const mesh of doc.meshes) {
      if (!Array.isArray(mesh.primitives) || !mesh.primitives.length) fail();
      for (const primitive of mesh.primitives) {
        const index=primitive.attributes?.POSITION;
        const position=doc.accessors?.[index];
        if (!Number.isInteger(index) || position?.type!=='VEC3' || !Number.isInteger(position.count) ||
            position.count<1 || !doc.bufferViews?.[position.bufferView] ||
            primitive.extensions?.KHR_draco_mesh_compression) fail();
      }
    }
    for (const b of doc.bufferViews || []) {
      const start=b.byteOffset??0;
      if (b.extensions?.EXT_meshopt_compression || b.buffer!==0 || !Number.isInteger(start) || start<0 ||
          !Number.isInteger(b.byteLength) || b.byteLength<1 || start+b.byteLength>buffer.byteLength) fail();
    }
    for (const image of doc.images || []) {
      if (image.uri!==undefined || !Number.isInteger(image.bufferView) ||
          !doc.bufferViews?.[image.bufferView] || !['image/png','image/jpeg','image/webp'].includes(image.mimeType)) fail();
    }
    // These codecs can trigger network downloads in model-viewer.
    if (doc.extensionsUsed?.some(k=>['KHR_draco_mesh_compression','KHR_texture_basisu','EXT_meshopt_compression'].includes(k))) fail();
    return doc;
  }
  return {validate,maxBytes};
})();
if (typeof module!=='undefined') module.exports=CatalogueGLB;
