'use strict';
// Continuous test mode: an independent critic reviews one game at a time.
//   node Launcher/Projects/critic.js on <game> [--every <minutes>]
//   node Launcher/Projects/critic.js off
//   node Launcher/Projects/critic.js [status]
//   node Launcher/Projects/critic.js review
//   node Launcher/Projects/critic.js verdict <id> <score 0-10> [better|same|worse] "<biggest gap>"
//   node Launcher/Projects/critic.js skip <id> "<why>"
// When a Codex turn on that game finishes with new captures, a hidden low-priority watcher copies a few of them
// and wakes the critic through the Workshop. It never starts an engine, edits a game or writes to a thread.
// The verdict waits for the game's project lead, who reads it with the status command run before relaunching
// Astra (critic.js lead <game> --peek shows it without counting as read) and decides what to pass on.
// Test feedback is temporary: copies and verdicts older than 7 days are deleted; from 3 days they are old stock,
// kept for picking clips but never handed to the lead as a current verdict.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const HOME = path.resolve(process.env.GROK_CRITIC_DIR || require('../Storage/studio').resoudre(ROOT, 'Databases/Critic'));
const MIN = 60000, EVERY = 60, PATIENCE = 90 * MIN, FRESH = 24 * 60 * MIN, VIEWS = 6, ANCHORS = 3;
const SELF = 'node "' + __filename + '"';
const IMAGE = /\.(png|jpe?g|webp)$/i, VIDEO = /\.(mp4|webm)$/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const slug = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const clean = p => path.resolve(String(p).replace(/^\\\\\?\\/, ''));
const inside = (dir, p) => { const r = path.relative(dir, p); return !r || (!path.isAbsolute(r) && r !== '..' && !r.startsWith('..' + path.sep)); };
const clip = (s, n) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const clock = t => new Date(t).toLocaleString('fr-CA', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function load(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; }
}
function save(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, file);
}
const MODE = path.join(HOME, 'mode.json');
const mode = () => load(MODE, {});
const at = (key, name) => path.join(HOME, key, name);
const watchOf = key => load(at(key, 'watch.json'), {});
const verdictsOf = key => load(at(key, 'verdicts.json'), []);

// ---------- Games ----------
function games() {
  const {folder,emplacement}=require('../Storage/studio');
  const productions=folder('Productions',emplacement('Productions',ROOT));
  if(!productions)return [];
  const base = path.join(productions,'Games');
  if (!fs.existsSync(base)) return [];
  const databases=folder('Databases',emplacement('Databases',ROOT));
  const registry = databases && load(path.join(databases, 'projets.json'), {}).projets || [];
  return fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(base, d.name, 'README.md'))).map(d => {
    const dir = path.join(base, d.name), rel = 'Productions/Games/' + d.name;
    const reg = registry.find(p => String(p.dossier).toLowerCase() === rel.toLowerCase()) || {};
    const man = load(path.join(dir, 'game.manifest.json'), {});
    const key = slug(d.name);
    return { key, dir, rel, name: reg.nom || man.nom_jeu || d.name.replace(/-/g, ' '), names: [...new Set([key, reg.cle, reg.nom, man.cle, ...(reg.alias || [])].filter(Boolean).map(slug))] };
  });
}
function game(name) {
  const all = games(), s = slug(path.basename(String(name || '')));
  const g = all.find(g => g.names.includes(s));
  if (!g) throw Error('Jeu inconnu : ' + name + '. Choix : ' + all.map(g => g.key).join(', '));
  return g;
}

