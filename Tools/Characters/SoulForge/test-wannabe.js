// Exercise the real SoulForge bridge in a disposable catalogue. No server or live writes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-selection-'));
const local = (...parts) => path.join(root, ...parts);
const actor = name => local('Catalog', 'Characters', 'Wannabe', name);
const tool = local('Tools', 'Characters', 'SoulForge');
async function test() {
  fs.mkdirSync(tool, {recursive:true});
  for (const f of ['module.js', 'soulforge_lib.py', 'soulforge.py'])
    fs.copyFileSync(path.join(__dirname, f), path.join(tool, f));
  const sf = require(path.join(tool, 'module.js'));
  const cast = local('Catalog', 'Characters', 'Cast', 'Alex');
  for (const dir of [actor('Alex'),actor('Sam'),cast]) {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'fiche.json'),'{"original":true}');
  }
  const request = async (name, route, data) => {
    const url = new URL('http://localhost/api/' + route);
    url.searchParams.set('wannabe', name);
    if (!data && route !== 'personnages') url.searchParams.set('prenom',name);
    const req = Readable.from(data ? [JSON.stringify(data)] : []);
    req.method = data ? 'POST' : 'GET';
    let status, body;
    const res = { writeHead(n){status=n;}, end(text){body=JSON.parse(text);} };
    assert.equal(await sf.api(req,res,route,url),true);
    return {status,body};
  };
  const init = name => request(name,'preparer',{prenom:name});
  assert.equal((await init('Alex')).status,200);
  assert.deepEqual((await request('Alex','personnages')).body.personnages.map(p=>p.prenom),['Alex']);
  const draft = path.join(actor('Alex'),'fiche.md');
  fs.appendFileSync(draft,'\nPersonal draft\n');
  assert.equal((await init('Sam')).status,200);
  assert.equal((await init('Alex')).status,200);
  assert.match(fs.readFileSync(draft,'utf8'),/Personal draft/);
  assert.doesNotMatch(fs.readFileSync(path.join(actor('Sam'),'fiche.md'),'utf8'),/Personal draft/);
  assert.equal((await request('Alex','preparer',{prenom:'Sam'})).status,400);
  assert.equal((await init('Missing')).status,400);
  assert.equal(fs.existsSync(actor('Missing')),false);
  assert.deepEqual(fs.readdirSync(cast),['fiche.json']);
  assert.equal(fs.readFileSync(path.join(actor('Alex'),'fiche.json'),'utf8'),'{"original":true}');
  console.log('OK: isolated Wannabes, repeat visits, existing draft, wrong target, Cast homonym');
}
test().finally(()=>fs.rmSync(root,{recursive:true,force:true}));
