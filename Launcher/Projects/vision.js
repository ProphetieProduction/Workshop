'use strict';
// Queues a message for a Codex thread with the vision of that thread's project attached,
// read fresh from the project's README.
//   node Launcher/Projects/vision.js queue --thread <id> (--message <text> | --message-file <file>) [--resume] [--dry-run]
//   node Launcher/Projects/vision.js <folder>     preview the vision of a folder
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const ROOT = path.resolve(__dirname, '..', '..');
const MAX = 20000;
const COMMAND_LINE = 30000; // Windows refuses command lines over 32767 characters.
const TAG = '<project-vision';

const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// Operational sections stay in the README but are not sent every turn.
const OPERATIONAL = /^(local checks|provenance|contraintes reelles|jouer|essayer|construire|commandes|controles|controls|build|how to (play|run|build)|installation|getting started)\b/;
// The root README mixes the studio's direction with contracts and examples.
const STUDIO_DETAIL = /^(portable environments|studio-wide art direction|capability model)/;

function project(cwd) {
  if (!cwd) return null;
  const dir = path.resolve(String(cwd).replace(/^\\\\\?\\/, ''));
  let rel = path.relative(ROOT, dir);
  // Accept a game opened at its physical path as well as through a checkout link.
  if (rel.startsWith('..'+path.sep) || path.isAbsolute(rel)) {
    const production=require('../Storage/studio').emplacement('Productions',ROOT);
    if (!fs.existsSync(production)) return null;
    const local=path.relative(fs.realpathSync(production),dir);
    if (!local||local==='..'||local.startsWith('..'+path.sep)||path.isAbsolute(local))return null;
    rel=path.join('Productions',local);
  }
  if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep)) return null;
  if (!rel) return { file: 'README.md', studio: true };
  const parts = rel.split(path.sep);
  if (parts[0].toLowerCase() !== 'productions' || parts.length < 3) return null;
  const file = parts.slice(0, 3).join('/') + '/README.md';
  return fs.existsSync(require('../Storage/studio').resoudre(ROOT, file)) ? { file, studio: false } : null;
}

function sections(text) {
  const out = [{ level: 1, title: '', lines: [] }];
  let fence = false;
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n')) {
    if (/^(~~~|\x60\x60\x60)/.test(line)) fence = !fence;
    const h = !fence && /^(#{2,3})\s+(.*)$/.exec(line);
    if (h) out.push({ level: h[1].length, title: h[2].trim(), lines: [] });
    out.at(-1).lines.push(line);
  }
  return out;
}

function extract(text, studio) {
  let parent = false, size = 0, cut = false;
  const kept = [];
  for (const s of sections(text)) {
    const t = plain(s.title);
    let keep;
    if (s.level === 1) keep = true;
    else if (studio) keep = t === 'definition of done' || (!STUDIO_DETAIL.test(t) && (s.level === 2 || parent));
    else keep = !OPERATIONAL.test(t) && (s.level === 2 || parent);
    if (s.level === 2) parent = keep;
    if (!keep) continue;
    let body = s.lines.join('\n').replace(/\n---\s*$/, '').trim();
    // Directory table and lookup commands are not direction.
    if (studio && t === 'studio') body = body.split(/\n\s*\n/).filter(b => !/^(\||From the repository root)/.test(b)).join('\n\n');
    if (size + body.length > MAX) { cut = true; continue; }
    kept.push(body); size += body.length;
  }
  return { body: kept.join('\n\n'), cut };
}

function vision(cwd, brief = false) {
  const p = project(cwd);
  if (!p) return null;
  const { body, cut } = extract(fs.readFileSync(path.join(ROOT, p.file), 'utf8'), p.studio);
  if (!body) return null;
  // Directions shared by every project of the same family, e.g. Productions/Games/README.md.
  const family = p.studio ? null : path.posix.dirname(path.posix.dirname(p.file)) + '/README.md';
  const common = family && fs.existsSync(path.join(ROOT, family))
    ? sections(fs.readFileSync(path.join(ROOT, family), 'utf8')).filter(s => /^common to every/.test(plain(s.title))).map(s => s.lines.join('\n').trim() + '\n\n(Links above are relative to ' + family + '.)')
    : [];
  const where = path.join(ROOT, p.file);
  return [
    TAG + ' source="' + p.file + '">',
    "This is the owner's current vision for this project, read from its README when this message was sent. It outranks earlier summaries and your own plans.",
    'The message above reports what was observed and what is missing against this vision. You choose how to close those gaps. Respect the scope, limits and prohibitions it sets (a question, an audit, a diagnostic pass, a budget) and do not start work it did not ask for. If it conflicts with this vision, follow the vision and say so, unless the owner is clearly changing it.',
    'Give any subagent you start the parts of this vision that concern its task. If the owner states a new direction, record it in ' + p.file + " in the owner's own words." + (p.studio ? '' : ' Keep controls, build steps and implementation notes out of that README.'),
    '',
    ...(brief ? ['Read ' + where + ' now' + (common.length ? ', and the shared section of ' + path.join(ROOT, family) : '') + '.'] : [
      body,
      ...(cut ? ['', '(More in ' + p.file + '.)'] : []),
      ...common.flatMap(c => ['', c]),
    ]),
    '</project-vision>',
  ].join('\n');
}