function artDirection(g) {
  const canon = load(require('../Storage/studio').resoudre(ROOT, 'Catalog/Studio/ArtDirection/prophetie-canon.json'));
  if (!canon) return 'Aucune direction commune trouvée : juge selon la vision du jeu.';
  const { visualBenchmarks: own = [], ...mine } = g.names.map(n => canon.overrides?.[n]).find(Boolean) || {};
  const { characters = {}, stylizationRatio, highlightProtection, pbr = {} } = canon.settings || {};
  const shared = { stylizationRatio, highlightProtection, forbidGlossyPlastic: pbr.forbidGlossyPlastic };
  const refs = [...own, ...(canon.style?.visualBenchmarks || []).filter(b => !/80-bone/.test(b.role)).slice(0, 1)];
  return [
    'Intention commune : ' + canon.style?.intent,
    'La vision du jeu l\'emporte sur ces réglages. Réglages communs : ' + JSON.stringify({ ...shared, forbidPrimitivePlaceholders: characters.forbidPrimitivePlaceholders, dialoguePortraits: characters.dialoguePortraits }),
    'Variante propre à ' + g.name + ' (prioritaire sur les réglages communs) : ' + (Object.keys(mine).length ? JSON.stringify(mine) : 'aucune, la vision du jeu fait foi.'),
    ...refs.map(b => 'Référence (' + b.role + ') : ' + path.join(ROOT, b.path) + (b.note ? ' — ' + b.note : '')),
  ].join('\n');
}

// ---------- Finished work ----------
function threads(g) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  if (!fs.existsSync(home)) return [];
  const state = fs.readdirSync(home).filter(n => /^state_\d+\.sqlite$/.test(n)).sort((a, b) => parseInt(b.slice(6)) - parseInt(a.slice(6)))[0];
  if (!state) return [];
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(home, state), { readOnly: true });
  try {
    return db.prepare("SELECT id, cwd, rollout_path FROM threads WHERE archived = 0 AND source NOT LIKE '{%' AND updated_at > ? ORDER BY updated_at DESC")
      .all(Math.floor((Date.now() - 3 * FRESH) / 1000)).filter(t => t.cwd && inside(g.dir, clean(t.cwd))).slice(0, 3);
  } finally { db.close(); }
}

// Reads a rollout backwards and returns its latest completed turns, newest first.
const cache = new Map();
function turns(file, want = 4) {
  file = clean(file);
  let st; try { st = fs.statSync(file); } catch { return []; }
  const hit = cache.get(file);
  if (hit && hit.size === st.size) return hit.list;
  const fd = fs.openSync(file, 'r'), list = [];
  let pos = st.size, rest = Buffer.alloc(0), cur = null, read = 0;
  const line = buf => {
    if (buf.length > 200000) return;
    const head = buf.toString('latin1', 0, 400);
    if (!/"type":"(task_complete|task_started|turn_aborted)"|"item":\{"type":"ImageView"/.test(head)) return;
    let o; try { o = JSON.parse(buf.toString('utf8')); } catch { return; }
    const p = o.payload || {}, t = Date.parse(o.timestamp);
    if (o.type !== 'event_msg') return;
    if (p.type === 'task_complete') {
      if (cur) list.push(cur);
      cur = { id: p.turn_id, end: t, start: p.started_at ? p.started_at * 1000 : t - (p.duration_ms || 0), summary: p.last_agent_message || '', viewed: [] };
    } else if (p.type === 'turn_aborted') { if (cur) list.push(cur); cur = null; }
    else if (p.type === 'task_started' && cur) { cur.start = Math.min(cur.start, t); list.push(cur); cur = null; }
    else if (cur && p.item?.type === 'ImageView' && p.item.path) cur.viewed.push(p.item.path);
  };
  try {
    while (pos > 0 && list.length < want && read < 400e6) {
      const n = Math.min(pos, 4 << 20); pos -= n; read += n;
      const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, pos);
      const all = Buffer.concat([b, rest]);
      let end = all.length;
      for (let i = all.lastIndexOf(10, end - 1); i >= 0 && list.length < want; i = end ? all.lastIndexOf(10, end - 1) : -1) {
        line(all.subarray(i + 1, end)); end = i;
      }
      rest = all.subarray(0, end);
    }
    if (!pos && list.length < want) { line(rest); if (cur) list.push(cur); }
  } finally { fs.closeSync(fd); }
  cache.set(file, { size: st.size, list });
  return list;
}

