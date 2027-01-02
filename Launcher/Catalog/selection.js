'use strict';

// Only adopt changes a project's decisions. Unreal receives an exact list of
// loose files. A clean checkout may rehydrate a pin, never choose its successor.
const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const file = 'CatalogueSelection.json';
const schema = 'grok.project.selection/1';
const sha1 = bytes => createHash('sha1').update(bytes).digest('hex');
const profiles = {
  MarsLFG: {rover: 'Fleet'},
  UrbanBrawl: {yard: 'Fleet', armory: 'Arsenal'}
};

function check(valid, message) {
  if (!valid) throw new Error(message);
}

function groupFor(project, id) {
  check(typeof id === 'string' && /^[a-z][a-z0-9_-]{1,95}$/.test(id), 'Invalid Catalogue ID');
  const prefix = id.split('-')[0];
  check(Object.hasOwn(profiles[project], prefix), 'Unsupported asset for ' + project + ': ' + id);
  return profiles[project][prefix];
}

function selection(root) {
  const value = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  check(value.schema === schema && Object.hasOwn(profiles, value.project) &&
    fs.existsSync(path.join(root, value.project + '.uproject')) && Array.isArray(value.assets),
    'Invalid project selection in ' + root);
  const ids = new Set();
  for (const pin of value.assets) {
    check(groupFor(value.project, pin.id) === pin.group && !ids.has(pin.id) &&
      [pin.glbSha1, pin.jsonSha1].every(hash => typeof hash === 'string' && /^[0-9a-f]{40}$/.test(hash)),
      'Invalid or duplicate pin: ' + pin.id);
    ids.add(pin.id);
  }
  return value;
}

function source(root, project, id) {
  const group = groupFor(project, id);
  const base = path.join(root, '../../../Catalog/Props', group === 'Fleet' ? 'Vehicles/Land' : 'Weapons', id, id);
  const json = fs.readFileSync(base + '.json');
  const doc = JSON.parse(json.toString('utf8'));
  const glb = fs.readFileSync(base + '.glb');
  const pin = {id, group, jsonSha1: sha1(json), glbSha1: sha1(glb)};
  const {availableFromYear: year, retiredYear, asset, localExtensions: kit} = doc;
  check(doc.id === id && doc.catalogId === id && doc.name?.trim() && Number.isInteger(year) &&
    year >= 2030 && year <= 2050 && (retiredYear == null ||
      (Number.isInteger(retiredYear) && retiredYear > year && retiredYear <= 2060)) &&
    asset?.glb === id + '.glb' && asset.provenance === id + '.json' && asset.sha1 === pin.glbSha1 &&
    doc.provenance?.output?.filename === asset.glb && doc.provenance.output.bytes === glb.length &&
    glb.length >= 28 && glb.length <= 32 * 1024 * 1024 && glb.toString('ascii', 0, 4) === 'glTF' &&
    glb.readUInt32LE(4) === 2 && glb.readUInt32LE(8) === glb.length, 'Invalid GLB or companion for ' + id);
  if (group === 'Fleet') {
    const mars = project === 'MarsLFG';
    check(doc.schema === 'grok.studio.contracts/vehicles-equipment/1' && doc.category === 'utility_rover' &&
      doc.propulsion === 'wheeled' && doc.environments?.includes(mars ? 'mars_surface' : 'arena') &&
      doc.sockets?.filter(s => s.role === 'wheel_pivot').length === 6 &&
      (mars ? doc.sockets.some(s => s.role === 'driver_seat' && s.eyeCm) : kit?.league === 'scrap-yard' && kit.pulse),
      'Unsupported vehicle for ' + project);
  } else {
    check(doc.schema === 'grok.studio.contracts/combat-arsenal/1' && doc.kind === 'firearm' &&
      doc.legality === 'underground' && kit?.league === 'circuit-underground' && kit.slot === 'ub-smg' &&
      kit.damageUnit === 'marks' && kit.rateUnit === 'shotsPerSecond', 'Unsupported Armory profile');
  }
  return {pin, json, glb, doc};
}

