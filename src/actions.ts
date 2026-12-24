// Toute la logique de l'application (ouvrir un projet, enregistrer, compiler, Git…).
// Les composants restent fins : ils lisent le store et appellent ces fonctions.
//
// Ce fichier est le sommaire : le code est rangé par thème dans le dossier actions/ :
//   base       outils communs (erreurs affichées, réglages, hors ligne)
//   app        démarrage, fermeture, thème, langue, mises à jour, signalement d'un problème
//   projects   ouvrir / fermer / dupliquer un projet, archives zip, modèles
//   mark-template « Ce projet est un modèle » : pour moi, ou pour l'équipe du projet
//   files      fichiers et onglets, enregistrement, renommage, import
//   disk       fichiers modifiés en dehors de Typhiv : relus, et jamais écrasés sans demander
//   compile    compilation, aperçu, export, liens aperçu ⇄ code
//   access     projets « lecture seule » : droits sur GitHub, verrou, copie modifiable
//   git        versions, envoi et récupération, étiquettes, conflits, sauvegardes
//   auto       ce que Typhiv fait tout seul (mode simple, versions et sauvegardes automatiques)
//   github     comptes GitHub
//   claims     réservations « ✋ je travaille sur ce fichier »
//   mentions   commentaires qui vous visent (« // @vous : … ») annoncés dans la cloche
//   suggestions relecture : corrections proposées par un collègue
//   ai-remarks relecture de tout le document par l'IA
//   relocate   renommer un projet partout (ordinateur et GitHub), déplacer son dossier, le mettre à la corbeille
//   annotations annotations de la présentation, calque annotations.typ
//   videos     vidéos d'une présentation : accords, copie dans le projet, vidéo retrouvée, ajout au document
//   team-admin administrateur d'une équipe : membres, sous-équipes, projets confiés
//   team-trash corbeille de l'équipe : projets et sous-équipes supprimés
//   team-work  à plusieurs dans un projet : avancement par chapitre, relecture demandée, fichiers communs
//   pinned     dossiers épinglés (en tête de la page d’accueil)
//   team       espace « Équipe » (organisations GitHub) : projets communs et rappels internes
//   snippets   snippets de l'application et du projet
//   fixes      corriger une erreur en un clic (hors ligne) ou avec l'IA
//   editing    images collées, bibliographie et étiquettes, mise en forme du code
//   windows    deuxième fenêtre : aperçu seul (deuxième écran), écran du présentateur
export * from "./actions/base";
export * from "./actions/app";
export * from "./actions/projects";
export * from "./actions/mark-template";
export * from "./actions/files";
export * from "./actions/disk";
export * from "./actions/compile";
export * from "./actions/access";
export * from "./actions/git";
export * from "./actions/auto";
export * from "./actions/github";
export * from "./actions/claims";
export * from "./actions/team";
export * from "./actions/team-admin";
export * from "./actions/team-trash";
export * from "./actions/team-templates";
export * from "./actions/team-work";
export * from "./actions/relocate";
export * from "./actions/annotations";
export * from "./actions/notes";
export * from "./actions/videos";
export * from "./actions/web-export";
export * from "./actions/pinned";
export * from "./actions/mentions";
export * from "./actions/suggestions";
export * from "./actions/ai-remarks";
export * from "./actions/snippets";
export * from "./actions/editing";
export * from "./actions/windows";
export * from "./actions/fixes";
export { dirname } from "./lib/tree";