function lastCommit(g) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%H %ct %s', '--', g.rel, ':(exclude)' + g.rel + '/README.md'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim();
    const [id, t, ...s] = out.split(' ');
    return id ? { id, end: t * 1000 + 2 * MIN, start: t * 1000 - 3 * 60 * MIN, summary: s.join(' '), viewed: [] } : null;
  } catch { return null; }
}

// ---------- Captures ----------
function local(ref, g) {
  try {
    ref = ref.trim().replace(/^<|>$/g, '');
    if (ref.startsWith('file:')) return require('node:url').fileURLToPath(ref);
    if (/^[a-z]+:\/\//i.test(ref)) return null;
    try { ref = decodeURIComponent(ref); } catch {}
    return path.resolve(g.dir, ref);
  } catch { return null; }
}
const links = text => [...String(text).matchAll(/\]\((<[^>]+>|[^)\s]+)\)/g)].map(m => m[1]);
// Reference art and other projects are not captures of this game.
const allowed = (p, g) => (IMAGE.test(p) || VIDEO.test(p)) && !inside(HOME, p) && (inside(g.dir, p) || !inside(ROOT, p) || inside(require('../Storage/temp').root(ROOT), p));

function scan(g, from, to) {
  const out = [], skip = /^(intermediate|deriveddatacache|content|library|assets|binaries|cooked|stagedbuilds|builds|node_modules|packages|projectsettings|source|sourceart|config|logs|shaders|autosaves|collections|crashes|replays|temp|docs|blender|leveldesign|__pycache__)$/i;
  const walk = (dir, depth, capture) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        const c = capture || /^(saved|captures?|screenshots?|recordings?)$/i.test(e.name);
        if (!skip.test(e.name) && !e.name.startsWith('.') && depth < (c ? 8 : 2)) walk(p, depth + 1, c);
      } else if (capture && (IMAGE.test(e.name) || VIDEO.test(e.name))) {
        try { const s = fs.statSync(p); if (s.mtimeMs >= from && s.mtimeMs <= to) out.push(p); } catch {}
      }
    }
  };
  walk(g.dir, 0, false);
  return out;
}

const viewKey = p => slug(path.basename(p, path.extname(p)));
const hash = p => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');

function gather(g, list, previous) {
  const from = Math.min(...list.map(t => t.start)) - 5000, to = Math.max(...list.map(t => t.end)) + MIN;
  const found = new Map();
  const add = (p, rank) => {
    if (!p || !allowed(p, g) || found.has(p.toLowerCase())) return;
    let s; try { s = fs.statSync(p); } catch { return; }
    if (!s.isFile() || s.mtimeMs < from || s.mtimeMs > to || s.size < 20000) return;
    found.set(p.toLowerCase(), { p, rank, t: s.mtimeMs, size: s.size, key: viewKey(p) });
  };
  for (const t of list) for (const l of links(t.summary)) add(local(l, g), 0);
  for (const t of list) for (const v of t.viewed) add(local(v, g), 1);
  for (const p of scan(g, from, to)) add(p, 2);
  const all = [...found.values()];

  // Numbered frame sequences are raw film, not viewpoints.
  const series = c => path.dirname(c.p) + '|' + c.key.replace(/\d+$/, '');
  const count = {};
  for (const c of all) if (/\d{3,}$/.test(c.key)) count[series(c)] = (count[series(c)] || 0) + 1;
  const views = new Map();
  for (const c of all) {
    if (!IMAGE.test(c.p) || c.size > 12e6) continue;
    if (c.rank === 2 && (count[series(c)] > 12 || /^(highres)?screenshot-?\d*$|^auto-?screenshot$/.test(c.key))) continue;
    const o = views.get(c.key);
    if (!o) views.set(c.key, c);
    else views.set(c.key, { ...(c.t > o.t ? c : o), rank: Math.min(c.rank, o.rank) });
  }
  const order = [...views.values()].sort((a, b) => a.rank - b.rank || b.t - a.t);
  const before = new Map((previous?.views || []).map(v => [v.key, v]));
  const known = order.filter(c => before.has(c.key));
  for (const c of known) { c.hash = hash(c.p); c.same = c.hash === before.get(c.key).hash; }
  const picked = known.sort((a, b) => a.same - b.same).slice(0, ANCHORS);
  const rest = order.filter(c => !picked.includes(c));
  const chosen = rest.filter(c => c.rank < 2), other = rest.filter(c => c.rank === 2);
  picked.push(...chosen.slice(0, VIEWS - picked.length));
  const room = VIEWS - picked.length;
  for (let i = 0; i < Math.min(room, other.length); i++) picked.push(other[Math.floor(i * other.length / Math.min(room, other.length))]);
  const film = all.filter(c => VIDEO.test(c.p) && c.size < 20e6).sort((a, b) => a.rank - b.rank || b.t - a.t)[0];
  return { picked, film };
}

