# Typhiv — instructions pour Claude Code

Typhiv est une alternative **locale et gratuite** à l'éditeur web de Typst.
Pile : Tauri 2 + cœur Rust `crates/typhive-core` + React / TypeScript / Tailwind v4 + CodeMirror 6.
Typst 0.15.1 est embarqué. Collaboration par Git / GitHub. Doit fonctionner **hors ligne**.

L'utilisateur parle **français**. Réponds en français, simplement, sans jargon : il ne programme pas.
Dis toujours honnêtement ce qui n'a PAS été testé sur un vrai Windows ou un vrai GitHub.

**Nom** : l'application s'appelle **Typhiv**, sans « e » (elle s'appelait Typhive jusqu'à la 0.3.9 ; dépôt `Typhiv/Typhiv`, organisation GitHub `Typhiv`, depuis le 17 décembre 2026).
Les noms techniques gardent l'ancien nom, car ils retrouvent les données des utilisateurs : `identifier` (`app.typhive.desktop`), trousseau `typhive`, dossiers `.typhive/`,
branche `typhive-claims`, dépôts `typhive-equipe…`, clés `typhive-…` du stockage, variables `TYPHIVE_…`, crate `typhive-core`, `MARK` (git_repair.rs), code de mise à jour du `.msi` (`upgradeCode`).
Ne jamais les « corriger ». L'installateur remplace l'ancien Typhive : `src-tauri/windows/ancien-nom.nsh`. L'application de connexion GitHub est une **OAuth App** (`Ov23li…`), pas une GitHub App (`Iv23…`).

## Règles à ne jamais enfreindre
- Le texte de l'interface est écrit **en français dans le code** ; les traductions anglaise et allemande
  sont dans `src/i18n/en.ts` et `src/i18n/de.ts`, avec **exactement les mêmes clés** (un test le vérifie).
  Toute nouvelle phrase visible = une entrée dans les deux fichiers.
- **Pas de co-édition en direct**, et tout ce qui marche hors ligne doit continuer à marcher.
- L'**assistant IA** (demandé par l'utilisateur) reste **facultatif et désactivé par défaut** : il ne lit que les fichiers texte
  du projet ouvert, ses modifications ne s'appliquent qu'après « Accepter » (une par une ou toutes), et ses clés vont dans
  le trousseau du système (jamais dans le dépôt). Consignes par projet : fichier `consignes-ia.md` à la racine du projet.
  Garder ce module léger, sans nouvelle dépendance. À la demande de l'utilisateur (fonctionnement de DBV), l'IA consulte le projet par étapes :
  plusieurs appels par question (12 au plus), réglable (préférence `aiAgent` ; décochée : un seul appel par question).
- Des tests **réels et sérieux** pour chaque changement (pas de version « vite fait »).
- Ne jamais mettre de clé, jeton ou mot de passe dans le dépôt (`*.key` est ignoré par Git).

## Commandes utiles
- Typage : `npx tsc --noEmit`
- Tests de l'interface : `npx vitest run`
- Construction de l'interface : `npx vite build`
- Tests du cœur Rust : `cargo test -p typhive-core` (pas `--workspace`)
  - un seul filtre de test par appel à `cargo test`
- Vérifier le code Tauri : `cargo check -p typhive` (long à froid, rapide ensuite)
- Compiler l'application pour l'utilisateur (PowerShell) : `npm.cmd run build:fast`
  - ne **jamais** lancer `cargo clean` (la compilation devient très longue)
  - l'installateur sort dans `target\release\bundle\nsis\` (à la racine du projet, pas dans `src-tauri`)
  - cet `.exe` local n'a PAS de mise à jour automatique

## Publier une version (mise à jour automatique)
0. Ajouter les nouveautés de la version (phrases simples, avec leur traduction) en tête de `NEWS` dans `src/lib/whats-new.ts` :
   elles s'affichent une fois dans la fenêtre « Quoi de neuf » après la mise à jour.
1. Pousser le code : `git add -A`, `git commit`, `git push`.
2. Créer une **nouvelle** étiquette `vX.Y.Z` (jamais réutilisée) : `git tag vX.Y.Z` puis `git push origin vX.Y.Z`.
3. GitHub Actions (`.github/workflows/release.yml`) construit Windows, macOS et Linux, signe les mises à jour
   et crée un **brouillon** de release. Il faut cliquer sur **Publish release** pour le publier.