function threadFolder(thread) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const state = fs.readdirSync(home).filter(n => /^state_\d+\.sqlite$/.test(n))
    .sort((a, b) => parseInt(b.slice(6)) - parseInt(a.slice(6)))[0];
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(home, state), { readOnly: true });
  try {
    const row = db.prepare('SELECT cwd FROM threads WHERE id = ?').get(thread)
      || db.prepare('SELECT cwd FROM threads WHERE name = ? AND archived = 0 ORDER BY updated_at DESC').get(thread);
    return row ? row.cwd : null;
  } finally { db.close(); }
}

// Throws when the vision cannot be read; returns the message unchanged when the thread has no project.
function withVision(thread, message) {
  if (message.includes(TAG + ' source=')) return message;
  const cwd = threadFolder(thread);
  let context = vision(cwd);
  if (!context) return message;
  const escaped = s => s.length + (s.match(/["\\]/g) || []).length;
  if (escaped(message) + escaped(context) > COMMAND_LINE) context = vision(cwd, true);
  return message + '\n\n' + context;
}

// Housekeeping of the continuous test mode: clean expired feedback, keep its watcher alive,
// and close a verdict the project lead has already seen once this relaunch went out.
function sent(thread) {
  try { const critic = require('./critic.js'); critic.cleanup(); critic.start(); critic.relaunchedThread(thread); } catch {}
}
function housekeep() {
  try { const critic = require('./critic.js'); critic.cleanup(); critic.start(); } catch {}
}

function codex() {
  const bin = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  const found = fs.existsSync(bin) ? fs.readdirSync(bin).map(n => path.join(bin, n, 'codex.exe')).filter(f => fs.existsSync(f)) : [];
  return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || 'codex';
}

// Same result and errors as execFileSync(codex, ['queue', ...]).
function queue(thread, message, { bin = codex(), args = [], ...options } = {}) {
  let text = message;
  try { text = withVision(thread, message); } catch (e) { process.emitWarning('Vision not attached: ' + e.message); }
  const out = require('node:child_process').execFileSync(bin, ['queue', '--thread', thread, '--message=' + text, ...args], { windowsHide: true, ...options });
  sent(thread);
  return out;
}

module.exports = { vision, withVision, queue };

if (require.main === module) {
  const fail = m => { console.error(m); process.exit(2); };
  const argv = process.argv.slice(2);
  const usage = 'Usage: node Launcher/Projects/vision.js queue --thread <id> (--message <text> | --message-file <file>) [--resume] [--dry-run]';
  if (!argv.length) fail(usage);
  housekeep();
  if (argv[0] !== 'queue') { console.log(vision(argv[0]) || ''); process.exit(0); }
  let thread, message, dry = false;
  const args = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--thread') thread = argv[++i];
    else if (a === '--message') message = argv[++i];
    else if (a === '--message-file') {
      const raw = fs.readFileSync(argv[++i]);
      // PowerShell 5.1 redirection writes UTF-16.
      message = (raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8')).replace(/^\uFEFF/, '');
    } else if (a === '--dry-run') dry = true;
    else if (a === '--resume') args.push(a);
    else fail('Unexpected argument: ' + a.slice(0, 80) + '\n' + usage);
  }
  message = (message || '').trim();
  if (!thread || !message) fail(usage);
  let text;
  try { text = withVision(thread, message); } catch (e) { fail('Vision could not be read, nothing sent: ' + e.message); }
  if (text === message && !message.includes(TAG + ' source=')) fail('No project vision found for thread ' + thread + ', nothing sent.');
  if (dry) { console.log(text); process.exit(0); }
  const r = require('node:child_process').spawnSync(codex(), ['queue', '--thread', thread, '--message=' + text, ...args], { stdio: 'inherit', windowsHide: true });
  if (r.error) fail(r.error.message);
  if (r.status === 0) sent(thread);
  process.exit(r.status ?? 1);
}