// ---------- Waking the critic ----------
function critic() {
  const G = require(path.join(ROOT, 'Tools', 'Workshop', 'Core', 'genie.js'));
  const T = require(path.join(ROOT, 'Tools', 'Workshop', 'Core', 'taches.js'));
  const own = G.lireWebhook('critic', undefined, 'critic');
  const bot = G.listeBots().find(b => b.role === 'specialiste:tests' && b.actif);
  const name = bot?.nom || 'the-sword';
  const cfg = own.url ? own : G.lireWebhook(name);
  let wait = null;
  if (!cfg.url) wait = 'aucun réveil configuré pour le critique';
  else if (G.vitesseDe(name, G.lireVitesse({ sansEcrire: true })).reveil === 'aucun') wait = 'le Workshop est en pause';
  else if ((T.passesVivantes(name)[name] || []).length) wait = 'le critique est occupé par une autre tâche';
  return { G, cfg, name, wait };
}

function wakeText(g, r) {
  return [
    'Mode test continu : ' + g.name + ', demandé par le propriétaire. Ceci n\'est pas une tâche Genie : aucune passe à prendre ni à finir.',
    'Sur cette machine, exécute : ' + SELF + ' review',
    'Regarde toi-même les captures indiquées, juge-les en critique indépendant, puis enregistre ton verdict avec la commande donnée. Fais-le en une seule passe courte, sans sous-agent (sauf pour visionner une vidéo si c\'est nécessaire).',
    'Ne lance aucun moteur ni build, ne modifie aucun fichier du jeu et n\'écris ni à Astra, ni au chargé de projet, ni au propriétaire : le verdict attend le chargé de projet, qui le lira avant sa prochaine relance. Termine sans message dans le chat.',
  ].join('\n');
}

async function cpu() {
  const snap = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return [a[0] + c.times.idle, a[1] + t]; }, [0, 0]);
  const a = snap(); await sleep(1500); const b = snap();
  return b[1] > a[1] ? 1 - (b[0] - a[0]) / (b[1] - a[1]) : 0;
}

// Copies stay until the 7-day cleanup, so older reviews remain available as stock for clips.
function prune() {}