- Le numéro de version de l'application est pris dans l'étiquette.
- Variables / secrets du dépôt : `TYPHIVE_UPDATER_PUBKEY` (variable, contenu complet de `typhive.key.pub`),
  `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (secrets).
- Les tests de la construction GitHub sont non bloquants : un échec s'affiche en rouge mais n'arrête pas la publication.

## Microsoft Store
Paquet MSIX non signé (Microsoft le signe) : `npm.cmd run build:store` sur l'ordinateur, ou fichier « paquet-microsoft-store » en bas de la page de la construction GitHub.
Manifeste et icônes : `src-tauri/windows/store/` (identité donnée par Partner Center : ne jamais la changer) ; script : `scripts/store-msix.mjs` (0.4.0 → 1.4.0.0, le Store refuse un 0 en tête).
Même programme que la version GitHub : `cmd_app::from_store` reconnaît le Store et coupe la mise à jour intégrée. Textes de la fiche : `docs/store/fiche.md` ; confidentialité : `docs/confidentialite.md`
(à tenir à jour si une fonction envoie autre chose). Le Store exige le bouton « Signaler cette réponse » de l'IA et sa déclaration : ne pas l'enlever.

## Pièges connus
- Quand l'utilisateur extrait une archive par-dessus son dossier, les fichiers **supprimés** restent chez lui
  (c'est ainsi que `FocusMode.tsx` a cassé la construction). Quand tu supprimes un fichier, dis-le-lui explicitement.
- Arguments des commandes Tauri : camelCase côté JS, snake_case côté Rust.
- Commandes Tauri rangées par thème dans `src-tauri/src/cmd_*.rs` (`pub`, enregistrées dans `lib.rs` avec le fichier devant :
  `cmd_git::git_status`) ; logique de l'interface dans `src/actions/*.ts` (`src/actions.ts` = sommaire). Voir DEVELOPPEMENT.md.
- Catalogue des modèles officiels (Typst Universe) : format et adresses écrits de mémoire, jamais testés contre le vrai
  réseau ; en cas de souci, voir `crates/typhive-core/src/universe.rs` (`parse_index`, `thumb`, `archive`).
- Espace « Équipe » (organisations GitHub, rappels dans `<équipe>/typhive-equipe/rappels.json`) : jamais testé contre un vrai GitHub ;
  une organisation qui restreint les applications tierces cache ses dépôts privés à Typhiv tant qu'un administrateur ne l'a pas autorisé.
  Sous-équipes (teams GitHub, dépôt `typhive-equipe-<sous-équipe>`) et discussions (issues de ces dépôts) : jamais testées contre un vrai GitHub non plus.
  Page « Équipes » (organigramme, membres, teams fermées) et projets en lecture seule (`src/lib/readonly.ts`) : testés contre un faux serveur, pas contre un vrai GitHub.
  Outils d'administrateur (`org_admin.rs`, autorisation `admin:org`), renommage sur GitHub et choix automatique du compte : testés contre un faux serveur seulement ; déplacement vers un autre disque jamais essayé avec un vrai second disque.
  Modèles d'équipe et de sous-équipe (`team_templates.rs`, dossier `modeles/` du dépôt de l'espace) : testés contre un faux serveur seulement. L'ancienne version (activation, propositions, éditeurs) a été retirée à la demande de l'utilisateur : rester simple.
  Les modèles sont gérés seulement par les administrateurs et, pour une sous-équipe, ses responsables (« maintainer » GitHub, `team_templates::manages`) ; tous les membres les utilisent.
  Vu sur le vrai GitHub (0.3.6, décembre 2026) : créer un dépôt avec `team_id` est refusé à un simple membre ; créer le dépôt, puis `grant_team` (voir `team::ensure_space`).
- Toute nouvelle commande Tauri qui reçoit `rootPath` se range dans `src/lib/readonly.ts` (lecture ou écriture) : un test le vérifie.
- Assistant IA : les modifications mal placées sont rattrapées avant affichage (`correctEdits` dans `src/lib/ai-edits.ts` :
  autre fichier si le passage n'est que là, passage « à peu près » à ≥ 80 % de ressemblance) ; le LaTeX est signalé (`src/lib/latex-check.ts`).
  Équivalents LaTeX → Typst donnés à l'IA : `MATH_LATEX_TO_TYPST` (ai.rs), chacun compilé par un test.
  Règle de l'utilisateur : **toute proposition montrée doit compiler**. `onlyCompiling` / `makeTrial` (`src/lib/ai-check.ts`, `Engine::check`, n'abîme pas
  l'aperçu) : sinon l'IA la refait (1 fois pour une demande courte, 3 sinon), puis elle est retirée (`dropped`, affiché avec l'erreur). Ne jamais afficher « ça compile » sans preuve
  (fichier non utilisé par le document, ou erreur déjà là : `false` = pas vérifiable).
  Guide « comment coder en Typst » : `typst_guide.rs` (pièges joints à chaque question, chapitres par l'outil `typst_guide`) ; chaque exemple est compilé par un test. Pièces jointes (PDF, images,
  choisies par l'utilisateur, hors du projet) redonnées avec chaque nouvelle question de la discussion, sauf demande courte sur un texte (`load_attachments`, `toSend`, `earlierFiles` : sans elles, l'IA cherchait 8 min un PDF « déjà lu ») : formats Gemini /
  Claude / OpenAI / Ollama écrits d'après la documentation, jamais essayés contre les vrais services. Modèle léger automatique : `pickModel`.
  Mode débogage 🐞 : `DEBUG_CASES` (ai.rs), chaque erreur et sa correction sont compilées par un test. « Arrêter » : `requestId` + `ai_stop`
  (ferme la connexion ; le service peut quand même compter les jetons déjà utilisés). Fichiers lus au choix : `Scope` (ai.ts), `only_listed` (ai.rs).
  Annuler une modification acceptée : `src/lib/ai-undo.ts` (ne touche à rien si l'endroit n'est pas certain).
- IA, demande courte sur un texte (corriger, reformuler, traduire : `isQuickText`) : UN seul appel avec le fichier ouvert, des consignes courtes (`build_quick_system`) et peu de réflexion (`chat_quick`), jamais la boucle ;
  faute inventée par l'IA (texte proposé déjà dans le fichier) : écartée, deux textes à l'envers : remis dans le bon sens ou redemandé à l'IA (`upsideDown`) ; passage introuvable : refait une fois ; modèle surchargé : `otherModel`.
  L'utilisateur ne veut PAS de durée limite imposée à l'IA : optimiser, et ne montrer que ce qui s'applique et compile. « essai », « bonjour » (`isHello`) : rien du projet n'est envoyé ;
  l'IA répond `OUTILS` si le texte n'y est pas, et la boucle reprend. Réglages de réflexion : acceptés par les vrais Gemini et NVIDIA (décembre 2026 : 1 à 7 s au lieu de 54 s) ; Claude jamais essayé. Durées réelles : lignes « PERF IA » du journal.
- Débogage, dans cet ordre : `localRepair` (`src/actions/fixes.ts` : corrections en un clic essayées en mémoire, montrées seulement si TOUT le document compile),
  puis une seule réponse rapide de l'IA (gardée si elle compile), puis les étapes. Essai d'une proposition : UNE compilation dans le cas courant
  (`CompileOutput.files` dit quels fichiers Typst a lus) ; ne pas en rajouter, c'était plus long que la réponse de l'IA.
- Réflexion réduite à chaque étape aussi (`send_light`) ; pleine réflexion (`deep`, une étape à la fois) seulement après DEUX réponses sans proposition alors qu'une modification
  était demandée (`wantsEdit`, `isRealAnswer`, `asksLeave`), ou après une proposition refusée. Premier rappel : précis (`HOW`) et sans longue réflexion (en pleine réflexion, nemotron hésitait 2 min pour une correction sur dix, vu le 16.12.2026). Vu avec le vrai NVIDIA : « j'ai ajouté le paragraphe » sans rien proposer.
- IA, fichier non permis : rien n'en sort (contenu, fonctions, paquets, code autour d'une erreur), sauf son nom et les messages d'erreur de Typst ;
  tout passe par `Where::allows` (ai.rs) ou `readable` (étapes). `whole` : tout le projet est permis, mais un seul fichier est joint.
  Réponse coupée par le service : `CUT_MARK` (même texte dans ai.rs et ai-edits.ts). Ollama : place demandée par `ollama_ctx`, contenu limité
  par `OLLAMA_BUDGET` (jamais essayé avec un vrai Ollama). Suppression introuvable : jamais transformée en ajout si elle ressemble à une suppression
  (`isLostRemoval`) ; création de fichier : jamais redirigée vers un autre dossier (`samePath`).
- IA en direct (`ai_live.rs`, `src/lib/ai-live.ts`, préférence `aiLive`) : réponse demandée au fil de l'eau puis recollée au format habituel ; évènement `ai-live`.
  Formats des quatre services essayés contre un faux serveur seulement ; un service qui refuse est redemandé d'un bloc. Seul un silence de 5 min arrête l'attente.
- PDF joint (`ai_pdf.rs`) : NVIDIA refuse les PDF (vu en décembre 2026) : pages envoyées en images (20 au plus), dessinées par `hayro` (déjà dans Typst) avec
  les commentaires du PDF, que Typst cache ; leur texte est joint pour tous les services sauf Ollama. Images refusées (nemotron-lightning ne les voit pas ; filtre « content safety screening » de minimax, vu le 16.12.2026) : redemandé une fois avec le TEXTE du PDF
  (`pictures_or_text`, `attachments_as_text`), et retenu. Le passage sous un surlignage est joint au commentaire (`marked`). Autre refus du filtre : jamais redemandé, message clair (`filtered`).
- Modèle lent ou surchargé (`src/lib/ai-relay.ts`, `withOther` dans AiPanel) : après 10 s de silence (services gratuits seulement), l'autre modèle du service part en parallèle et le
  premier qui écrit est gardé, l'autre arrêté ; pas de durée limite. Vu le 16.12.2026 : 124 s d'attente avec minimax (NVIDIA), 175 s avec gemini-flash-lite, puis « surchargé ». Service payant : jamais deux demandes
  sans que l'utilisateur le veuille. Jamais en parallèle pour une pleine réflexion (`deep`). Gemini qui refuse « minimal » : « low » (`LOW_ONLY`).
- Propositions mal emballées (guillemets de `P_"fr"` non protégés, liste envoyée en texte, JSON écrit dans la réponse) : relues par `src/lib/ai-loose.ts`, en entier ou pas du tout ; elles passent ensuite par les contrôles habituels (passage exact, compilation).
- GitHub Models : fermé par GitHub le 30 juillet 2026, retiré de la liste (son adresse répond « OK » à tout) ; ne pas le remettre. Message pour un service qui ne répond pas comme une IA : `NOT_AI` (ai.rs).
- NVIDIA : un PDF joint (aussi plus tôt dans la discussion) passe par `sees` (nemotron-3.5-super-vl, vu dans la liste publique le 16.12.2026, jamais essayé avec une vraie clé) ; refus ou lenteur : modèle normal.
- Réponse en LaTeX (`latexAdvice`, explications comprises) : refaite une fois avant d'être montrée, sauf si la question parle de LaTeX (`aboutLatex`). L'IA sait si le document compile (`Where::compiles`).
- Page Corbeille (`recycle.rs`, `components/Trash.tsx`) : toujours sur l'accueil ; dans un projet ouvert, seulement s'il y a quelque chose de supprimé dans CE projet (demandé par l'utilisateur, `countTrash`) ; seulement ce qui vient des projets récents et épinglés, lu dans la corbeille de l'ordinateur ; essayé avec la vraie corbeille de Windows, impossible sur Mac, jamais essayé sous Linux.
- Accueil en couvertures (`Home.tsx`, `covers.ts`), aperçu gardé (`preview_cache.rs`), double-clic sur un `.typ` et fenêtre unique (`openRequested`) : voir DEVELOPPEMENT.md. Double-clic, association et fenêtre unique : jamais essayés
  avec l'application installée (Windows, Store, Mac, Linux).
- Services d'IA en liste (`AiServices.tsx`, `serviceState`) : « Prêt » = clé enregistrée et internet, rien de plus ; pastilles à initiales, car les logos officiels sont des marques. Ollama et LM Studio ne sont pas interrogés.
- `Git::status` : deux lancements de Git en parallèle, pas plus (chacun prend jusqu'à 0,5 s sous Windows, et fermer un projet l'attend).
- Fenêtres de choix de fichier : passer par `src/lib/dialog.ts` (commande `file_dialog`), jamais par `@tauri-apps/plugin-dialog` : ce module plantait
  sans répondre (« RecvError », vu chez l'utilisateur en décembre 2026, cause jamais trouvée).
- IA par étapes : boucle `src/lib/ai-agent.ts`, outils `src/lib/ai-tools.ts` (aucun n'écrit : `propose_changes` produit les blocs habituels),
  formats des services `crates/typhive-core/src/ai_agent.rs`, documentation Typst hors ligne `typst_docs.rs`, image d'une page `Engine::page_image`.
  Un fichier non permis n'est jamais lu (`readable`). Service ou modèle sans outils : retour automatique à l'ancienne méthode (`toolsRefused`).
  Formats écrits d'après la documentation, testés contre un faux serveur seulement. Adapté de DBV (MIT) : garder la mention dans `docs/licences-tierces.md`.
- Demande d'accès de l'IA (demandée par l'utilisateur) : `read_file` sur un fichier non permis, ou `list_versions` / `read_version` (anciennes versions Git), affiche « Autoriser / Refuser » dans le panneau
  (`ask` dans ai-tools.ts, `askAccess` dans AiPanel), pour cette question seulement ; un refus n'est jamais redemandé. L'utilisateur parle lui-même d'anciennes versions (`asksPast`) : accordé d'office.
- IA et internet (demandé par l'utilisateur, `ai_web.rs`, préférence `aiWeb`, outils `web_search` / `web_read`) : documentation officielle, Universe, « Typst Examples Book » et forum lus librement ; tout autre site demande
  l'accord avec l'adresse entière ; jamais le réseau local. La recherche se fait sur l'ordinateur dans les pages téléchargées ; la recherche du forum est interdite aux programmes (robots.txt) : ne pas l'utiliser. Vrais sites : test `ai_web -- --ignored`.
- Écriture visuelle (0.5.0) : menu « / » (`src/lib/slash-menu.ts`, préférence `slashMenu`), tableaux (`table-builder.ts` + `.cases.json`, collage depuis Excel dans l'éditeur) et formules (`math-builder.ts`, `math-pieces.json`) : tout code inséré est compilé par `tests/builders.rs`.
  Bulle des paramètres : `signature.rs` + `src/lib/signature-help.ts` ; F2 = `rename_symbol` (project.rs) ou `rename_label`. Export « comme la dernière fois » : `src/lib/export-memory.ts`.
- Deuxième fenêtre (aperçu seul, écran du présentateur) : `src/lib/second-window.ts`, `actions/windows.ts`, `components/SecondWindow.tsx` (choisi dans `main.tsx` par `?w=`). Seule la fenêtre principale compile ; évènements `typhiv-pages`, `typhiv-present`…
  Libellés `apercu` / `presentateur` dans `capabilities/default.json` ; fermer la fenêtre principale quitte tout (`closeSecondWindows`, puis `on_window_event`, lib.rs) ; fermer le projet ferme sa deuxième fenêtre (`closeOrphans`). Jamais essayé avec deux vrais écrans.
- Relecture par l'IA (demandée par l'utilisateur : sens, hors contexte, logique, contradictions ; jamais orthographe ni style) : `src/lib/ai-remarks.ts` (découpage, lecture des réponses, passage retrouvé), `src/actions/ai-remarks.ts` (une demande par partie d'environ
  12 000 lettres, l'une après l'autre, avec le résumé des parties d'avant), consignes `build_review_system` (ai.rs). Remarques gardées dans `typhive-remarques-ia` (stockage local), jamais dans `.typhive/relecture/`. Pleine réflexion voulue. Jamais essayée avec un vrai service.
- Relecture (corrections proposées par un collègue, demandée par l'utilisateur) : un fichier par correction dans `.typhive/relecture/` (`suggestions.rs`), envoyé avec les versions Git ; place retrouvée par `placeSuggestion` (`src/lib/suggestions.ts`,
  jamais devinée) ; affichage rouge / vert partagé avec l'IA (`ai-review.ts`, clés `relecture:…`). Échange entre deux copies testé avec le vrai Git, jamais entre deux personnes sur le vrai GitHub.
- Dossier `build/` : montré dans Fichiers (`list_shown`), ignoré partout ailleurs (`list_tree`). Couverture : numéro 0 à 5 ou couleur libre `#rrggbb` (`paint`, covers.ts) ; cinq couleurs proposées (`PICKED`), la sixième est gardée pour les anciens projets.
- Corrections en un clic : `src/lib/quick-fix.ts` + `src/lib/quick-fix.cases.json` (chaque cas est compilé par `tests/quick_fix.rs`).
- Présentation (F5) : `src/lib/page-loader.ts` prépare les pages voisines ; une préparation commencée n'est jamais jetée.
- Présentation (21.12.2026, demandé par l'utilisateur) : notes `#notes[…]` et apparition `#pas-a-pas` / `#apparait(k)` de `diapo.typ` (crates/typhive-core/src/diapo.typ, ajouté au projet par le menu « / »),
  lus par `slides::page_marks` (étiquettes `<typhiv-notes>`, `<typhiv-etape>` ; `<pdfpc>` de touying / polylux d'après leur documentation, jamais essayé) ; pages → diapositives : `src/lib/slides.ts`.
  Touches G (grille), B / W (écran noir / blanc), L (laser), D (stylo). Annotations (`AnnotationLayer.tsx`, `actions/annotations.ts`) : en mémoire tant que le projet est ouvert,
  question « Garder ? » à sa fermeture → `annotations.json` + calque `annotations.typ` (encadres.typ + calque.typ, `page(foreground:)`) ; pendant la présentation, le calque gardé est
  retouchable et caché de l'aperçu par `previewOverlay` (compile.ts, jamais pour l'export). Écran du présentateur synchronisé par évènements (`EV.layer`, `layerOp`, `laser`, `screen`).
  Retouche (✥) : poignées `handles` / `resized` (annotations.ts), couleur changée si une annotation est choisie ; étiquette et encadré Typst écrits dans `AnnotationEditor` (aperçu en direct, « Poser » seulement si ça compile ;
  pendant l’écriture, les raccourcis de la présentation attendent : `writing()`). Bouton « ✏️ Calque » de l’aperçu : `setLayerHidden` (jamais l’export).
  Jamais essayé avec deux vrais écrans, un écran tactile ni un stylet.
- Présentation, suite (22.12.2026, demandé par l'utilisateur) : formes (étoile, coche, croix, cercle, cœur) et pointes de flèche (`arrowGeom`, `starPoints`… dans annotations.ts, mêmes calculs dans calque.typ) ;
  étiquettes centrées (largeur mesurée, `Label`) ; avec les outils étiquette / encadré : tirer = déplacer, double-clic = réécrire (`HANDS`). Encadré Typst : `taille` (14 pt par défaut, `STICKER_SIZE` / `TYPST_SIZE`) et largeur ;
  agrandi, son texte grandit avec lui sauf si `fixe` (🔒). Écran du présentateur : position en clair (`positionText`), zones redimensionnables (`presenter-layout.ts`), durée prévue (`timeState`),
  note retouchée sur place (`noteAt` donné par `slides::note_place`, positions UTF-16 ; la fenêtre principale vérifie le passage puis écrit : `editNote`). Glisser le doigt : diapositive suivante / précédente (`swipeDir`).
  Export : `nom.pdfpc` à côté du PDF d'une présentation (`pdfpc_json`, écrit d'après la documentation, jamais essayé avec le vrai pdfpc) ; polycopié (`export_handout`, dernière étape de chaque diapositive, images SVG en mémoire).
  Gros boutons au doigt : `useTouch`. Encadré Typst : l'image a une marge (`sticker_pad`), sinon `$x_2# Typhiv — instructions pour Claude Code

Typhiv est une alternative **locale et gratuite** à l'éditeur web de Typst.
Pile : Tauri 2 + cœur Rust `crates/typhive-core` + React / TypeScript / Tailwind v4 + CodeMirror 6.
Typst 0.15.1 est embarqué. Collaboration par Git / GitHub. Doit fonctionner **hors ligne**.

L'utilisateur parle **français**. Réponds en français, simplement, sans jargon : il ne programme pas.
Dis toujours honnêtement ce qui n'a PAS été testé sur un vrai Windows ou un vrai GitHub.

**Nom** : l'application s'appelle **Typhiv**, sans « e » (elle s'appelait Typhive jusqu'à la 0.3.9 ; dépôt `Typhiv/Typhiv`, organisation GitHub `Typhiv`, depuis le 17 décembre 2026).
Les noms techniques gardent l'ancien nom, car ils retrouvent les données des utilisateurs : `identifier` (`app.typhive.desktop`), trousseau `typhive`, dossiers `.typhive/`,
branche `typhive-claims`, dépôts `typhive-equipe…`, clés `typhive-…` du stockage, variables `TYPHIVE_…`, crate `typhive-core`, `MARK` (git_repair.rs), code de mise à jour du `.msi` (`upgradeCode`).
Ne jamais les « corriger ». L'installateur remplace l'ancien Typhive : `src-tauri/windows/ancien-nom.nsh`. L'application de connexion GitHub est une **OAuth App** (`Ov23li…`), pas une GitHub App (`Iv23…`).

## Règles à ne jamais enfreindre
- Le texte de l'interface est écrit **en français dans le code** ; les traductions anglaise et allemande
  sont dans `src/i18n/en.ts` et `src/i18n/de.ts`, avec **exactement les mêmes clés** (un test le vérifie).
  Toute nouvelle phrase visible = une entrée dans les deux fichiers.
- **Pas de co-édition en direct**, et tout ce qui marche hors ligne doit continuer à marcher.
- L'**assistant IA** (demandé par l'utilisateur) reste **facultatif et désactivé par défaut** : il ne lit que les fichiers texte
  du projet ouvert, ses modifications ne s'appliquent qu'après « Accepter » (une par une ou toutes), et ses clés vont dans
  le trousseau du système (jamais dans le dépôt). Consignes par projet : fichier `consignes-ia.md` à la racine du projet.
  Garder ce module léger, sans nouvelle dépendance. À la demande de l'utilisateur (fonctionnement de DBV), l'IA consulte le projet par étapes :
  plusieurs appels par question (12 au plus), réglable (préférence `aiAgent` ; décochée : un seul appel par question).
- Des tests **réels et sérieux** pour chaque changement (pas de version « vite fait »).
- Ne jamais mettre de clé, jeton ou mot de passe dans le dépôt (`*.key` est ignoré par Git).

## Commandes utiles
- Typage : `npx tsc --noEmit`
- Tests de l'interface : `npx vitest run`
- Construction de l'interface : `npx vite build`
- Tests du cœur Rust : `cargo test -p typhive-core` (pas `--workspace`)
  - un seul filtre de test par appel à `cargo test`
- Vérifier le code Tauri : `cargo check -p typhive` (long à froid, rapide ensuite)
- Compiler l'application pour l'utilisateur (PowerShell) : `npm.cmd run build:fast`
  - ne **jamais** lancer `cargo clean` (la compilation devient très longue)
  - l'installateur sort dans `target\release\bundle\nsis\` (à la racine du projet, pas dans `src-tauri`)
  - cet `.exe` local n'a PAS de mise à jour automatique

## Publier une version (mise à jour automatique)
0. Ajouter les nouveautés de la version (phrases simples, avec leur traduction) en tête de `NEWS` dans `src/lib/whats-new.ts` :
   elles s'affichent une fois dans la fenêtre « Quoi de neuf » après la mise à jour.
1. Pousser le code : `git add -A`, `git commit`, `git push`.
2. Créer une **nouvelle** étiquette `vX.Y.Z` (jamais réutilisée) : `git tag vX.Y.Z` puis `git push origin vX.Y.Z`.
3. GitHub Actions (`.github/workflows/release.yml`) construit Windows, macOS et Linux, signe les mises à jour
   et crée un **brouillon** de release. Il faut cliquer sur **Publish release** pour le publier.
- Le numéro de version de l'application est pris dans l'étiquette.
- Variables / secrets du dépôt : `TYPHIVE_UPDATER_PUBKEY` (variable, contenu complet de `typhive.key.pub`),
  `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (secrets).
- Les tests de la construction GitHub sont non bloquants : un échec s'affiche en rouge mais n'arrête pas la publication.

## Microsoft Store
Paquet MSIX non signé (Microsoft le signe) : `npm.cmd run build:store` sur l'ordinateur, ou fichier « paquet-microsoft-store » en bas de la page de la construction GitHub.
Manifeste et icônes : `src-tauri/windows/store/` (identité donnée par Partner Center : ne jamais la changer) ; script : `scripts/store-msix.mjs` (0.4.0 → 1.4.0.0, le Store refuse un 0 en tête).
Même programme que la version GitHub : `cmd_app::from_store` reconnaît le Store et coupe la mise à jour intégrée. Textes de la fiche : `docs/store/fiche.md` ; confidentialité : `docs/confidentialite.md`
(à tenir à jour si une fonction envoie autre chose). Le Store exige le bouton « Signaler cette réponse » de l'IA et sa déclaration : ne pas l'enlever.

## Pièges connus
- Quand l'utilisateur extrait une archive par-dessus son dossier, les fichiers **supprimés** restent chez lui
  (c'est ainsi que `FocusMode.tsx` a cassé la construction). Quand tu supprimes un fichier, dis-le-lui explicitement.
- Arguments des commandes Tauri : camelCase côté JS, snake_case côté Rust.
- Commandes Tauri rangées par thème dans `src-tauri/src/cmd_*.rs` (`pub`, enregistrées dans `lib.rs` avec le fichier devant :
  `cmd_git::git_status`) ; logique de l'interface dans `src/actions/*.ts` (`src/actions.ts` = sommaire). Voir DEVELOPPEMENT.md.
- Catalogue des modèles officiels (Typst Universe) : format et adresses écrits de mémoire, jamais testés contre le vrai
  réseau ; en cas de souci, voir `crates/typhive-core/src/universe.rs` (`parse_index`, `thumb`, `archive`).
- Espace « Équipe » (organisations GitHub, rappels dans `<équipe>/typhive-equipe/rappels.json`) : jamais testé contre un vrai GitHub ;
  une organisation qui restreint les applications tierces cache ses dépôts privés à Typhiv tant qu'un administrateur ne l'a pas autorisé.
  Sous-équipes (teams GitHub, dépôt `typhive-equipe-<sous-équipe>`) et discussions (issues de ces dépôts) : jamais testées contre un vrai GitHub non plus.
  Page « Équipes » (organigramme, membres, teams fermées) et projets en lecture seule (`src/lib/readonly.ts`) : testés contre un faux serveur, pas contre un vrai GitHub.
  Outils d'administrateur (`org_admin.rs`, autorisation `admin:org`), renommage sur GitHub et choix automatique du compte : testés contre un faux serveur seulement ; déplacement vers un autre disque jamais essayé avec un vrai second disque.
  Modèles d'équipe et de sous-équipe (`team_templates.rs`, dossier `modeles/` du dépôt de l'espace) : testés contre un faux serveur seulement. L'ancienne version (activation, propositions, éditeurs) a été retirée à la demande de l'utilisateur : rester simple.
  Les modèles sont gérés seulement par les administrateurs et, pour une sous-équipe, ses responsables (« maintainer » GitHub, `team_templates::manages`) ; tous les membres les utilisent.
  Vu sur le vrai GitHub (0.3.6, décembre 2026) : créer un dépôt avec `team_id` est refusé à un simple membre ; créer le dépôt, puis `grant_team` (voir `team::ensure_space`).
- Toute nouvelle commande Tauri qui reçoit `rootPath` se range dans `src/lib/readonly.ts` (lecture ou écriture) : un test le vérifie.
- Assistant IA : les modifications mal placées sont rattrapées avant affichage (`correctEdits` dans `src/lib/ai-edits.ts` :
  autre fichier si le passage n'est que là, passage « à peu près » à ≥ 80 % de ressemblance) ; le LaTeX est signalé (`src/lib/latex-check.ts`).
  Équivalents LaTeX → Typst donnés à l'IA : `MATH_LATEX_TO_TYPST` (ai.rs), chacun compilé par un test.
  Règle de l'utilisateur : **toute proposition montrée doit compiler**. `onlyCompiling` / `makeTrial` (`src/lib/ai-check.ts`, `Engine::check`, n'abîme pas
  l'aperçu) : sinon l'IA la refait (1 fois pour une demande courte, 3 sinon), puis elle est retirée (`dropped`, affiché avec l'erreur). Ne jamais afficher « ça compile » sans preuve
  (fichier non utilisé par le document, ou erreur déjà là : `false` = pas vérifiable).
  Guide « comment coder en Typst » : `typst_guide.rs` (pièges joints à chaque question, chapitres par l'outil `typst_guide`) ; chaque exemple est compilé par un test. Pièces jointes (PDF, images,
  choisies par l'utilisateur, hors du projet) redonnées avec chaque nouvelle question de la discussion, sauf demande courte sur un texte (`load_attachments`, `toSend`, `earlierFiles` : sans elles, l'IA cherchait 8 min un PDF « déjà lu ») : formats Gemini /
  Claude / OpenAI / Ollama écrits d'après la documentation, jamais essayés contre les vrais services. Modèle léger automatique : `pickModel`.
  Mode débogage 🐞 : `DEBUG_CASES` (ai.rs), chaque erreur et sa correction sont compilées par un test. « Arrêter » : `requestId` + `ai_stop`
  (ferme la connexion ; le service peut quand même compter les jetons déjà utilisés). Fichiers lus au choix : `Scope` (ai.ts), `only_listed` (ai.rs).
  Annuler une modification acceptée : `src/lib/ai-undo.ts` (ne touche à rien si l'endroit n'est pas certain).
- IA, demande courte sur un texte (corriger, reformuler, traduire : `isQuickText`) : UN seul appel avec le fichier ouvert, des consignes courtes (`build_quick_system`) et peu de réflexion (`chat_quick`), jamais la boucle ;
  faute inventée par l'IA (texte proposé déjà dans le fichier) : écartée, deux textes à l'envers : remis dans le bon sens ou redemandé à l'IA (`upsideDown`) ; passage introuvable : refait une fois ; modèle surchargé : `otherModel`.
  L'utilisateur ne veut PAS de durée limite imposée à l'IA : optimiser, et ne montrer que ce qui s'applique et compile. « essai », « bonjour » (`isHello`) : rien du projet n'est envoyé ;
  l'IA répond `OUTILS` si le texte n'y est pas, et la boucle reprend. Réglages de réflexion : acceptés par les vrais Gemini et NVIDIA (décembre 2026 : 1 à 7 s au lieu de 54 s) ; Claude jamais essayé. Durées réelles : lignes « PERF IA » du journal.
- Débogage, dans cet ordre : `localRepair` (`src/actions/fixes.ts` : corrections en un clic essayées en mémoire, montrées seulement si TOUT le document compile),
  puis une seule réponse rapide de l'IA (gardée si elle compile), puis les étapes. Essai d'une proposition : UNE compilation dans le cas courant
  (`CompileOutput.files` dit quels fichiers Typst a lus) ; ne pas en rajouter, c'était plus long que la réponse de l'IA.
- Réflexion réduite à chaque étape aussi (`send_light`) ; pleine réflexion (`deep`, une étape à la fois) seulement après DEUX réponses sans proposition alors qu'une modification
  était demandée (`wantsEdit`, `isRealAnswer`, `asksLeave`), ou après une proposition refusée. Premier rappel : précis (`HOW`) et sans longue réflexion (en pleine réflexion, nemotron hésitait 2 min pour une correction sur dix, vu le 16.12.2026). Vu avec le vrai NVIDIA : « j'ai ajouté le paragraphe » sans rien proposer.
- IA, fichier non permis : rien n'en sort (contenu, fonctions, paquets, code autour d'une erreur), sauf son nom et les messages d'erreur de Typst ;
  tout passe par `Where::allows` (ai.rs) ou `readable` (étapes). `whole` : tout le projet est permis, mais un seul fichier est joint.
  Réponse coupée par le service : `CUT_MARK` (même texte dans ai.rs et ai-edits.ts). Ollama : place demandée par `ollama_ctx`, contenu limité
  par `OLLAMA_BUDGET` (jamais essayé avec un vrai Ollama). Suppression introuvable : jamais transformée en ajout si elle ressemble à une suppression
  (`isLostRemoval`) ; création de fichier : jamais redirigée vers un autre dossier (`samePath`).
- IA en direct (`ai_live.rs`, `src/lib/ai-live.ts`, préférence `aiLive`) : réponse demandée au fil de l'eau puis recollée au format habituel ; évènement `ai-live`.
  Formats des quatre services essayés contre un faux serveur seulement ; un service qui refuse est redemandé d'un bloc. Seul un silence de 5 min arrête l'attente.
- PDF joint (`ai_pdf.rs`) : NVIDIA refuse les PDF (vu en décembre 2026) : pages envoyées en images (20 au plus), dessinées par `hayro` (déjà dans Typst) avec
  les commentaires du PDF, que Typst cache ; leur texte est joint pour tous les services sauf Ollama. Images refusées (nemotron-lightning ne les voit pas ; filtre « content safety screening » de minimax, vu le 16.12.2026) : redemandé une fois avec le TEXTE du PDF
  (`pictures_or_text`, `attachments_as_text`), et retenu. Le passage sous un surlignage est joint au commentaire (`marked`). Autre refus du filtre : jamais redemandé, message clair (`filtered`).
- Modèle lent ou surchargé (`src/lib/ai-relay.ts`, `withOther` dans AiPanel) : après 10 s de silence (services gratuits seulement), l'autre modèle du service part en parallèle et le
  premier qui écrit est gardé, l'autre arrêté ; pas de durée limite. Vu le 16.12.2026 : 124 s d'attente avec minimax (NVIDIA), 175 s avec gemini-flash-lite, puis « surchargé ». Service payant : jamais deux demandes
  sans que l'utilisateur le veuille. Jamais en parallèle pour une pleine réflexion (`deep`). Gemini qui refuse « minimal » : « low » (`LOW_ONLY`).
- Propositions mal emballées (guillemets de `P_"fr"` non protégés, liste envoyée en texte, JSON écrit dans la réponse) : relues par `src/lib/ai-loose.ts`, en entier ou pas du tout ; elles passent ensuite par les contrôles habituels (passage exact, compilation).
- GitHub Models : fermé par GitHub le 30 juillet 2026, retiré de la liste (son adresse répond « OK » à tout) ; ne pas le remettre. Message pour un service qui ne répond pas comme une IA : `NOT_AI` (ai.rs).
- NVIDIA : un PDF joint (aussi plus tôt dans la discussion) passe par `sees` (nemotron-3.5-super-vl, vu dans la liste publique le 16.12.2026, jamais essayé avec une vraie clé) ; refus ou lenteur : modèle normal.
- Réponse en LaTeX (`latexAdvice`, explications comprises) : refaite une fois avant d'être montrée, sauf si la question parle de LaTeX (`aboutLatex`). L'IA sait si le document compile (`Where::compiles`).
- Page Corbeille (`recycle.rs`, `components/Trash.tsx`) : toujours sur l'accueil ; dans un projet ouvert, seulement s'il y a quelque chose de supprimé dans CE projet (demandé par l'utilisateur, `countTrash`) ; seulement ce qui vient des projets récents et épinglés, lu dans la corbeille de l'ordinateur ; essayé avec la vraie corbeille de Windows, impossible sur Mac, jamais essayé sous Linux.
- Accueil en couvertures (`Home.tsx`, `covers.ts`), aperçu gardé (`preview_cache.rs`), double-clic sur un `.typ` et fenêtre unique (`openRequested`) : voir DEVELOPPEMENT.md. Double-clic, association et fenêtre unique : jamais essayés
  avec l'application installée (Windows, Store, Mac, Linux).
- Services d'IA en liste (`AiServices.tsx`, `serviceState`) : « Prêt » = clé enregistrée et internet, rien de plus ; pastilles à initiales, car les logos officiels sont des marques. Ollama et LM Studio ne sont pas interrogés.
- `Git::status` : deux lancements de Git en parallèle, pas plus (chacun prend jusqu'à 0,5 s sous Windows, et fermer un projet l'attend).
- Fenêtres de choix de fichier : passer par `src/lib/dialog.ts` (commande `file_dialog`), jamais par `@tauri-apps/plugin-dialog` : ce module plantait
  sans répondre (« RecvError », vu chez l'utilisateur en décembre 2026, cause jamais trouvée).
- IA par étapes : boucle `src/lib/ai-agent.ts`, outils `src/lib/ai-tools.ts` (aucun n'écrit : `propose_changes` produit les blocs habituels),
  formats des services `crates/typhive-core/src/ai_agent.rs`, documentation Typst hors ligne `typst_docs.rs`, image d'une page `Engine::page_image`.
  Un fichier non permis n'est jamais lu (`readable`). Service ou modèle sans outils : retour automatique à l'ancienne méthode (`toolsRefused`).
  Formats écrits d'après la documentation, testés contre un faux serveur seulement. Adapté de DBV (MIT) : garder la mention dans `docs/licences-tierces.md`.
- Demande d'accès de l'IA (demandée par l'utilisateur) : `read_file` sur un fichier non permis, ou `list_versions` / `read_version` (anciennes versions Git), affiche « Autoriser / Refuser » dans le panneau
  (`ask` dans ai-tools.ts, `askAccess` dans AiPanel), pour cette question seulement ; un refus n'est jamais redemandé. L'utilisateur parle lui-même d'anciennes versions (`asksPast`) : accordé d'office.
- IA et internet (demandé par l'utilisateur, `ai_web.rs`, préférence `aiWeb`, outils `web_search` / `web_read`) : documentation officielle, Universe, « Typst Examples Book » et forum lus librement ; tout autre site demande
  l'accord avec l'adresse entière ; jamais le réseau local. La recherche se fait sur l'ordinateur dans les pages téléchargées ; la recherche du forum est interdite aux programmes (robots.txt) : ne pas l'utiliser. Vrais sites : test `ai_web -- --ignored`.
- Écriture visuelle (0.5.0) : menu « / » (`src/lib/slash-menu.ts`, préférence `slashMenu`), tableaux (`table-builder.ts` + `.cases.json`, collage depuis Excel dans l'éditeur) et formules (`math-builder.ts`, `math-pieces.json`) : tout code inséré est compilé par `tests/builders.rs`.
  Bulle des paramètres : `signature.rs` + `src/lib/signature-help.ts` ; F2 = `rename_symbol` (project.rs) ou `rename_label`. Export « comme la dernière fois » : `src/lib/export-memory.ts`.
- Deuxième fenêtre (aperçu seul, écran du présentateur) : `src/lib/second-window.ts`, `actions/windows.ts`, `components/SecondWindow.tsx` (choisi dans `main.tsx` par `?w=`). Seule la fenêtre principale compile ; évènements `typhiv-pages`, `typhiv-present`…
  Libellés `apercu` / `presentateur` dans `capabilities/default.json` ; fermer la fenêtre principale quitte tout (`closeSecondWindows`, puis `on_window_event`, lib.rs) ; fermer le projet ferme sa deuxième fenêtre (`closeOrphans`). Jamais essayé avec deux vrais écrans.
- Relecture par l'IA (demandée par l'utilisateur : sens, hors contexte, logique, contradictions ; jamais orthographe ni style) : `src/lib/ai-remarks.ts` (découpage, lecture des réponses, passage retrouvé), `src/actions/ai-remarks.ts` (une demande par partie d'environ
  12 000 lettres, l'une après l'autre, avec le résumé des parties d'avant), consignes `build_review_system` (ai.rs). Remarques gardées dans `typhive-remarques-ia` (stockage local), jamais dans `.typhive/relecture/`. Pleine réflexion voulue. Jamais essayée avec un vrai service.
- Relecture (corrections proposées par un collègue, demandée par l'utilisateur) : un fichier par correction dans `.typhive/relecture/` (`suggestions.rs`), envoyé avec les versions Git ; place retrouvée par `placeSuggestion` (`src/lib/suggestions.ts`,
  jamais devinée) ; affichage rouge / vert partagé avec l'IA (`ai-review.ts`, clés `relecture:…`). Échange entre deux copies testé avec le vrai Git, jamais entre deux personnes sur le vrai GitHub.
- Dossier `build/` : montré dans Fichiers (`list_shown`), ignoré partout ailleurs (`list_tree`). Couverture : numéro 0 à 5 ou couleur libre `#rrggbb` (`paint`, covers.ts) ; cinq couleurs proposées (`PICKED`), la sixième est gardée pour les anciens projets.
- Corrections en un clic : `src/lib/quick-fix.ts` + `src/lib/quick-fix.cases.json` (chaque cas est compilé par `tests/quick_fix.rs`).
- Présentation (F5) : `src/lib/page-loader.ts` prépare les pages voisines ; une préparation commencée n'est jamais jetée.
- Présentation (21.12.2026, demandé par l'utilisateur) : notes `#notes[…]` et apparition `#pas-a-pas` / `#apparait(k)` de `diapo.typ` (crates/typhive-core/src/diapo.typ, ajouté au projet par le menu « / »),
  lus par `slides::page_marks` (étiquettes `<typhiv-notes>`, `<typhiv-etape>` ; `<pdfpc>` de touying / polylux d'après leur documentation, jamais essayé) ; pages → diapositives : `src/lib/slides.ts`.
  Touches G (grille), B / W (écran noir / blanc), L (laser), D (stylo). Annotations (`AnnotationLayer.tsx`, `actions/annotations.ts`) : en mémoire tant que le projet est ouvert,
  question « Garder ? » à sa fermeture → `annotations.json` + calque `annotations.typ` (encadres.typ + calque.typ, `page(foreground:)`) ; pendant la présentation, le calque gardé est
  retouchable et caché de l'aperçu par `previewOverlay` (compile.ts, jamais pour l'export). Écran du présentateur synchronisé par évènements (`EV.layer`, `layerOp`, `laser`, `screen`).
  Retouche (✥) : poignées `handles` / `resized` (annotations.ts), couleur changée si une annotation est choisie ; étiquette et encadré Typst écrits dans `AnnotationEditor` (aperçu en direct, « Poser » seulement si ça compile ;
  pendant l’écriture, les raccourcis de la présentation attendent : `writing()`). Bouton « ✏️ Calque » de l’aperçu : `setLayerHidden` (jamais l’export).
  Jamais essayé avec deux vrais écrans, un écran tactile ni un stylet.
- Présentation, suite (22.12.2026, demandé par l'utilisateur) : formes (étoile, coche, croix, cercle, cœur) et pointes de flèche (`arrowGeom`, `starPoints`… dans annotations.ts, mêmes calculs dans calque.typ) ;
  étiquettes centrées (largeur mesurée, `Label`) ; avec les outils étiquette / encadré : tirer = déplacer, double-clic = réécrire (`HANDS`). Encadré Typst : `taille` (14 pt par défaut, `STICKER_SIZE` / `TYPST_SIZE`) et largeur ;
  agrandi, son texte grandit avec lui sauf si `fixe` (🔒). Écran du présentateur : position en clair (`positionText`), zones redimensionnables (`presenter-layout.ts`), durée prévue (`timeState`),
  note retouchée sur place (`noteAt` donné par `slides::note_place`, positions UTF-16 ; la fenêtre principale vérifie le passage puis écrit : `editNote`). Glisser le doigt : diapositive suivante / précédente (`swipeDir`).
  Export : `nom.pdfpc` à côté du PDF d'une présentation (`pdfpc_json`, écrit d'après la documentation, jamais essayé avec le vrai pdfpc) ; polycopié (`export_handout`, dernière étape de chaque diapositive, images SVG en mémoire).
 était coupé.
- Schémas façon SmartArt (22.12.2026, demandé par l'utilisateur, à la place des « diapositives toutes faites » jugées « nulles ») : menu « / » → `SchemaPicker.tsx`
  (catégories, vignettes et aperçu compilés par `schema_preview`, rien d'écrit), texte → code par `src/lib/schemas.ts` (une ligne par élément, lignes décalées = organigramme),
  fonctions dans `crates/typhive-core/src/schemas.typ` (ajouté au projet par `schemas_helper`, jamais écrasé). Tailles en em (suivent le texte), schéma trop grand réduit (`_sch-ajuste`, 70 % de la hauteur) ;
  chaque cas de `schemas.cases.json` est compilé, et doit laisser les marges vierges à 24 pt (`tests/builders.rs`, vérifié sur l'image).
- Supprimer un projet entier (accueil, « Supprimer le dossier… » / 🗑, demandé par l'utilisateur) : nom du dossier à recopier (`typed` d'`askConfirm`), dossier entier à la corbeille
  (`recycle::delete_project`), jamais d'effacement définitif ; refusé pour un disque, le dossier personnel, Bureau, Documents… et un dossier sans `.typ` (`project_folder`). Essayé par les tests seulement, pas avec la vraie corbeille.
- « Compilation… » n'apparaît qu'après 600 ms (`src/lib/calm-busy.ts`) et sa place est fixe : avant, il clignotait à chaque frappe et faisait bouger « − 100 % + ».
- Corbeille : supprimer un fichier l'envoie à la corbeille de l'ordinateur (crate `trash`, dans `recycle.rs`) ;
  si elle refuse, l'interface demande avant de supprimer définitivement. Vraie corbeille macOS / Linux jamais essayée par un test.
- Fichiers de plus de 100 Mo (`git_repair.rs`) : laissés hors des versions (`.git/info/exclude`), « Réparer l'envoi » réécrit seulement les versions
  pas encore envoyées et garde l'ancien historique sous `refs/typhive/avant-reparation`. Testé contre un faux serveur, pas contre un vrai GitHub.
- Vitesse de compilation : `world.rs` garde entre deux compilations les fichiers inchangés (taille + date) et le texte déjà analysé (`Source::replace`).
  Mesurer avant et après tout changement : `cargo run --release -p typhive-core --example vitesse -- <dossier> <fichier> [principal]`.
- Invitations à une équipe (`github_org_invitations`) : annoncées dans la cloche, acceptées sur la page de GitHub ; testées contre un faux serveur seulement.
- Listes « Mes modèles » : relues par `src/lib/template-watch.ts` ; toute nouvelle commande qui change ces modèles doit y être ajoutée.
- Projets récents : la liste appartient au moteur (`recent_list` enlève les dossiers supprimés, `recent_change`) ; `save_settings` ignore `recent_projects`.
- Réservations « ✋ je travaille dessus » : branche Git `typhive-claims`, jamais testée contre un vrai GitHub
  (une protection de branche pourrait en interdire la création).

## Pas encore vérifié sur une vraie machine
(Vérifié par l'utilisateur en décembre 2026 : la mise à jour automatique fonctionne et la connexion GitHub survit à une mise à jour.)
Persistance de la connexion GitHub sur plusieurs semaines, Git embarqué (MinGit),
zoom à deux doigts sur un vrai pavé tactile (testé seulement par calcul ; sous Windows il arrive comme Ctrl + molette),
aperçus des modèles officiels (adresses `thumbnails/…-small.webp` vérifiées sur 3 modèles seulement),
renommage qui ne change que la casse, vrai plein écran, rotation EXIF dans « Alléger les grosses images »,
existence du dépôt `typhive-app/templates`, vitesse de démarrage réelle (WebView2),
assistant IA contre les vrais services (Ollama, Groq, OpenRouter, Claude : testés seulement contre un faux serveur ; Gemini et NVIDIA essayés en vrai en décembre 2026, sans pièce jointe ;
noms de modèles par défaut écrits de mémoire, à vérifier en cas d'erreur 404).

## Livraison
Avant de dire « c'est fait » : typage + tests passent. Résume en quelques phrases ce qui change pour l'utilisateur,
puis donne la commande exacte à lancer s'il y en a une.
Un état du projet plus détaillé existe dans le Projet « TYPST_APP » (`claude/typhive-etat-du-projet.md`) et dans `DEVELOPPEMENT.md` (le `README.md` est la page de présentation pour les utilisateurs).
