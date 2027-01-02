# Rattacher une production et passer le relais

Depuis la racine de Grok Engine, cet essai utilise SQLite, les commandes réelles et des webhooks simulés dans un dossier temporaire.

```powershell
node Tools/Workshop/Core/test-releve.js
```

## Vérifier la situation

Remplacer les paramètres entre chevrons par les identifiants du registre local.

```text
node Tools/Workshop/Core/taches.js projet voir <projet> --json
node Tools/Workshop/Core/genie.js tour --a-sec --json
```

**charge** donne le titulaire inscrit, **joignable** indique si son inscription est active et si Genie sait lire son webhook d’équipe. **revue** désigne le destinataire des validations. Ce contrôle local ne prouve pas qu’un bot répond sur le réseau. Une passe occupée ou une pause ne retire aucun mandat.

Un projet peut rester vide. Les tâches peuvent être saisies avant le rattachement. Sans titulaire joignable, les nouvelles distributions attendent, y compris les urgences. Les passes déjà prises gardent leur détenteur. L’horloge conserve une demande de rattachement par production en attente. Elle la joint au rappel de l’assistant configuré par `assistantPersonnel` dès que le rythme et sa disponibilité le permettent. Un échec de transport laisse la même demande à réessayer. Un autre dossier ne crée pas une deuxième demande. Si l’assistant est lui-même absent, les dossiers et les jugements attendent en base.

## Passer le relais

Le rôle `releve:<projet>` garde le successeur hors du groupe des ouvriers pendant la transition. Il faut une inscription active dans l’équipe, un rôle compatible et un webhook valide.

```text
node Tools/Workshop/Core/genie.js bot <successeur> --role releve:<projet> --actif oui
```

Le successeur confirme lui-même la réception. Cette confirmation lie le projet, le titulaire et la connexion du successeur. Une réponse HTTP seule ne suffit pas. Un changement d’inscription ou de connexion exige une nouvelle confirmation.

```text
node Tools/Workshop/Core/genie.js reception <projet> --qui <successeur>
```

Le titulaire sortant ou le propriétaire simule la relève avec sa propre identité. Après vérification des dossiers ouverts, retirer `--a-sec` pour appliquer.

```text
node Tools/Workshop/Core/genie.js releve <projet> --de <titulaire> --vers <successeur> --qui <acteur> --a-sec --json
```

Le nouveau titulaire reçoit les revues, y compris celle de la passe déjà ouverte du sortant. Le rôle d’assistant reste indépendant. L’historique de la tâche est disponible avec `node Tools/Workshop/Core/taches.js voir <id>`.

Le changement de titulaire, les anciennes adresses de supervision, le journal et la consommation de la confirmation partagent une transaction SQLite. En cas d’échec, lire le diagnostic et vérifier le titulaire avant de réessayer. Les revues en attente redeviennent immédiatement éligibles pour un nouveau destinataire. Les annonces déjà faites restent dans l’historique. Une répétition avec un ancien titulaire périmé est refusée. Un sortant sans autre mandat et sans fonction d’assistant reste en réserve de relève, hors du pool des ouvriers.

Pour rétablir le titulaire précédent, lui faire confirmer la réception, inverser `--de` et `--vers` et refaire la simulation puis la relève sous l’identité du titulaire ou du propriétaire. Si le titulaire est devenu injoignable, le propriétaire ou l’assistant de secours peut lancer la relève.

## Confier plusieurs productions au même chargé

Conserver le rôle du chargé déjà en place. Après confirmation du mandat, le chargé exécute `genie.js reception` pour la production supplémentaire. L’assistant peut ensuite rattacher une production sans titulaire joignable.

Employer `--de aucun` seulement si le projet n’a aucune inscription. Pour appliquer, retirer `--a-sec`. Le rôle de tâche reste `charge:<projet>`. Quand le demandeur tient plusieurs mandats, préciser le projet ou le parent à la création. Les demandes ambiguës restent à classer. Ne pas retirer puis recréer les rôles avec deux commandes `bot`.