async function tick(opt = {}) {
  const m = mode();
  if (!m.game) return 'off';
  const g = game(m.game), now = Date.now();
  const w = watchOf(g.key);
  const note = (status, more = {}) => { Object.assign(w, more); if (w.status !== status || Object.keys(more).length) { w.status = status; save(at(g.key, 'watch.json'), w); } return status; };
  const verdicts = verdictsOf(g.key), last = verdicts.filter(v => v.views).at(-1);

  if (w.pending) {
    if (verdicts.some(v => v.id === w.pending.id)) { note('verdict reçu', { pending: null, misses: 0 }); prune(g.key); }
    else if (now - w.pending.at < PATIENCE) return 'revue en cours';
    else { note('revue restée sans réponse', { pending: null, misses: (w.misses || 0) + 1 }); prune(g.key); }
  }
  if ((w.misses || 0) >= 2) return note('en pause après deux revues sans réponse (relancer avec on)');
  if (w.woke && now - w.woke < (m.every || EVERY) * MIN) return note('attente entre deux revues');
  if (w.retry && now < w.retry) return w.status;

  const live = threads(g);
  let done = live.flatMap(t => turns(t.rollout_path)).sort((a, b) => b.end - a.end);
  if (!live.length) { const c = lastCommit(g); done = c && now > c.end + 3 * MIN ? [c] : []; }
  done = done.filter(t => t.end > (w.seen || 0) && now - t.end < FRESH);
  if (!done.length) return note('rien de nouveau');
  if (!opt.force && await cpu() > 0.9) return note('machine trop chargée, nouvel essai bientôt');

  // Everything since the last review; on the first pass, the latest turn that left captures.
  let used = done, got;
  if (w.seen) got = gather(g, done, last);
  else for (const t of done) { used = [t]; got = gather(g, used, last); if (got.picked.length) break; }
  if (!got.picked.length) return note('dernier chantier sans nouvelle capture', { seen: done[0].end });
  for (const c of got.picked) c.hash ||= hash(c.p);
  const old = new Set((last?.views || []).map(v => v.hash));
  if (got.picked.every(c => old.has(c.hash))) return note('captures identiques à la revue précédente', { seen: done[0].end });

  const who = critic();
  if (who.wait) return note(who.wait);

  const id = g.key + '-' + now.toString(36), dir = at(g.key, id);
  fs.mkdirSync(dir, { recursive: true });
  const copy = (c, name) => { const f = path.join(dir, name + path.extname(c.p).toLowerCase()); fs.copyFileSync(c.p, f); return f; };
  const r = { id, at: now, finished: used[0].end, summary: clip(used[0].summary.replace(/\]\([^)]*\)/g, ']'), 1800),
    views: got.picked.map(c => ({ key: c.key, hash: c.hash, file: copy(c, c.key) })), film: got.film ? copy(got.film, 'film-' + got.film.key) : null };
  let code = 0;
  try { code = await who.G.poster(who.cfg.url, { message: wakeText(g, r), bot: who.name, raison: 'mode test continu', quand: new Date().toISOString(), projet: g.key, critique: id }, who.cfg.entetes, 10000, who.cfg.signature); } catch {}
  if (!(code >= 200 && code < 300)) {
    fs.rmSync(dir, { recursive: true, force: true });
    return note('réveil du critique refusé' + (code ? ' (HTTP ' + code + ')' : '') + ', nouvel essai dans 30 min', { retry: now + 30 * MIN });
  }
  return note('revue en cours', { pending: r, woke: now, seen: done[0].end, retry: 0 });
}

// ---------- The critic's side ----------
function pending(id) {
  const key = id ? id.replace(/-[a-z0-9]+$/, '') : mode().game;
  const r = key && watchOf(key).pending;
  if (!r || (id && r.id !== id) || verdictsOf(key).some(v => v.id === r.id)) throw Error('Aucune revue en attente' + (id ? ' pour ' + id : '') + '. Arrête-toi ici.');
  return { g: game(key), r, last: verdictsOf(key).filter(v => v.views).at(-1) };
}

function brief() {
  const { g, r, last } = pending();
  const vision = require('./vision.js').vision(g.dir) || '';
  const body = vision.slice(vision.indexOf('\n\n') + 2).replace(/<\/project-vision>$/, '').trim();
  const before = new Map((last?.views || []).map(v => [v.key, v.file]));
  const paired = r.views.some(v => before.has(v.key));
  return [
    '# Revue ' + r.id + ' — ' + g.name + ' (chantier fini ' + clock(r.finished) + ')',
    'Note de 0 à 10 à quel point ce que tu vois réalise la vision et la direction artistique propres à ce jeu (10 = la vision est atteinte). Ne réclame pas de photoréalisme là où le jeu vise autre chose. Ignore ce qui n\'est pas une capture du jeu.',
    '', '## Captures actuelles',
    ...r.views.map(v => '- ' + v.file + (before.has(v.key) ? '\n  avant, même point de vue : ' + before.get(v.key) : '')),
    ...(r.film ? ['- Vidéo (utile pour juger le mouvement et l\'impact) : ' + r.film] : []),
    ...(last ? ['', '## Revue précédente : ' + last.score + '/10', 'Écart signalé : ' + last.gap,
      ...(paired ? [] : ['Aucun point de vue commun. Captures d\'avant :', ...last.views.slice(0, 3).map(v => '- ' + v.file)])] : []),
    '', '## Ce que l\'auteur du chantier dit avoir livré (à vérifier sur les images)', r.summary || '(rien)',
    '', '## Direction artistique', artDirection(g),
    '', '## Vision du jeu', body,
    '', '## Verdict',
    SELF + ' verdict ' + r.id + ' <note> ' + (last ? '<better|same|worse> ' : '') + '"<le plus gros écart, en deux ou trois phrases : ce que tu vois, dans quelle capture, et ce que la vision demande>"',
    'Décris l\'écart, pas la solution technique. Sans guillemets doubles ni signe dollar dans le texte. Si les captures sont inutilisables : ' + SELF + ' skip ' + r.id + ' "<raison>"',
  ].join('\n');
}

