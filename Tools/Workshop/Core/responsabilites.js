// Le rôle principal reste dans bots. Les mandats supplémentaires sont explicites,
// jamais déduits du demandeur, de la semence projects ou du nom de l'assistant.
'use strict';
const { PALIER, TACHE, sqlIn } = require('./etats');
const I = () => require('./taches')._interne;
const G = () => require('./genie');

function assurer(db, transaction) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='mandats_production'").get()) return;
  transaction(db, () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS charges_associees (
        projet TEXT PRIMARY KEY REFERENCES projects(cle), bot TEXT NOT NULL REFERENCES bots(nom)
      );
      CREATE VIEW IF NOT EXISTS mandats_production AS
        SELECT substr(role,8) projet, nom bot FROM bots WHERE role LIKE 'charge:%'
        UNION ALL SELECT projet,bot FROM charges_associees;
      CREATE TABLE IF NOT EXISTS releves (
        id INTEGER PRIMARY KEY, projet TEXT NOT NULL, ancien TEXT, nouveau TEXT NOT NULL,
        qui TEXT NOT NULL, quand TEXT NOT NULL, depuis TEXT NOT NULL, reception TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS receptions_releve (
        projet TEXT NOT NULL, bot TEXT NOT NULL, ancien TEXT, version TEXT NOT NULL,
        quand TEXT NOT NULL, PRIMARY KEY(projet,bot)
      );
      CREATE TABLE IF NOT EXISTS demandes_rattachement (
        id INTEGER PRIMARY KEY, projet TEXT NOT NULL, titulaire TEXT, cree TEXT NOT NULL,
        assistant TEXT, bail INTEGER DEFAULT 0, annonce TEXT, resolue TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS rattachement_ouvert ON demandes_rattachement(projet) WHERE resolue IS NULL;
      CREATE TRIGGER IF NOT EXISTS charge_associee_valide BEFORE INSERT ON charges_associees
        WHEN EXISTS (SELECT 1 FROM mandats_production WHERE projet=NEW.projet)
          OR NOT EXISTS (SELECT 1 FROM bots WHERE nom=NEW.bot AND role LIKE 'charge:%')
        BEGIN SELECT RAISE(ABORT, 'Mandat déjà tenu ou chargé inconnu'); END;
      CREATE TRIGGER IF NOT EXISTS charge_associee_stable BEFORE UPDATE ON charges_associees
        BEGIN SELECT RAISE(ABORT, 'Utiliser genie.js releve'); END;
      CREATE TRIGGER IF NOT EXISTS charge_associee_garde BEFORE UPDATE OF role ON bots
        WHEN NEW.role IS NOT OLD.role AND coalesce(NEW.role,'') NOT LIKE 'charge:%'
          AND EXISTS (SELECT 1 FROM charges_associees WHERE bot=OLD.nom)
        BEGIN SELECT RAISE(ABORT, 'Autres productions rattachées. Utiliser genie.js releve'); END;
    `);
    // Remplace les deux gardes historiques ensemble, sans réécrire les inscriptions.
    for (const [suffixe, evenement] of [['creation','INSERT'], ['modification','UPDATE OF palier, role, actif']]) {
      db.exec(`DROP TRIGGER IF EXISTS bots_charge_${suffixe};
        CREATE TRIGGER bots_charge_${suffixe} BEFORE ${evenement} ON bots
        WHEN (NEW.palier='charge' AND NEW.role IS NOT '${PALIER.ASSISTANT}' AND NOT EXISTS (
          SELECT 1 FROM projects WHERE NEW.role='charge:'||cle
        )) OR (NEW.palier<>'charge' AND (NEW.role LIKE 'charge:%' OR NEW.role='${PALIER.ASSISTANT}'))
          OR EXISTS (SELECT 1 FROM charges_associees WHERE NEW.role='charge:'||projet)
        BEGIN SELECT RAISE(ABORT, 'Chargé sans projet valide ou projet déjà rattaché. Utiliser genie.js bot <nom> --role charge:<cle-du-projet>'); END;`);
    }
  });
}

function nomAssistant() {
  return I().botCle(require('./chemins').reglage('assistantPersonnel','assistant'));
}
const champs = 'b.nom,b.actif,b.palier,b.role,b.cree,b.modifie,b.execution,b.webhook';
function inscrit(db, nom) {
  return db.prepare('SELECT '+champs+' FROM bots b WHERE b.nom=?').get(nom);
}
function assistant(db) { return inscrit(db, nomAssistant()); }
function titulaire(db, projet) {
  // Recherche indexée sur le chemin de réservation de chaque passe.
  return db.prepare(`SELECT ${champs} FROM bots b WHERE b.role=?
    UNION ALL SELECT ${champs} FROM charges_associees m JOIN bots b ON b.nom=m.bot WHERE m.projet=?`)
    .get('charge:'+projet,projet);
}
// Disponibilité structurelle uniquement. Une passe en cours ou une pause ne change pas de responsable.
function joignable(b) {
  if (!b?.actif || b.execution!=='webhook' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(b.webhook || b.nom)) return false;
  const w = G().lireWebhook(b.nom,undefined,b.webhook || b.nom);
  return !!w.url && w.equipe !== false;
}
function chargeDe(db, projet) {
  const b = titulaire(db,projet);
  if (joignable(b)) return b.nom;
  const a = assistant(db);
  return joignable(a) ? a.nom : null;
}
function adresses(db) {
  const m = new Map();
  for (const b of db.prepare('SELECT m.projet,'+champs+' FROM mandats_production m JOIN bots b ON b.nom=m.bot ORDER BY b.nom,m.projet').all())
    m.set(b.projet,b);
  return m;
}
function depuis(db, projet, b) {
  return db.prepare('SELECT depuis FROM releves WHERE projet=? AND nouveau=? ORDER BY id DESC LIMIT 1').get(projet,b.nom)?.depuis ?? b.cree;
}

// Le rappel de secours et la demande partent ensemble. La demande dure toute
// la vacance, indépendamment du nombre de dossiers et des baux de revue.
function rappels(db, aSec) {
  const a = assistant(db), secours = joignable(a) ? a.nom : null;
  const travail = new Set(db.prepare(`SELECT DISTINCT projet FROM taches WHERE etat IN ${sqlIn(TACHE.VIVANTS)}
    AND (id NOT IN (SELECT dossier FROM supervisions) OR etat='finie')`).all().map(t=>t.projet));
  const demandes = new Map(db.prepare('SELECT * FROM demandes_rattachement WHERE resolue IS NULL').all().map(d=>[d.projet,d]));
  const liste = [];
  for (const [projet,b] of adresses(db)) {
    if (!joignable(b)) continue;
    liste.push({bot:b.nom,projet,depuis:depuis(db,projet,b)});
    travail.delete(projet);
    if (!aSec && demandes.has(projet))
      db.prepare('UPDATE demandes_rattachement SET resolue=? WHERE id=?').run(I().maintenant(),demandes.get(projet).id);
  }
  for (const projet of travail) {
    let d = demandes.get(projet);
    if (!d && !aSec) d = I().enTransaction(db, () => {
      const b = titulaire(db,projet);
      if (joignable(b)) return;
      db.prepare('INSERT OR IGNORE INTO demandes_rattachement(projet,titulaire,cree,assistant) VALUES (?,?,?,?)')
        .run(projet,b?.nom || null,I().maintenant(),nomAssistant());
      return db.prepare('SELECT * FROM demandes_rattachement WHERE projet=? AND resolue IS NULL').get(projet);
    });
    if (!secours || (!d && !aSec)) continue;
    const demande = !d || (!d.annonce && d.bail<=Date.now());
    liste.push({bot:secours,projet,depuis:a.cree,secours:true,demande,demandeId:d?.id,titulaire:titulaire(db,projet)?.nom || null});
  }
  for (const incident of incidents(db)) {
    const {bot,projet}=incident;
    let c=liste.find(x=>x.bot===bot && x.projet===projet);
    if (!c) {
      c={bot,projet,assistance:true};
      liste.push(c);
    }
    (c.incidents ||= []).push(incident);
  }
  return liste;
}
// Only automatic interruptions of the current dossier AND the current parent
// block qualify. One attempt per tier, even across restarts or HTTP failures.
function incidents(db) {
  const rows=db.prepare(`SELECT d.projet,d.id dossier,h.tache originale,x.id coupure,r.quand,r.bot premier
    FROM supervisions s JOIN historique h ON h.id=s.evenement
    JOIN taches t ON t.id=h.tache JOIN taches d ON d.id=s.dossier
    JOIN historique x ON x.tache=d.id AND x.a_etat='bloquee'
    LEFT JOIN rappels_supervision r ON r.coupure=x.id AND r.palier='charge'
    WHERE d.etat='bloquee' AND t.etat='bloquee' AND x.action IN ('processus-interrompu','bail-expire')
    AND x.de_etat<>x.a_etat
    AND NOT EXISTS (SELECT 1 FROM historique z WHERE z.tache=d.id AND z.id>x.id AND z.de_etat<>z.a_etat)
    AND NOT EXISTS (SELECT 1 FROM historique z WHERE z.tache=t.id AND z.id>h.id AND z.de_etat<>z.a_etat)
    AND NOT EXISTS (SELECT 1 FROM rappels_supervision z WHERE z.coupure=x.id AND z.palier='assistant')`).all();
  const result=[];
  for (const row of rows) {
    const lead=titulaire(db,row.projet), a=assistant(db);
    const charge=joignable(lead) && lead.nom!==a?.nom;
    if (charge && row.premier && Date.now()-row.quand<30*60000) continue;
    const premier=charge && !row.premier;
    const bot=premier ? lead.nom : joignable(a) && a.nom;
    if (bot && bot!==row.premier && bot!=='proprietaire')
      result.push({...row,bot,palier:premier?'charge':'assistant'});
  }
  return result;
}
function reserverIncidents(db,c) {
  return I().enTransaction(db,()=>{
    const insert=db.prepare('INSERT OR IGNORE INTO rappels_supervision(coupure,palier,bot,quand) VALUES (?,?,?,?)');
    return incidents(db).filter(i=>i.bot===c.bot && i.projet===c.projet &&
      c.incidents.some(x=>x.coupure===i.coupure) && insert.run(i.coupure,i.palier,i.bot,Date.now()).changes);
  });
}
function reserverDemande(db,c) {
  return I().enTransaction(db,()=>{
    if (joignable(titulaire(db,c.projet)) || chargeDe(db,c.projet)!==c.bot) return false;
    const now = Date.now();
    return db.prepare(`UPDATE demandes_rattachement SET assistant=?,bail=?
      WHERE id=? AND annonce IS NULL AND resolue IS NULL AND bail<=?`).run(c.bot,now+60000,c.demandeId,now).changes===1;
  });
}
function noterDemande(db,c) {
  db.prepare('UPDATE demandes_rattachement SET annonce=? WHERE id=? AND assistant=? AND annonce IS NULL')
    .run(I().maintenant(),c.demandeId,c.bot);
}

function candidat(db, projet, nom) {
  const b = inscrit(db,nom);
  if (!joignable(b)) throw I().refus('Relève refusée. '+nom+' doit être inscrit, actif et joignable par webhook dans l’équipe.');
  if (b.role && !b.role.startsWith('charge:') && b.role!=='releve:'+projet && !(b.role===PALIER.ASSISTANT && nom===nomAssistant()))
    throw I().refus('Rôle incompatible avec cette relève.');
  return b;
}
function cle(db, projet) {
  if (!projet || require('./projets').resoudre(db,projet)!==projet) throw I().usage('Clé canonique du projet requise.');
  return projet;
}
// Le candidat confirme depuis son propre Workshop. Un simple HTTP 200 ne le fait pas.
// Version du fichier et de l'inscription uniquement, jamais l'adresse ou les clés.
function version(b) {
  return JSON.stringify([b.modifie, G().versionWebhook(b)]);
}
function reception(projet, qui) {
  const db = I().ouvrir(), bot = I().botCle(qui);
  return I().enTransaction(db, () => {
    const ancien = titulaire(db,cle(db,projet))?.nom || null;
    const b = candidat(db,projet,bot), quand = I().maintenant();
    if (ancien===bot) throw I().refus('Déjà titulaire.');
    db.prepare('INSERT OR REPLACE INTO receptions_releve(projet,bot,ancien,version,quand) VALUES (?,?,?,?,?)')
      .run(projet,bot,ancien,version(b),quand);
    return {projet,bot,ancien,quand};
  });
}
function releve(projet, options) {
  const db = I().ouvrir(), {botCle, refus, PROPRIETAIRE, enTransaction, maintenant} = I();
  const de = botCle(options.de), vers = botCle(options.vers), qui = botCle(options.qui);
  if (!de || !vers || !qui || de===vers) throw I().usage('releve <projet> --de <titulaire|aucun> --vers <bot> --qui <acteur> [--a-sec]');
  return enTransaction(db, () => {
    const ancien = titulaire(db,cle(db,projet)), a = assistant(db);
    const actuel = ancien?.nom || null, role = 'charge:'+projet;
    if (!PROPRIETAIRE.includes(qui) && !(qui===actuel && joignable(ancien)) &&
        !(qui===a?.nom && joignable(a) && !joignable(ancien))) throw refus('Seul le propriétaire, le titulaire ou l’assistant en secours peut effectuer cette relève.');
    if ((actuel || 'aucun')!==de) throw refus('Titulaire modifié. Attendu '+de+', trouvé '+(actuel || 'aucun')+'.');
    const b = candidat(db,projet,vers);
    if (ancien && ancien.nom===a?.nom && !joignable(a)) throw refus('Assistant personnel injoignable.');
    if (ancien && ((ancien.webhook || ancien.nom)===(b.webhook || b.nom) ||
        (joignable(ancien) && G().versionWebhook(ancien)===G().versionWebhook(b))))
      throw refus('Les deux inscriptions partagent le même webhook.');
    const preuve = db.prepare('SELECT * FROM receptions_releve WHERE projet=? AND bot=? AND ancien IS ?').get(projet,vers,actuel);
    if (!preuve || preuve.version!==version(b)) throw refus('Réception à confirmer par '+vers+' pour ce projet et cette connexion (genie.js reception).');
    const quand = maintenant(), debut = ancien ? depuis(db,projet,ancien) : '';
    const ouverts = db.prepare(`SELECT id FROM taches WHERE projet=? AND etat IN ${sqlIn(TACHE.VIVANTS)} ORDER BY n`).all(projet).map(t=>t.id);
    const resultat = {projet,de,vers,qui,ouverts,reception:preuve.quand,simulation:!!options['a-sec']};
    const autre = ancien?.role===role && db.prepare('SELECT projet FROM charges_associees WHERE bot=? ORDER BY projet LIMIT 1').get(actuel);
    const retirerDuPool = ancien?.role===role && !autre && actuel!==a?.nom;
    if (retirerDuPool && db.prepare('SELECT 1 FROM bots WHERE role=? AND nom<>?').get('releve:'+projet,vers))
      throw refus('Un autre candidat est déjà en attente pour cette production.');
    if (resultat.simulation) return resultat;
    const affecter = (nom, palier, role) => db.prepare('UPDATE bots SET palier=?,role=?,modifie=? WHERE nom=?').run(palier,role,quand,nom);
    const retirer = p => db.prepare('DELETE FROM charges_associees WHERE projet=?').run(p);
    if (ancien?.role===role) {
      if (autre) {
        retirer(autre.projet);
        affecter(actuel,'charge','charge:'+autre.projet);
      } else if (actuel===a?.nom) affecter(actuel,'charge',PALIER.ASSISTANT);
      else {
        // Le sortant reste hors du pool, même si son webhook revient.
        if (b.role==='releve:'+projet) affecter(vers,'ouvrier',null);
        affecter(actuel,'ouvrier','releve:'+projet);
      }
    } else if (ancien) retirer(projet);
    if (b.role?.startsWith('charge:')) db.prepare('INSERT INTO charges_associees(projet,bot) VALUES (?,?)').run(projet,vers);
    else affecter(vers,'charge',role);
    // Une passe déjà prise reste à son auteur. Les anciennes supervisions suivaient
    // le rôle du chargé par accident. Le registre, jamais le titre, les identifie.
    db.prepare(`UPDATE taches SET role=? WHERE role=? AND etat IN ${sqlIn(TACHE.VIVANTS)}
      AND id IN (SELECT dossier FROM supervisions)`).run(PALIER.ASSISTANT,role);
    db.prepare('INSERT INTO releves(projet,ancien,nouveau,qui,quand,depuis,reception) VALUES (?,?,?,?,?,?,?)')
      .run(projet,actuel,vers,qui,quand,debut,preuve.quand);
    db.prepare('DELETE FROM receptions_releve WHERE projet=?').run(projet);
    db.prepare('UPDATE demandes_rattachement SET resolue=? WHERE projet=? AND resolue IS NULL').run(quand,projet);
    if (titulaire(db,projet)?.nom!==vers || !joignable(inscrit(db,vers)) || version(b)!==preuve.version ||
        (actuel && actuel===a?.nom && !joignable(assistant(db)))) throw refus('Échec de vérification de la relève.');
    return resultat;
  });
}

module.exports = { assurer, nomAssistant, assistant, titulaire, joignable, chargeDe, adresses, rappels, reserverIncidents, reserverDemande, noterDemande, reception, releve };