// The JSON digest identifies the entire pair because the JSON binds the GLB.
// Separate directories let an adoption switch atomically at the selection file.
function stem(pin) {
  return 'Content/' + pin.group + '/' + pin.jsonSha1 + '/' + pin.id;
}

function materialize(root, project, pin, pair) {
  const filename = path.join(root, stem(pin));
  for (const ext of ['json', 'glb']) {
    const local = filename + '.' + ext;
    if (!fs.existsSync(local)) {
      pair ??= source(root, project, pin.id);
      check(pair.pin.jsonSha1 === pin.jsonSha1 && pair.pin.glbSha1 === pin.glbSha1,
        'Approved revision unavailable for ' + pin.id + '. Restore it or review and adopt a new revision.');
      fs.mkdirSync(path.dirname(local), {recursive: true});
      fs.writeFileSync(local, pair[ext], {flag: 'wx'});
    }
    check(sha1(fs.readFileSync(local)) === pin[ext + 'Sha1'], 'Damaged local asset: ' + local);
  }
}

function adopt(root, id, revision) {
  const lock = path.join(root, file + '.lock');
  const fd = fs.openSync(lock, 'wx');
  const next = lock + '.' + randomUUID() + '.tmp';
  try {
    const list = selection(root);
    const pair = source(root, list.project, id);
    check(revision === pair.pin.jsonSha1, 'Revision changed or missing. Inspect the pair again before adoption.');
    materialize(root, list.project, pair.pin, pair);
    list.assets = list.assets.filter(item => item.id !== id).concat(pair.pin)
      .sort((a, b) => a.id.localeCompare(b.id, 'en'));
    fs.writeFileSync(next, JSON.stringify(list, null, 2) + '\n', {flag: 'wx'});
    fs.renameSync(next, path.join(root, file));
    return pair.pin;
  } finally {
    fs.closeSync(fd);
    fs.rmSync(next, {force: true});
    fs.unlinkSync(lock);
  }
}

function prepare(root) {
  const {assets, project} = selection(root);
  const paths = [file];
  for (const pin of assets) {
    materialize(root, project, pin);
    paths.push(stem(pin) + '.glb', stem(pin) + '.json');
  }
  return paths;
}

function verify(root, game) {
  check(fs.readFileSync(path.join(root, file)).equals(fs.readFileSync(path.join(game, file))),
    'The staged selection differs from the project. Repackage before updating code.');
  const {assets} = selection(root);
  const expected = new Set();
  for (const pin of assets) {
    for (const ext of ['glb', 'json']) {
      const name = stem(pin) + '.' + ext;
      check(sha1(fs.readFileSync(path.join(game, name))) === pin[ext + 'Sha1'], 'Staged mismatch: ' + name);
      expected.add(name);
    }
  }
  for (const group of ['Fleet', 'Arsenal']) {
    const folder = path.join(game, 'Content', group);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder, {recursive: true})) {
      if (!fs.statSync(path.join(folder, name)).isFile()) continue;
      const staged = 'Content/' + group + '/' + name.split(path.sep).join('/');
      check(expected.has(staged), 'Unexpected staged asset: ' + staged + '. Use a clean stage.');
    }
  }
  return assets.length;
}

module.exports = {selection, source, adopt, prepare, verify};
if (require.main === module) {
  try {
    const [command, project, arg, revision, ...extra] = process.argv.slice(2);
    const root = path.resolve(project || '.');
    check(!extra.length, 'Only one asset per command');
    if (command === 'inspect' && arg && !revision) {
      const {pin, doc} = source(root, selection(root).project, arg);
      console.log(JSON.stringify({pin, manifest: doc}, null, 2));
    } else if (command === 'adopt' && arg && revision) {
      console.log(JSON.stringify(adopt(root, arg, revision)));
    } else if (command === 'prepare' && !arg) {
      console.log(prepare(root).join('\n'));
    } else if (command === 'verify' && arg && !revision) {
      console.log('Verified ' + verify(root, arg) + ' selected pairs.');
    } else {
      throw new Error('selection.js inspect PROJECT ID | adopt PROJECT ID JSON_SHA1 | prepare PROJECT | verify PROJECT STAGED_GAME');
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