function record(id, v) {
  const { g, r } = pending(id);
  const list = [...verdictsOf(g.key), { id, at: Date.now(), finished: r.finished, ...v }].slice(-30);
  save(at(g.key, 'verdicts.json'), list);
  prune(g.key);
}

function verdict(id, score, words) {
  const { r, last } = pending(id);
  const n = Number(String(score).replace(',', '.').replace(/\/10$/, ''));
  if (!String(score ?? '').trim() || !(n >= 0 && n <= 10)) throw Error('La note doit être entre 0 et 10.');
  const trend = /^(better|same|worse)$/i.test(words[0] || '') ? words.shift().toLowerCase() : null;
  if (last && !trend) throw Error('Ajoute better, same ou worse après la note, par rapport à la revue précédente.');
  const gap = clip(words.join(' ').replace(/[<>]/g, ' ').replace(/\s+/g, ' '), 900);
  if (gap.length < 15) throw Error('Décris le plus gros écart.');
  record(id, { score: n, trend: last ? trend : null, previous: last ? last.score : null, gap, views: r.views });
  return 'Verdict enregistré. Il attend le chargé de projet du jeu, qui le lira avant sa prochaine relance. Arrête-toi ici, sans autre message.';
}

// ---------- Retention ----------
// Everything the critic keeps is temporary: deleted after 7 days, old stock (still available for clips) after 3.
const DAY = 24 * 60 * MIN, KEEP = 7 * DAY, STOCK = 3 * DAY;
const REVIEW_DIR = /^[a-z0-9-]+-[a-z0-9]+$/;
function cleanKey(key) {
  const dir = at(key, '');
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  const now = Date.now(), list = verdictsOf(key), pendingId = watchOf(key).pending?.id;
  const born = new Map(list.map(v => [v.id, v.at]));
  for (const d of entries) {
    if (!d.isDirectory() || !REVIEW_DIR.test(d.name) || d.name === pendingId) continue;
    let t = born.get(d.name);
    if (!t) try { t = fs.statSync(path.join(dir, d.name)).mtimeMs; } catch { continue; }
    if (now - t > KEEP) fs.rmSync(path.join(dir, d.name), { recursive: true, force: true });
  }
  const kept = list.filter(v => now - v.at <= KEEP);
  if (kept.length !== list.length) save(at(key, 'verdicts.json'), kept);
  for (const e of entries) if (e.isFile() && e.name.includes('.tmp')) {
    try { if (now - fs.statSync(path.join(dir, e.name)).mtimeMs > DAY) fs.rmSync(path.join(dir, e.name), { force: true }); } catch {}
  }
}
// Runs on every critic.js or vision.js call, even when the mode is off. Only touches the critic's own folder.
function cleanup() {
  let keys; try { keys = fs.readdirSync(HOME, { withFileTypes: true }); } catch { return; }
  for (const d of keys) if (d.isDirectory()) try { cleanKey(d.name); } catch {}
}

