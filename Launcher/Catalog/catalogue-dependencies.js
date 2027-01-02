'use strict';
// An import is identified by its exact catalogue path. Human-facing IDs may
// collide. Keep the snapshot with the consuming layout, never beside each GLB.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Ignore finishes, embedded textures and exporter provenance. Keep transforms,
// topology, accessors and their actual bytes, including changes inside old bounds.
// Unrecognized formats require a full fit check on any byte change.
function shapeDigest(bytes) {
  try {
    if (bytes.toString('ascii',0,4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
        bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii',16,20) !== 'JSON') return null;
    const end = 20 + bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.toString('utf8',20,end));
    if (bytes.toString('ascii',end+4,end+8) !== 'BIN\0' || end+8+bytes.readUInt32LE(end) !== bytes.length ||
        gltf.buffers.length !== 1 || gltf.buffers[0].uri || gltf.extensionsUsed?.length ||
        gltf.images?.some(image => image.uri)) return null;
    const hash = createHash('sha256');
    for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) delete primitive.material;
    const {scene,scenes,nodes,meshes,accessors,skins,animations} = gltf;
    hash.update(JSON.stringify({scene,scenes,nodes,meshes,accessors,skins,animations}));
    const views = new Set(accessors.map(a => a.bufferView));
    if (accessors.some(a => a.sparse)) return null;
    for (const i of views) {
      const {buffer,byteOffset=0,byteLength,byteStride} = gltf.bufferViews[i];
      if (buffer !== 0 || byteOffset < 0 || !byteLength || byteOffset+byteLength > bytes.length-end-8) return null;
      hash.update(JSON.stringify([i,byteLength,byteStride]));
      hash.update(bytes.subarray(end+8+byteOffset,end+8+byteOffset+byteLength));
    }
    return hash.digest('hex');
  } catch { return null; }
}

function read(ref) {
  const {racine,fichePath} = require('./catalogue');
  if (typeof ref !== 'string' || !/^Catalog\/.+\.glb$/i.test(ref) ||
      !ref.startsWith('Catalog/') || /[\\:]/.test(ref) || path.posix.normalize(ref) !== ref)
    throw Error('Expected exact Catalog/...glb path');
  const root = fs.realpathSync(racine());
  const file = path.join(root,ref.slice(8));
  function checked(f) {
    const real = fs.realpathSync(f);
    if (!real.startsWith(root+path.sep) || real !== f) throw Error('Expected original catalogue path');
    return real;
  }
  const bytes = fs.readFileSync(checked(file));
  const paired = file.slice(0,-4)+'.json';
  const record = checked(fs.existsSync(paired) ? paired : fichePath(path.dirname(file)));
  if (record.toLowerCase() !== paired.toLowerCase() && path.basename(record).toLowerCase() !== 'fiche.json')
    throw Error('No matching record for '+ref);
  const raw = fs.readFileSync(record);
  const data = require('./catalogue').lireFiche(record,raw);
  const {id=null,fabrication} = data;
  const motion = stamp([fabrication?.joints, fabrication?.parts?.joints, data.sockets, data.collisions]);
  const sha256 = digest(bytes);
  const unavailable = data.statut === 'retenu' ? data.reviewedGlb != null && data.reviewedGlb !== sha256
    : data.statut === 'a-valider' ? fabrication?.glb !== sha256 : !!data.statut;
  return {data,revision:{path:ref,id,sha256,shape:shapeDigest(bytes),record:digest(raw),motion,unavailable}};
}

// A cache lives for one preview or verification only. Always re-read before send.
function reader() {
  const cache = new Map();
  return ref => {
    if (!cache.has(ref)) cache.set(ref,read(ref));
    return cache.get(ref);
  };
}

function revision(ref) { return read(ref).revision; }
function stamp(value) {
  // Object key order is editorial. Preserve ordered coordinates and joint chains.
  const stable = (_,v) => v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v;
  return digest(JSON.stringify(value,stable)).slice(0,24);
}

