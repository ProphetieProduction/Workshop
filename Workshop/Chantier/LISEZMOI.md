# Accueil de SoulForge

Dans le Workshop, ouvrir **SoulForge** puis choisir un dossier dans **Wannabe**. La fiche et les onglets gardent le même personnage. Le lien historique `/m/chantier/` dessert aussi cette vue. Les outils ouverts séparément restent autonomes.

Le dossier `Catalog/Characters/Wannabe/<nom>` identifie le brouillon. Le Classeur donne la voix et la composition quand le lien est établi. Le sélecteur de corps est un aperçu pour les vêtements et les mouvements. Le navigateur garde la sélection et les essais de vêtements localement. La croix ferme la fiche et oublie le personnage courant.

## Conception initiale

La porte d'entrée des personnages (Steve, 10 déc. 2026) : **tout ce qui ressemble à un personnage** dans le Catalogue
(un dossier de `Catalog/Characters/{Humains,Races,Robots,Animaux}`, ou une fiche du Classeur sans dossier), ce qu'il a
déjà et ce qui lui manque. Module du Workshop, servi sous `/m/chantier/` (tuile « Chantier des personnages » de la zone
Outils).

## L'idée

Un parcours, jamais forcé. Chaque outil reste indépendant (un métier chacun) ; le chantier montre où en est chaque
personnage et ouvre le bon outil **sur ce personnage**. Pour chaque morceau, deux gestes :

- **Choisir** dans ce qui existe au Catalogue (le dossier SoulForge et ses rayons : cheveux, vêtements, voix, animations) ;
- **Créer** dans l'outil du métier quand rien ne fait : Catalogue (références), SoulForge (corps, visage, cheveux),
  Crazy Threads (vêtements), Voice Forge (voix), Perfect Motion (animations). Ce qu'il crée revient au Catalogue.

On peut aussi entrer par n'importe quel outil directement : le chantier n'est qu'une vue.

## Ce qu'il lit (une source par fait)

- Dossier de l'article : images de référence (hors `Essais/`), essais MetaHuman (`Essais/*/…/MHC_*.uasset`),
  `fiche.json` (`statut`, `version_retenue`).
- Classeur, table `composition` (`noyau/composition.js`) : cheveux, voix, vêtements, animations.

Il n'écrit que `fiche.json` quand Steve clique **Je le valide** (`statut: retenu`, `version_retenue` = dernier essai
MetaHuman) ou **Remettre au chantier** (`a-valider`).

## Liens vers les outils

`window.top.WORKSHOP_OUVRIR(outil, '#perso=<id>')` (l'outil s'ouvre dans le Workshop, sur le personnage) ; seule, la page
y va directement (`/m/<outil>/#perso=<id>`). SoulForge lit déjà `#perso=` ; Crazy Threads, Voice Forge et Perfect Motion
s'ouvrent, mais ne savent pas encore pour qui ils travaillent (prochaine étape).

Test : `node Workshop/Chantier/test-module.js`.