// ---------- Delivery to the project lead ----------
// The lead reads the pending verdict through the status command it already runs before relaunching Astra.
// It stays visible until the lead relaunches Astra after having seen it; then it is closed and never shown again.
const leadOf = key => load(at(key, 'lead.json'), {});
const words = s => new Set(slug(s).split('-').filter(w => w.length > 3));
function alike(a, b) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return false;
  let common = 0; for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size) >= 0.6;
}
function forLead(name, opt = {}) {
  try {
    cleanup();
    const g = game(name), now = Date.now(), m = mode();
    const scored = verdictsOf(g.key).filter(v => v.views);
    const v = scored.at(-1), L = leadOf(g.key);
    const out = { mode: m.game === g.key ? 'on' : 'off' };
    if (m.game === g.key) {
      const w = watchOf(g.key);
      out.state = w.status || 'démarrage';
      if ((w.misses || 0) >= 2) out.attention = 'Le mode test continu est en pause après deux revues sans réponse. Relancer : ' + SELF + ' on ' + g.key;
    }
    if (!v || L.closed === v.id || load(at(g.key, 'sent.json')) === v.id) return out;
    const age = now - v.at;
    if (age > KEEP) return out;
    if (age > STOCK) { out.oldStock = 'Dernière revue du ' + clock(v.at) + ' : plus de 3 jours, gardée seulement pour choisir des clips, pas un verdict courant.'; return out; }
    const before = scored.at(-2);
    const repeat = !!before && (v.trend === 'same' || alike(v.gap, before.gap));
    const since = threads(g).flatMap(t => turns(t.rollout_path, 2)).filter(t => t.end > v.finished + MIN).length;
    out.verdict = {
      id: v.id, score: v.score, trend: v.trend, previous: v.previous, reviewedWorkFinished: clock(v.finished), recorded: clock(v.at),
      gap: v.gap, captures: path.dirname(v.views[0].file),
      repeat,
      note: [
        'Revue indépendante de The Sword, pour toi, chargé de projet. Tu décides si et comment la transmettre à Astra.',
        repeat ? 'Elle redit en gros l\'écart de la revue précédente : ne la relaie que si cet écart compte encore.' : '',
        since ? 'Astra a terminé ' + since + ' tour(s) depuis le travail jugé : vérifie si l\'écart tient encore.' : '',
        'Elle reste visible jusqu\'à ta prochaine relance d\'Astra, puis ne revient plus.',
      ].filter(Boolean).join(' '),
    };
    if (!opt.peek && L.shown !== v.id) save(at(g.key, 'lead.json'), { ...L, shown: v.id, shownAt: now });
    return out;
  } catch (e) { return { error: clip(e.message, 200) }; }
}
// Called after a relaunch of Astra really went out.
function relaunched(cwd) {
  try {
    if (!cwd || !fs.existsSync(HOME)) return;
    const g = games().find(g => inside(g.dir, clean(cwd)));
    if (!g) return;
    const L = leadOf(g.key);
    if (L.shown && L.closed !== L.shown) save(at(g.key, 'lead.json'), { ...L, closed: L.shown });
  } catch {}
}
function threadFolder(thread) {
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const state = fs.readdirSync(home).filter(n => /^state_\d+\.sqlite$/.test(n)).sort((a, b) => parseInt(b.slice(6)) - parseInt(a.slice(6)))[0];
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(home, state), { readOnly: true });
  try {
    const row = db.prepare('SELECT cwd FROM threads WHERE id = ?').get(thread)
      || db.prepare('SELECT cwd FROM threads WHERE name = ? AND archived = 0 ORDER BY updated_at DESC').get(thread);
    return row ? row.cwd : null;
  } finally { db.close(); }
}
function relaunchedThread(thread) { try { relaunched(threadFolder(thread)); } catch {} }

// ---------- Old path to Astra, kept only to recognise what was already sent ----------
// sent.json records a verdict that already reached Astra through the old path; it is never handed to the lead again.

