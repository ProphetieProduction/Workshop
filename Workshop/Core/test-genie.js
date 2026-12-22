// Tests de Genie (genie.js) et des souhaits / questions de taches.js. Base TEMPORAIRE (GROK_TACHES_DB dans %TEMP%) ; la migration v3
// est essayée sur une base d'essai au schéma v3 construite par le test : aucune vraie base n'est lue ni écrite.
//   node Workshop/Core/test-genie.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-test-'));
const DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1' });
const G = require('./genie.js');
const T = require('./taches.js');

let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const cli = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }; };

// Base d'essai : quelques tâches ouvertes
const A = T.ajouter({ projet: 'utl', titre: 'Carte du quartier sur la touche M : vue figée du quartier, flèche du joueur et lieux déjà visités', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
const B = T.ajouter({ projet: 'utl', titre: 'Sons des armes : batte, pistolet, fusil à pompe et mitraillette', demandeur: 'steve', destinataire: 'india', source: 'chat' });
const C = T.ajouter({ projet: 'utl', titre: 'Fenêtre d\'inventaire : le personnage en direct, vêtements et sacs visibles sur lui', demandeur: 'steve', destinataire: 'bravo', source: 'chat', priorite: 'haute' });
const D = T.ajouter({ projet: 'utl', titre: 'Le HUD en jeu montre toujours l\'argent du joueur et l\'objectif du job', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
T.ajouter({ projet: 'grok-engine', titre: 'Sauvegarde automatique du Workshop chaque soir dans une archive datée', demandeur: 'steve', destinataire: 'charlie', source: 'chat' });
const voir = id => T.voir(id);

cas('texte : minuscules, sans accents, mots vides retirés, racines légères ; ids et chiffres ignorés', () => {
  assert.deepStrictEqual(G.jetons('Les Étuis installés (W-123, 30 fois) dans la Fenêtre'), ['etui', 'install', 'fenetr']);
  assert.strictEqual(G.raciner('installation'), G.raciner('installations'));
  assert.ok(G.score(G.preparer([{ titre: 'Sons des armes à feu' }], G.corpus(['x']))[0], G.preparer([{ titre: 'sons des ARMES a feu' }], G.corpus(['x']))[0]) > 0.99);
});

cas('doublon : même idée -> fusion (enfant « fusionnee » + note sur le parent)', () => {
  const r = T.souhait({ idee: 'Carte du quartier sur la touche M avec la flèche du joueur et les lieux visités', de: 'steve', par: 'assistant', projet: 'utl' });
  assert.strictEqual(r.resultat, 'fusionnee', JSON.stringify(r)); assert.strictEqual(r.cible, A.id);
  const e = voir(r.id).tache; assert.deepStrictEqual([e.etat, e.parent, e.palier, e.role], ['fusionnee', A.id, 'ouvrier', null]); // T-000760 : aucun nom de bot stocké
  assert.match(voir(A.id).tache.sous, new RegExp('Souhait fusionné ' + r.id + ' \\(souhait de Steve via Assistant\\)'));
  assert.strictEqual(T.phraseSouhait(r), 'fusionnée dans ' + A.id + ' (' + r.id + ')');
});

cas('complément : même sujet, du neuf -> note sur la tâche, pas de nouvelle tâche', () => {
  const n0 = T.liste({ etat: 'tout' }).length;
  const r = T.souhait({ idee: 'Carte du quartier sur la touche M : ajouter les rumeurs en point d\'interrogation, les zones inconnues floues et les couleurs des gangs', de: 'steve', par: 'alpha' });
  assert.strictEqual(r.resultat, 'ajoutee', JSON.stringify(r)); assert.strictEqual(r.cible, A.id);
  assert.strictEqual(T.liste({ etat: 'tout' }).length, n0);
  assert.match(voir(A.id).tache.sous, /Complément \(souhait de Steve via Alpha\) : Carte du quartier .* rumeurs/);
  assert.strictEqual(T.phraseSouhait(r), 'ajoutée à ' + A.id);
});

cas('idée à part -> nouvelle tâche (projet et bot donnés), priorité normale de Steve', () => {
  const r = T.souhait({ idee: 'Une météo dynamique avec pluie et brouillard dans la rue', de: 'steve', par: 'alpha', pour: 'alpha', projet: 'utl', details: 'vue sur X' });
  assert.strictEqual(r.resultat, 'nouvelle', JSON.stringify(r)); assert.match(T.phraseSouhait(r), /^nouvelle T-\d{6}$/);
  const t = voir(r.id); assert.deepStrictEqual([t.tache.projet, t.tache.palier, t.tache.role, t.tache.priorite, t.tache.details], ['utl', 'ouvrier', null, 2, 'vue sur X']); // pour:alpha traduit (alpha sans rôle : ouvrier)
  assert.ok(t.historique.some(h => h.qui === 'genie' && /nouvelle tâche \(souhait de Steve via Alpha\)/.test(h.note)));
});

cas('projet manquant -> question posée par la base ; la réponse remplit le projet et crée la tâche (plus de « quel bot ? » : palier ouvrier)', () => {
  const r = T.souhait({ idee: 'Un thème sonore pour l\'écran titre', de: 'steve', par: 'assistant' });
  assert.strictEqual(r.resultat, 'question'); assert.strictEqual(r.question.type, 'projet'); assert.match(r.id, /^Q-\d{4}$/);
  assert.ok(r.question.choix.some(c => c.cle === 'projet:utl'));
  const r2 = T.repondre(r.id, 'projet:utl', 'steve'); assert.strictEqual(r2.resultat, 'nouvelle', JSON.stringify(r2));
  assert.deepStrictEqual([voir(r2.id).tache.projet, voir(r2.id).tache.palier, voir(r2.id).tache.role], ['utl', 'ouvrier', null]);
  assert.ok(voir(r2.id).historique.some(h => h.action === 'repondre' && h.note.startsWith('réponse à ' + r.id)));
  const q = T.questions().find(x => x.id === r.id); assert.deepStrictEqual([q.etat, q.reponse, q.qui], ['repondue', 'projet:utl', 'steve']);
  assert.deepStrictEqual(q.historique.map(h => h.action), ['poser', 'repondre']);
});

cas('contradiction (jamais / toujours, « pas de X ») sur le même sujet -> question, rien créé', () => {
  const n0 = T.liste({ etat: 'tout' }).length;
  const r = T.souhait({ idee: 'Le HUD en jeu ne montre jamais l\'argent du joueur', de: 'steve', par: 'alpha', projet: 'utl' });
  assert.strictEqual(r.resultat, 'question', JSON.stringify(r)); assert.strictEqual(r.question.type, 'contradiction'); assert.match(r.question.texte, new RegExp(D.id));
  assert.strictEqual(T.liste({ etat: 'tout' }).length, n0);
  assert.ok(voir(D.id).historique.some(h => h.action === 'question' && h.note.startsWith(r.id + ' posée')));
  assert.ok(G.contradictions('pas de minicarte', 'une minicarte en haut à droite').length);
  assert.ok(G.contradictions('le jeu tourne à 30 fps', 'le jeu tourne à 60 fps').some(x => x.type === 'valeur'));
  assert.ok(G.contradictions('anglais par défaut', 'français par défaut').length);
  assert.deepStrictEqual(G.contradictions('ajouter la carte', 'carte du quartier'), []);
  const n = T.repondre(r.id, 'noter:' + D.id, 'steve'); assert.strictEqual(n.resultat, 'ajoutee');
});

cas('hésitation (zone question) : choix fusionner / noter / séparer, l\'arbitre v1 rend « question » (aucun modèle)', () => {
  assert.strictEqual(G.arbitre({}, {}, {}).decision, 'question');
  const d = G.decider({ idee: 'Sons des armes à feu', projet: 'utl', demandeur: 'steve' }, T.tableau(), { seuils: { FUSION: 0.99 } });
  assert.strictEqual(d.decision, 'question', JSON.stringify(d)); assert.ok(d.question.choix.some(c => c.cle === 'fusionner:' + B.id)); assert.ok(d.question.choix.some(c => c.cle === 'separer'));
  const r = T.souhait({ idee: 'Des sons pour la batte, le pistolet et la mitraillette, plus forts dans les ruelles', de: 'steve', par: 'india', projet: 'utl', pour: 'india' });
  assert.strictEqual(r.resultat, 'question', JSON.stringify(r)); assert.strictEqual(r.question.type, 'doublon');
  code(() => T.repondre(r.id, 'separer', 'alpha'), 4);            // un bot ne répond pas
  code(() => T.repondre(r.id, 'fusionner:W-999', 'steve'), 2);    // choix pas proposé
  const s = T.repondre(r.id, 'separer', 'steve'); assert.strictEqual(s.resultat, 'nouvelle'); assert.deepStrictEqual([voir(s.id).tache.palier, voir(s.id).tache.role], ['ouvrier', null]);
  code(() => T.repondre(r.id, 'separer', 'steve'), 4);            // déjà répondue
  const db = T.ouvrir();
  assert.throws(() => db.prepare("DELETE FROM questions WHERE id = ?").run(r.id), /ne s'efface pas/);
  assert.throws(() => db.prepare("UPDATE questions SET reponse = 'x' WHERE id = ?").run(r.id), /déjà répondue/);
  const j = T.souhait({ idee: 'Des sons pour la batte, le pistolet et la mitraillette, plus forts dans les ruelles', de: 'steve', par: 'india', projet: 'utl', pour: 'india' });
  if (j.resultat === 'question') { const k = T.repondre(j.id, 'jeter', 'steve'); assert.strictEqual(k.resultat, 'abandonne'); }
});

cas('priorité : mots d\'urgence -> haute ; liée à une tâche prioritaire -> haute ; « plus tard » -> basse ; Steve -> normale', () => {
  assert.strictEqual(G.priorite({ idee: 'Corriger le crash au démarrage, c\'est bloquant', demandeur: 'steve' }, []).priorite, 1);
  assert.strictEqual(G.priorite({ idee: 'X', demandeur: 'steve' }, [{ t: { id: C.id, priorite: 1 } }]).priorite, 1);
  assert.strictEqual(G.priorite({ idee: 'Un jour, un mode photo', demandeur: 'steve' }, []).priorite, 3);
  assert.strictEqual(G.priorite({ idee: 'Un mode photo', demandeur: 'steve' }, []).priorite, 2);
  const r = T.souhait({ idee: 'Musique de la cafétéria, urgent', de: 'steve', par: 'india', projet: 'grok-engine', pour: 'india' });
  assert.strictEqual(r.resultat, 'nouvelle', JSON.stringify(r)); assert.strictEqual(voir(r.id).tache.priorite, 1);
});

cas('T-000640 : « non urgent » et ses variantes ne sont pas une urgence ; un vrai mot d\'urgence à côté d\'une négation reste une urgence', () => {
  for (const t of ['Faire mûrir le skill. Non urgent.', 'C\'est pas urgent', 'Ce n\'est pas urgent du tout', 'Pas d\'urgence', 'Pas d’urgence', 'Sans urgence particulière', 'Peu urgent', 'Non-urgent', 'Pas très urgent', 'Ni urgent ni bloquant', 'Aucune urgence', 'Pas prioritaire', 'Non bloquant', 'Ce n\'est pas critique'])
    assert.notStrictEqual(G.priorite({ idee: 'Un mode photo', details: t, demandeur: 'steve' }, []).priorite, 1, t);
  for (const t of ['Urgent', 'C\'est urgent !', 'Non urgent, mais le crash est bloquant', 'Pas de panique, c\'est une urgence', 'Pas trop tôt : urgent', 'Tout de suite'])
    assert.strictEqual(G.priorite({ idee: 'Un mode photo', details: t, demandeur: 'steve' }, []).priorite, 1, t);
  assert.strictEqual(G.priorite({ idee: 'Faire mûrir le skill', details: 'Non urgent.', demandeur: 'steve' }, []).priorite, 2, 'normale pour Steve');
  assert.strictEqual(G.priorite({ idee: 'Faire mûrir le skill', details: 'pas pressé, non urgent', demandeur: 'steve' }, []).priorite, 3, '« pas pressé » reste basse');
  const r = T.souhait({ idee: 'Mûrir le skill de création de jeu', details: 'Non urgent.', de: 'steve', par: 'assistant', projet: 'grok-engine' });
  assert.strictEqual(r.resultat, 'nouvelle', JSON.stringify(r)); assert.strictEqual(voir(r.id).tache.priorite, 2, 'la tâche créée n\'est pas urgente');
});

cas('CLI : souhait -> la décision seule (l\'horloge envoie ensuite) ; questions --ouvertes ; repondre ; erreurs claires (--par requis)', () => {
  let r = cli('souhait', 'Un', 'tableau', 'des', 'scores', 'en', 'fin', 'de', 'nuit', '--de', 'steve', '--par', 'alpha', '--projet', 'utl', '--palier', 'ouvrier');
  assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /^nouvelle T-\d{6}$/); assert.ok(!/réveil/.test(r.out + r.err), r.out); // aucun envoi à côté de l'horloge
  r = cli('souhait', 'Un tableau des records de la ville', '--de', 'steve', '--par', 'alpha', '--projet', 'utl', '--sans-reveil');
  assert.strictEqual(r.code, 2, r.out + r.err); assert.match(r.err, /--sans-reveil/); // plus de réveil à couper : option retirée, refus clair
  r = cli('souhait', 'Une idée sans bot', '--de', 'steve'); assert.strictEqual(r.code, 2); assert.match(r.err, /--par requis/);
  r = cli('souhait', 'Un écran de crédits animé', '--de', 'steve', '--par', 'assistant'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, /^question Q-\d{4} : Pour quel projet \?/);
  const id = /Q-\d{4}/.exec(r.out)[0];
  r = cli('questions', '--ouvertes'); assert.strictEqual(r.code, 0); assert.match(r.out, new RegExp(id + ' ouverte projet'));
  r = cli('repondre', id, 'jeter', '--qui', 'steve'); assert.strictEqual(r.code, 0, r.err); assert.strictEqual(r.out, id + ' : jeter -> abandonné');
});

cas('export : les questions et leur lien dans l\'historique sont dans taches-export.json', () => {
  const e = JSON.parse(fs.readFileSync(process.env.GROK_TACHES_EXPORT, 'utf8'));
  assert.strictEqual(e.version_base, T.VERSION); assert.ok(e.questions.length >= 4); assert.ok(e.questions.every(q => /^Q-\d{4}$/.test(q.id)));
  assert.ok(e.taches.some(t => t.historique.some(h => /^Q-\d{4}$/.test(h.question || ''))));
});

cas('migration v3 -> schéma courant sur une base d\'ESSAI au schéma v3 (construite par le test, jamais la vraie base) : tâches, historique et questions gardés', () => {
  T.fermer();
  const COPIE = path.join(DIR, 'essai-v3.db'), c0 = new DatabaseSync(COPIE);
  const ET = require('./etats.js');
  function schemaV2(db) {
    db.exec(`
      CREATE TABLE taches_v2 (
        n            INTEGER PRIMARY KEY AUTOINCREMENT,
        id           TEXT NOT NULL UNIQUE,
        projet       TEXT NOT NULL,
        titre        TEXT NOT NULL,
        details      TEXT NOT NULL DEFAULT '',
        demandeur    TEXT NOT NULL,
        destinataire TEXT,
        etat         TEXT NOT NULL DEFAULT 'envoyee' ${ET.check('TACHE')},
        priorite     INTEGER NOT NULL DEFAULT 2 ${ET.check('PRIORITE')},
        source       TEXT NOT NULL ${ET.check('SOURCE_TACHE')},
        parent       TEXT REFERENCES taches(id),
        note         TEXT NOT NULL DEFAULT '',
        cree         TEXT NOT NULL,
        maj          TEXT NOT NULL,
        fin          TEXT,
        cle          TEXT UNIQUE,
        doc          TEXT,
        section      TEXT,
        rang         INTEGER,
        marque       TEXT,
        prefixe      TEXT,
        ligne        TEXT,
        sous         TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO taches_v2 (n, id, projet, titre, details, demandeur, destinataire, etat, priorite, source, parent, note, cree, maj, fin)
        SELECT n, id, projet, titre, details, demandeur, destinataire, etat, priorite, source, parent, note, cree, maj, fin FROM taches;
      DROP TABLE taches;
      ALTER TABLE taches_v2 RENAME TO taches;
      CREATE INDEX taches_dest_etat ON taches(destinataire, etat);
      CREATE INDEX taches_projet_etat ON taches(projet, etat);
      CREATE INDEX taches_parent ON taches(parent);
      CREATE INDEX taches_doc ON taches(doc, rang);
      CREATE TRIGGER taches_sans_effacement BEFORE DELETE ON taches BEGIN SELECT RAISE(ABORT, 'une tâche ne s''efface pas : jette-la'); END;
      CREATE TABLE documents (
        doc       TEXT PRIMARY KEY,
        chemin    TEXT NOT NULL,
        projets   TEXT NOT NULL,
        gabarit   TEXT NOT NULL,
        empreinte TEXT NOT NULL,
        maj       TEXT NOT NULL
      );
    `);
    db.exec('PRAGMA user_version = 2');
  }
  function schemaV3(db) {
    db.exec(`
      CREATE TABLE questions (
        n        INTEGER PRIMARY KEY AUTOINCREMENT,
        id       TEXT NOT NULL UNIQUE,
        type     TEXT NOT NULL,
        sujet    TEXT NOT NULL DEFAULT '[]',
        texte    TEXT NOT NULL,
        choix    TEXT NOT NULL,
        souhait  TEXT NOT NULL,
        etat     TEXT NOT NULL DEFAULT 'ouverte' ${ET.check('QUESTION')},
        reponse  TEXT,
        qui      TEXT,
        quand    TEXT NOT NULL,
        repondue TEXT,
        resultat TEXT
      );
      CREATE INDEX questions_etat ON questions(etat, n);
      CREATE TABLE historique_questions (
        n        INTEGER PRIMARY KEY AUTOINCREMENT,
        question TEXT NOT NULL REFERENCES questions(id),
        quand    TEXT NOT NULL,
        qui      TEXT NOT NULL,
        action   TEXT NOT NULL,
        note     TEXT NOT NULL
      );
      CREATE TRIGGER historique_questions_sans_modif BEFORE UPDATE ON historique_questions BEGIN SELECT RAISE(ABORT, 'historique des questions en ajout seulement'); END;
      CREATE TRIGGER historique_questions_sans_effacement BEFORE DELETE ON historique_questions BEGIN SELECT RAISE(ABORT, 'historique des questions en ajout seulement'); END;
      CREATE TRIGGER questions_sans_effacement BEFORE DELETE ON questions BEGIN SELECT RAISE(ABORT, 'une question ne s''efface pas : réponds-y'); END;
      CREATE TRIGGER questions_reponse_gardee BEFORE UPDATE ON questions WHEN OLD.etat = 'repondue' BEGIN SELECT RAISE(ABORT, 'question déjà répondue : la réponse ne change plus'); END;
      ALTER TABLE historique ADD COLUMN question TEXT REFERENCES questions(id);
    `);
    db.exec('PRAGMA user_version = 3');
  }
  c0.exec('BEGIN'); T._schemaV1(c0); schemaV2(c0); schemaV3(c0); c0.exec('COMMIT');
  const ins = c0.prepare("INSERT INTO taches (id, projet, titre, demandeur, destinataire, etat, priorite, source, cree, maj, fin) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
  ['envoyee', 'en-cours', 'finie'].forEach((e, i) => ins.run('T-00000' + (i + 1), 'grok-engine', 'Tâche d\'essai ' + i, 'steve', 'alpha', e, 2, 'import', '2026-11-01', '2026-11-01', null));
  c0.prepare("INSERT INTO historique (tache, quand, qui, action, de_etat, a_etat) VALUES ('T-000001','2026-11-01','import','importer',NULL,'envoyee')").run();
  c0.prepare("INSERT INTO questions (id, type, texte, choix, souhait, etat, quand) VALUES ('Q-0001', 'doublon', 'Doublon ?', '[]', '', 'ouverte', '2026-11-01')").run();
  const v0 = c0.prepare('PRAGMA user_version').get().user_version;
  const t0 = c0.prepare('SELECT count(*) n FROM taches').get().n, h0 = c0.prepare('SELECT count(*) n FROM historique').get().n, q0 = c0.prepare('SELECT count(*) n FROM questions').get().n;
  c0.close();
  assert.strictEqual(v0, 3, 'la base d\'essai est en v3');
  process.env.GROK_TACHES_DB = COPIE; process.env.GROK_TACHES_SANS_EXPORT = '1';
  const db = T.ouvrir();
  assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION, 'v' + v0 + ' -> ' + T.VERSION);
  assert.strictEqual(db.prepare('SELECT count(*) n FROM taches').get().n, t0);
  assert.strictEqual(db.prepare('SELECT count(*) n FROM historique WHERE action <> \'adresse\'').get().n, h0);
  assert.strictEqual(T.questions().length, q0);
  assert.deepStrictEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  T.fermer(); delete process.env.GROK_TACHES_SANS_EXPORT; process.env.GROK_TACHES_DB = DB;
});

T.fermer();
try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ }
console.log('test-genie : OK (' + ok + ' cas)');