function snapshot(plan, bindings = {}, lookup = reader(), variant = plan.variant ?? 0) {
  const parts = new Map(plan.parts.map(row => [row[0],row]));
  if (parts.size !== plan.parts.length) throw Error('Duplicate placement id');
  const assets = new Map(), unresolved = [];
  const moves = plan.variants?.[variant]?.moves;
  for (const item of plan.release.items) {
    const {key,refs} = item;
    const ref = Object.hasOwn(bindings,key) ? bindings[key] : item.delivery ?? item.reuse;
    try {
      if (!refs?.length || refs.some(id => !parts.has(id))) throw Error('Missing placement');
      if (!ref) throw Error('Awaiting delivery');
      if (!assets.has(ref)) assets.set(ref,{...lookup(ref).revision,uses:[]});
      for (const id of refs) {
        const [,group,tone,x=0,y=0,w,d,h,z=0,only] = parts.get(id);
        const [dx,dy] = moves && Object.hasOwn(moves,group) ? moves[group] : [0,0];
        const scenes = only ? [...only].sort() : null;
        assets.get(ref).uses.push({key,group,ref:id,
          placement:stamp([x+dx,y+dy,w,d,h,z,scenes]),finish:stamp([tone,plan.palette?.[tone]]),
          ...(scenes ? {scenes} : {})});
      }
    } catch (error) {
      unresolved.push({key,path:ref ?? null,reason:error.message});
    }
  }
  return {place:plan.id,assets:[...assets.values()],unresolved};
}

const checks = {
  missing:['resolve'], unavailable:['resolve'], identity:['resolve'], added:['fit','clearance','appearance'],
  removed:['clearance'], geometry:['fit','clearance','appearance'], appearance:['appearance'],
  motion:['motion','clearance'], placement:['fit','clearance'], notes:[]
};
function indexed(uses=[]) {
  const map = new Map();
  for (const use of uses) {
    const key = JSON.stringify([use.key,use.group,use.ref]);
    if (map.has(key)) throw Error('Duplicate dependency use '+key);
    map.set(key,use);
  }
  return map;
}

function impact(previous, current, lookup = reader()) {
  if (current && previous.place !== current.place) throw Error('Different places');
  const assets = new Map(previous.assets.map(a => [a.path,a]));
  const changes = [];
  function compare(before, after, reason) {
    const ref = after ?? before;
    const old = indexed(before?.uses), next = indexed(after?.uses);
    const source = [];
    if (!after) source.push(reason ? 'missing' : 'removed');
    else if (!before) source.push('added');
    else if (before.id !== after.id) source.push('identity');
    else {
      if (after.unavailable && !before.unavailable) source.push('unavailable');
      if (before.sha256 !== after.sha256)
        source.push(before.shape && before.shape === after.shape ? 'appearance' : 'geometry');
      if (before.motion !== after.motion) source.push('motion');
    }
    const uses = [];
    let moved = false;
    for (const id of new Set([...old.keys(),...next.keys()])) {
      const a = old.get(id), b = next.get(id);
      let causes = [...source];
      if (before && after) {
        if (!b) causes = ['removed'];
        else if (!a) causes.push('added');
        else {
          if (a.placement !== b.placement) causes.push('placement');
          if (a.finish !== b.finish) causes.push('appearance');
        }
        if (!a || !b || a.placement !== b.placement || a.finish !== b.finish) moved = true;
      }
      if (causes.length) uses.push({...(b ?? a),checks:[...new Set(causes.flatMap(c=>checks[c]))],
        ...(!b && !reason ? {removed:true} : {})});
    }
    const kind = source[0] ?? (moved ? 'placement' : before.record && after.record && before.record !== after.record ? 'notes' : null);
    if (!kind) return;
    // Keep notes visible to callers without requesting any production checks.
    if (kind === 'notes') for (const u of next.values()) uses.push({...u,checks:[]});
    changes.push({path:ref.path,id:ref.id,kind,needsImport:['geometry','appearance','added'].includes(kind),
      uses,groups:[...new Set(uses.map(u=>u.group))],...(reason ? {reason} : {}),...(moved ? {placementChanged:true} : {})});
  }
  if (current) {
    for (const after of current.assets) {
      compare(assets.get(after.path),after);
      assets.delete(after.path);
    }
    for (const before of assets.values())
      compare(before,null,current.unresolved?.find(u=>u.path===before.path)?.reason);
  } else {
    for (const before of assets.values()) {
      let after;
      try { after = {...lookup(before.path).revision,uses:before.uses}; }
      catch (error) { compare(before,null,error.message); continue; }
      compare(before,after);
    }
  }
  return changes;
}

// Given the existing receipts of consuming assemblies, a change notification
// needs only the changed path. Never scan or read the rest of the catalogue.
function affected(snapshots, ref, revision) {
  if (revision && revision.path !== ref) throw Error("Mismatched catalogue revision");
  const lookup = revision ? () => ({revision}) : reader(), results = [];
  for (const snapshot of snapshots) {
    const assets = snapshot.assets.filter(a=>a.path===ref);
    if (!assets.length) continue;
    for (const change of impact({...snapshot,assets},undefined,lookup))
      if (change.kind !== 'notes') results.push({place:snapshot.place,project:snapshot.project,task:snapshot.task,...change});
  }
  return results;
}

module.exports = {revision,reader,snapshot,impact,affected,shapeDigest};