// ---------- Watcher ----------
const PIPE = '\\\\.\\pipe\\grok-critic-' + crypto.createHash('sha1').update(HOME.toLowerCase()).digest('hex').slice(0, 12);
const alive = () => new Promise(ok => { const s = require('node:net').connect(PIPE); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); });
function start() {
  if (!mode().game) return;
  spawn(process.execPath, ['--no-warnings', __filename, 'watch'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
function watch() {
  const lock = require('node:net').createServer(s => s.destroy());
  lock.on('error', () => process.exit(0));
  lock.listen(PIPE, async () => {
    try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch {}
    while (mode().game) {
      try { cleanup(); } catch {}
      try { await tick(); } catch (e) {
        const k = mode().game;
        if (k) try { save(at(k, 'watch.json'), { ...watchOf(k), status: 'erreur : ' + clip(e.message, 200) }); } catch {}
      }
      try { require(path.join(ROOT, 'Tools', 'Workshop', 'Core', 'taches.js')).fermer(); } catch {}
      for (let i = 0; i < 12 && mode().game; i++) await sleep(5000);
    }
    process.exit(0);
  });
}

async function status() {
  cleanup();
  const m = mode(), out = [];
  if (m.game) {
    if (!await alive()) start();
    const w = watchOf(m.game);
    out.push('Mode test continu : activé sur ' + game(m.game).name + ', au plus une revue toutes les ' + (m.every || EVERY) + ' min.', 'État : ' + (w.status || 'démarrage'));
  } else out.push('Mode test continu : désactivé. Pour l\'activer : ' + SELF + ' on <jeu> (' + games().map(g => g.key).join(', ') + ')');
  for (const g of games()) {
    const v = verdictsOf(g.key).at(-1);
    if (!v) continue;
    out.push(g.name + ' — ' + clock(v.at) + ' : ' + (v.views ? v.score + '/10' + (v.trend ? ' (' + v.trend + ')' : '') + '. ' + v.gap + (load(at(g.key, 'sent.json')) === v.id ? ' [déjà reçu par Astra]' : leadOf(g.key).closed === v.id ? ' [lu par le chargé de projet]' : Date.now() - v.at > STOCK ? ' [ancien stock, pour les clips]' : ' [attend le chargé de projet]') : 'revue sautée. ' + v.skipped));
  }
  return out.join('\n');
}

module.exports = { forLead, relaunched, relaunchedThread, cleanup, start, tick, turns, gather, games, threads };

if (require.main === module) (async () => {
  const [cmd = 'status', ...a] = process.argv.slice(2);
  if (cmd === 'watch') { cleanup(); return watch(); }
  cleanup();
  if (cmd === 'on') {
    const i = a.indexOf('--every'), every = i < 0 ? EVERY : Number(a.splice(i, 2)[1]);
    if (!(every >= 15)) throw Error('--every attend un nombre de minutes, 15 au minimum.');
    const g = game(a.join(' '));
    const who = critic();
    if (!who.cfg.url) throw Error('Impossible : ' + who.wait + '.');
    save(at(g.key, 'watch.json'), { ...watchOf(g.key), misses: 0, retry: 0, status: 'démarrage' });
    save(MODE, { game: g.key, every, since: Date.now() });
    start();
    await sleep(500);
  } else if (cmd === 'off') save(MODE, { game: null });
  else if (cmd === 'review') return console.log(brief());
  else if (cmd === 'verdict') return console.log(verdict(a[0] || '?', a[1], a.slice(2)));
  else if (cmd === 'lead') {
    const peek = a.includes('--peek');
    const r = forLead(a.filter(x => x !== '--peek').join(' ') || mode().game || '?', { peek });
    return console.log(JSON.stringify(r, null, 1));
  }
  else if (cmd === 'skip') { record(a[0] || '?', { skipped: clip(a.slice(1).join(' ') || 'sans raison', 300) }); return console.log('Noté. Arrête-toi ici.'); }
  else if (cmd !== 'status') throw Error('Usage : critic.js on <jeu> [--every <minutes>] | off | status | review | verdict <id> <note> [better|same|worse] "<écart>" | lead <jeu> [--peek]');
  console.log(await status());
})().then(() => { if (process.argv[2] !== 'watch') process.exit(0); }, e => { console.error(e.message); process.exit(1); });
