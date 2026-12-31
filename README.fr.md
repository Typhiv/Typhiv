# Typhiv

[English](README.md) · **Français** · [Deutsch](README.de.md)

*A free, offline desktop editor for [Typst](https://typst.app) with live PDF preview and Git/GitHub built in.*

**Écrivez vos rapports en Typst, sur votre ordinateur, gratuitement — même sans internet.**

Typhiv est un éditeur pour [Typst](https://typst.app), le langage moderne pour faire de beaux documents
(rapports, travaux de semestre, CV, présentations…). Vous écrivez à gauche, le PDF se met à jour à droite.
Tout reste sur votre ordinateur ; GitHub sert, si vous le voulez, à garder l'historique et à travailler à plusieurs.

![Typhiv : les fichiers et le code à gauche, le PDF à droite](docs/captures/editeur.png)

📖 **[Le guide complet (PDF)](docs/guide/guide-typhiv.pdf)** · [English guide (PDF)](docs/guide/typhiv-guide-en.pdf) · [Handbuch auf Deutsch (PDF)](docs/guide/typhiv-handbuch-de.pdf) · 🎬 [Vidéo de présentation (10 min, 195 Mo)](https://github.com/Typhiv/Typhiv/releases/download/v0.6.2/typhiv-demo-10min.mp4)

> **Typhiv n'est plus en bêta.** Il est utilisé au quotidien sous Windows et déjà bien testé : plus de 2 000 vérifications automatiques,
> et de vrais essais dans l'application. Il a aussi été essayé sous Linux (Ubuntu) et sur Mac (puce Apple) par des utilisateurs du forum Typst (voir plus bas).

---

## Pourquoi Typhiv ?

| | Typhiv | Éditeur web de Typst |
|---|---|---|
| Prix | Gratuit, sans limite | Gratuit avec limites, options payantes |
| Sans internet | ✔ Tout fonctionne | ✘ |
| Où sont vos fichiers | Dans un dossier normal de votre ordinateur | Sur leurs serveurs |
| Travailler à plusieurs | Par GitHub (chacun à son tour, versions) | En direct, en même temps |
| Langue de l'interface | Français, anglais, allemand | Anglais |

Si vous avez besoin d'écrire **à plusieurs en même temps sur la même page**, l'éditeur web de Typst reste plus adapté.
Typhiv est fait pour travailler **seul ou chacun sur sa partie**, sans dépendre d'internet.

## Ce que vous pouvez faire

- **Voir le PDF en direct** pendant que vous écrivez, presque à chaque lettre pour un document court ; un clic sur le PDF vous amène au code, et l'aperçu suit votre curseur.
- **Comprendre et corriger les erreurs** : elles sont expliquées en français et soulignées dans le code. Les plus courantes
  (parenthèse oubliée, nom mal écrit, image introuvable, reste de LaTeX…) se corrigent **en un clic 🔧, sans internet**.
- **S'y retrouver dans ses fichiers** : dossiers et icônes par type, case « Filtrer… », étiquette **MAIN** sur le fichier principal.
  Un fichier supprimé va dans la corbeille de l'ordinateur, et le bouton « Corbeille » du projet le remet à sa place.
- **Retrouver ses projets d'un coup d'œil** : l'accueil les montre en couvertures, avec leur vraie première page.
  Un double-clic sur un fichier `.typ` l'ouvre dans Typhiv.
- **Présenter en plein écran** (F5) : les pages sont préparées à l'avance pour tourner vite.
- **Corriger l'orthographe** en français, anglais et allemand, avec votre dictionnaire personnel.
- **Partir d'un modèle** : rapport, travail de semestre, rapport de laboratoire, CV, compte rendu, présentation, lettre
  (inclus, sans internet), ou un des modèles officiels de Typst (avec aperçu de la première page).
- **Mettre en forme sans connaître Typst** : panneau « Mise en forme » (gras, titres, listes, tableau, image…),
  coller une image directement, morceaux de code tout prêts.
- **Gérer la bibliographie** (BibTeX, DOI, Zotero), choisir le style des citations avec un aperçu, tenir un glossaire et ses acronymes, et les renvois (`@figure`, `@chapitre`).
- **Vérifier avant de rendre** : le bouton « ✓ Prêt ? » liste les erreurs, les choses à faire oubliées,
  les passages surlignés, les figures sans légende et les traductions vides.
- **Exporter** en PDF, PNG ou SVG, ou tout le projet en archive zip.
- **Garder l'historique et collaborer** avec GitHub : versions, retour en arrière, conflits expliqués pas à pas.
  En **mode simple**, Typhiv enregistre et envoie votre travail tout seul. Un fichier trop gros pour GitHub (plus de 100 Mo)
  est laissé de côté au lieu de bloquer l'envoi.
- **Écrire plus vite** : l'éditeur propose les commandes de Typst, mais aussi **vos propres fonctions** (`#let …`)
  avec leurs paramètres, dès les premières lettres.
- **Travailler à plusieurs sans se marcher dessus** : « ✋ je travaille dessus » réserve un fichier, et vos collègues
  le voient ; une notification signale une nouvelle version ou une réservation, et disparaît une fois synchronisé.
  Les étiquettes (« version rendue », « relu par le prof »…) sont partagées tout de suite.
- **S'organiser en équipe** : la page « Équipes » montre les membres, les sous-équipes et leurs projets, avec des rappels,
  des discussions, des modèles et des fichiers communs (logo, bibliographie…). Un rappel ou une relecture se confie à
  quelqu'un, et chaque projet a son étiquette (à écrire, brouillon, à relire, fini), visible sur sa couverture. Les invitations reçues s'affichent dans les notifications 🔔.
- **Pas de mauvaise surprise** : Typhiv demande confirmation avant d'enregistrer ou d'envoyer une version
  dont le document ne compile pas.

### En images

**La page « Équipes »** : les sous-équipes, les membres, les projets, les modèles et les rappels.

![La page « Équipes » : l'organigramme à gauche, les membres, projets et rappels à droite](docs/captures/equipe.png)

| « ✓ Prêt ? » : ce qu'on oublie avant de rendre | L'historique des versions |
|:---:|:---:|
| <img src="docs/captures/pret.png" width="520" alt="Fenêtre « Prêt à rendre ? » : choses à faire, passages surlignés et figures sans légende"> | <img src="docs/captures/git.png" width="240" alt="Panneau Git : synchroniser, récupérer, envoyer, et la liste des versions"> |

## L'assistant IA (facultatif)

Désactivé au départ : rien n'est envoyé tant que vous ne l'activez pas dans les Réglages.

![Une correction proposée dans le code : l'ancienne ligne en rouge, la nouvelle en vert, avec « Accepter » et « Refuser »](docs/captures/ia.png)

- **Il cherche avant de répondre** : il travaille par étapes, que vous voyez défiler. Il fouille le projet, lit la documentation de Typst,
  regarde une page du document si besoin, puis répond **dans le style de votre document** (titres, figures, ton).
- **Vous choisissez ce qu'il lit** : le fichier ouvert, vos onglets, tout le projet ou les fichiers que vous cochez.
  Vous pouvez aussi lui joindre un PDF ou une image.
- **Il propose, vous décidez** : chaque modification s'affiche (lignes retirées en rouge, ajoutées en vert) avec sa raison ; vous l'acceptez
  ou la refusez, une par une ou toutes d'un coup, et vous pouvez annuler ensuite. Il peut modifier **plusieurs fichiers en une seule réponse**.
- **Ses modifications sont essayées d'abord** : si le document ne compile plus avec elles, Typhiv vous prévient avant de les accepter.
- **Vous gardez la main** : « ■ Arrêter » coupe une réponse ; un mode 🐞 « Débogage Typst » est spécialisé dans les erreurs.
- **Un clic sur une proposition** ouvre le fichier à l'endroit concerné.
- **Il ne vous fait pas croire n'importe quoi** : si une proposition vise un passage qui n'existe pas dans votre fichier,
  Typhiv le signale tout de suite, et un bouton lui demande de la refaire.
- **Vos consignes** : le fichier `settings/consignes-ia.md` (créé en un clic) sert à ajouter vos règles,
  par exemple « imite le style du chapitre 1 » ou « écris au passé simple ». Il est partagé avec vos collègues ;
  vous pouvez le déplacer ou le renommer, l'IA le retrouve partout.
- **Au choix** : plusieurs services avec une offre gratuite (Gemini, Groq, OpenRouter, NVIDIA), Claude,
  ou une IA **sur votre ordinateur** (Ollama, LM Studio) — dans ce cas, rien ne quitte votre ordinateur.
- Les clés d'accès sont gardées dans le coffre sécurisé de Windows (ou de votre système), jamais dans vos projets.

> L'assistant est récent et encore peu essayé avec chacun de ces services. Relisez toujours ce qu'il propose.

## Comment commencer

1. **Téléchargez** l'installateur de la dernière version :
   [page des versions](https://github.com/Typhiv/Typhiv/releases/latest)
   — sous Windows, le fichier qui finit par `-setup.exe`.
2. **Installez-le.** Windows peut afficher « Windows a protégé votre ordinateur » : l'application n'est pas encore
   signée par un certificat payant. Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**.
3. **Créez un projet** : sur la page d'accueil, « Nouveau projet », choisissez un modèle et un dossier.
4. **Écrivez** dans le code à gauche ; le PDF se met à jour à droite. Appuyez sur **F1** à tout moment pour l'aide.
5. **Exportez** votre PDF avec le bouton « ⬇ Exporter ».

Facultatif : connectez-vous à **GitHub** (panneau Partage) pour sauvegarder vos versions en ligne et inviter des camarades.
Typhiv copie le code de connexion pour vous : il suffit de le coller sur la page GitHub.
Rien d'autre à installer : Typst et Git sont inclus dans Typhiv.

![La page d'accueil : nouveau projet, équipes, projets épinglés et récents, modèles](docs/captures/accueil.png)

Au premier lancement, une courte visite guidée montre où se trouve chaque chose.

## Raccourcis utiles

| Touches | Action |
|---|---|
| Ctrl+S | Enregistrer et compiler |
| Ctrl+K | Palette : toutes les commandes |
| Ctrl+P | Ouvrir un fichier, un titre ou une étiquette |
| Ctrl+B / Ctrl+I | Gras / italique |
| F12 | Aller à l'origine d'une étiquette, d'une fonction ou d'un fichier |
| Ctrl+J | Montrer dans le PDF l'endroit du curseur |
| Deux doigts / Ctrl + molette | Zoomer le PDF ou le code (Ctrl+0 : taille normale du code) |
| F5 | Présentation plein écran |
| F1 | Aide |

## Vos données

- Vos documents restent dans **vos dossiers**, sur votre ordinateur. Typhiv n'a **aucun compte** et n'envoie
  **aucune statistique**.
- Internet n'est utilisé que si vous le demandez : GitHub, modèles officiels de Typst, paquets Typst,
  vérification de grammaire en ligne (désactivée au départ), assistant IA (désactivé au départ).
- La connexion GitHub et les clés d'IA sont gardées dans le coffre sécurisé de votre système, jamais dans vos projets.
- Si vous activez l'assistant IA, les textes que vous l'autorisez à lire, les fichiers que vous lui joignez et parfois l'image d'une page
  de votre document sont envoyés au service d'IA que **vous** choisissez, selon ses propres règles. Avec Ollama ou LM Studio, rien ne quitte votre ordinateur.

Le détail : [page Confidentialité](docs/confidentialite.md) ([English](docs/confidentialite.md#english), [Deutsch](docs/confidentialite.md#deutsch)).

## Systèmes

- **Windows 10 et 11** : utilisé au quotidien.
- **Linux** : essayé par un utilisateur sous Ubuntu 25.10 (AppImage), présentation en plein écran comprise.
- **macOS** : un utilisateur a confirmé que l'application s'ouvre sur un Mac récent (puce Apple). L'application n'est pas enregistrée chez Apple : macOS demande une confirmation la première fois.

Linux et macOS comptent moins d'utilisateurs que Windows : si quelque chose cloche, dites-le-nous.

Les mises à jour sont proposées dans l'application dès qu'une nouvelle version est publiée.

## Un problème ? Une idée ?

Ouvrez une demande dans l'onglet [Issues](https://github.com/Typhiv/Typhiv/issues) :
dites ce que vous faisiez, ce qui s'est passé, et joignez si possible une capture d'écran.
Pour un plantage, Réglages → « Afficher le journal d'erreurs » ouvre un fichier à joindre
(les mots de passe et jetons y sont masqués).

## Pour les développeurs

Pour reprendre ou comprendre le projet : [AGENTS.md](AGENTS.md), puis [le plan de Typhiv](docs/ARCHITECTURE.md) (en anglais). Comment compiler et modifier Typhiv : voir [DEVELOPPEMENT.md](DEVELOPPEMENT.md)
(Tauri 2, Rust, React / TypeScript, Typst 0.15 embarqué).
Code et images repris d'autres projets : [docs/licences-tierces.md](docs/licences-tierces.md).

## Licence

Typhiv est un logiciel libre, sous licence [MIT](LICENSE). Typhiv s'appelait « Typhive » jusqu'à la version 0.3.9.

Typhiv est un projet indépendant : il n'est ni fait, ni approuvé par l'équipe de Typst.
*Typhiv is an independent project, not affiliated with or endorsed by the Typst team.*
