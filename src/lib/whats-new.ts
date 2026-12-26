// "What's new": after an update, a small window sums up the news in a few simple sentences.
// AT EACH RELEASE: add at the top of NEWS an entry with the tag's number (vX.Y.Z → "X.Y.Z"),
// and the translation of each sentence in src/i18n/en.ts and de.ts (a test checks it).

export interface News { version: string; items: string[] }

/** From the most recent to the oldest. */
export const NEWS: News[] = [
  { version: "0.6.3", items: [
    "Graphiques : courbes, barres, points ou secteurs à partir d'un tableau Excel ou CSV, sans écrire de code (menu « / », « Graphique »). Quand le tableau change, un clic met les graphiques à jour.",
    "Publipostage : un document et un tableau Excel donnent un PDF par personne (menu « Exporter »). Cliquez sur une colonne pour la poser dans le texte, regardez le résultat ligne par ligne, puis créez tous les PDF.",
    "PDF accessible (norme PDF/UA), lisible par un lecteur d'écran : Typhiv montre chaque image sans description, vous écrivez une phrase à côté, et c'est prêt (menu « Exporter »).",
    "Carte des renvois : quelle partie du texte parle de quelle figure, les figures jamais citées et les renvois qui n'existent pas (panneau « Biblio »).",
    "Importer un document (page d'accueil) : Word, PowerPoint, Excel, PDF ou LaTeX devient un projet Typst, comme l'original ou avec une mise en page propre. Un bilan dit ce qu'il faut vérifier.",
    "Exporter vers PowerPoint, Word ou Excel (menu « Exporter ») : textes, tableaux et formules restent modifiables dans Word, les textes, les tableaux, les formes et les vidéos dans PowerPoint.",
    "Assistant IA : laissez la souris sur une proposition pour voir la page telle qu'elle serait, avant d'accepter.",
    "Assistant IA : un panneau plus clair. Les messages sont courts, et le reste (modèle, durée, étapes, erreurs) est rangé dans « Détails ». La liste des services montre d'abord ceux qui ont été essayés et les vôtres.",
    "Assistant IA : plus rapide sur les longues demandes. Il reçoit tout de suite les fichiers utiles et ne refait que ce qui était faux. Si votre demande n'est pas précise, il pose d'abord une question, avec des réponses à cliquer.",
    "Suite de vos modifications : faites la même retouche sur deux lignes (un « / » à la fin, du gras, un mot remplacé…), et Typhiv propose les suivantes en vert. Tab accepte, Alt+Entrée les accepte toutes, Échap refuse. L'IA peut aussi aider, si vous l'activez dans ses réglages.",
    "Étiquette de projet : à écrire, brouillon, à relire ou fini. Tout le monde peut la changer, depuis l'accueil ou le projet ouvert. Elle remplace l'avancement par chapitre.",
    "Accueil : le nom de l'équipe s'affiche sur ses projets, et la recherche du haut cherche aussi dans vos équipes.",
    "Panneau « Format » : la section « Insérer » contient maintenant tout le menu « / » (vidéo, schéma, formules, encadré, table des matières…), et « Présentation » ajoute une diapositive, une note ou une apparition pas à pas. Plus rien à connaître par cœur.",
    "Sur une ligne vide, un texte gris rappelle le menu « / » (à désactiver dans les Réglages).",
    "Correcteur : une correction remplace toujours le mot entier. Avant, des lettres en trop pouvaient rester derrière. Une lettre restée enfoncée (« composéeeee ») a maintenant une vraie proposition.",
    "Nouveau modèle « Présentation de démonstration » : neuf diapositives qui montrent chaque fonction, avec une vraie vidéo. Vous n'avez plus qu'à écrire votre texte à la place.",
    "Accueil : glissez un fichier Word, PowerPoint, Excel, PDF ou LaTeX dans la fenêtre, et Typhiv propose de le convertir. Un dossier ou un fichier .typ s'ouvre.",
    "Export Word : choisissez un fichier Word de votre école ou de votre entreprise, et le document prend ses polices, ses couleurs, ses titres, ses marges, son logo et ses en-têtes.",
    "Export Word : les fonds de couleur sont gardés (cadres, cartes côte à côte, bandeaux des titres, papier), et le texte dedans reste modifiable. Un Word importé garde aussi les siens.",
    "Apparition pas à pas : le nouveau point se place à la suite, dans la même diapositive. Le titre et le texte restent à chaque étape ; avant, ils disparaissaient à la deuxième.",
    "Bloc de texte (« Insérer » ou menu « / ») : taille, position, fond, bordure et dimensions sont déjà remplis. Tirez le bloc sur la page pour le placer ; dans le code, chaque réglage a sa ligne et son nom.",
    "Schémas : le fichier qui dessine chaque schéma est maintenant dans un dossier « schema » du projet, avec ses couleurs tout en haut. Changez une couleur, une taille ou un détail : tous les schémas de ce genre suivent.",
    "Apparition pas à pas : la puce d'un point pas encore montré ne s'affiche plus toute seule.",
    "Plus solide : vos réglages, vos modèles et votre bibliographie ne peuvent plus être effacés par un fichier abîmé ou bloqué, et un document très imbriqué ne ferme plus Typhiv. Si un collègue supprime le fichier où vous tapez, votre texte est gardé à part.",
  ] },
  { version: "0.6.2", items: [
    "Écran du présentateur : il reste dans Typhiv, avec vos notes et le temps. Les diapositives sont dans une fenêtre à glisser vers l'écran du public (double-clic : plein écran). Quand vous quittez, le public voit le fond d'écran, jamais votre code.",
    "Travail à plusieurs : si vous continuez à taper pendant que Typhiv récupère le travail d'un collègue, vos mots et les siens sont réunis. Avant, les derniers mots tapés pouvaient disparaître de l'écran.",
    "Ctrl+Z défait seulement ce que vous avez tapé, plus jamais le travail reçu d'un collègue.",
    "Corbeille d'équipe : un administrateur peut supprimer un projet ou une sous-équipe et les remettre pendant 30 jours.",
    "Fermer un projet d'équipe vous ramène à la page de l'équipe.",
    "Un document qui demande trop de mémoire (un tableau qui grandit sans fin, par exemple) ne bloque plus l'ordinateur : Typhiv l'arrête et vous montre le passage en cause.",
    "Fichier protégé : un message clair dit lequel n'a pas pu être enregistré, et votre texte reste à l'écran.",
  ] },
  { version: "0.6.1", items: [
    "Équipes : confiez un rappel à quelqu'un (« relire l'introduction pour vendredi »). Lui seul est prévenu dans sa cloche, toute l'équipe voit quand c'est fait, et vous êtes averti.",
    "Avancement : chaque chapitre a un état (à écrire, en cours, à relire, fini) et un responsable. Une petite barre sur la couverture montre où en est le projet. Menu « Dossier », « Avancement des chapitres… ».",
    "« Demander une relecture… » (menu « Dossier » d'un projet d'équipe) : votre collègue reçoit la demande dans sa cloche, ouvre le texte en un clic et propose ses corrections.",
    "Fichiers communs d'une équipe : logo, bibliographie, couleurs… gardés à un seul endroit et ajoutés à un projet en un clic. Si l'original change, Typhiv propose la nouvelle version dans chaque projet.",
    "Présentation : un réglage empêche la molette de changer de page par accident (Réglages, « Général »).",
    "Écran du présentateur : il se ferme tout seul quand vous quittez la présentation.",
    "Annotations de la présentation : elles sont rangées dans un dossier « annotations » du projet. Si elles ont un problème, un message orange vous prévient et le document se fait quand même.",
    "Écran du présentateur : la vidéo tourne aussi sur votre écran, sans le son, avec le volume, la vitesse et l'avancement. Ces réglages agissent sur la vidéo que voit le public.",
    "Quand l'écran du présentateur est ouvert, le public ne voit que la diapositive : plus de boutons ni de raccourcis affichés.",
    "Modèles d'équipe : l'envoi est plus rapide et ne bloque plus la fenêtre. « Modifier » ouvre les fichiers du modèle dans l'éditeur, « Renommer » change son nom, et Typhiv vous prévient si un projet marqué comme modèle n'est pas partagé.",
  ] },
  { version: "0.6.0", items: [
    "Vidéos dans la présentation : tapez « / » puis « Vidéo », choisissez un fichier MP4 ou WebM (même hors du projet) ou collez un lien YouTube ou Vimeo. Elle se lance dans la diapositive (F5), avec K ou un clic.",
    "Écran du présentateur : lancez ou arrêtez la vidéo, coupez le son et voyez le temps qui reste.",
    "Vidéo hors du projet : Typhiv demande une fois votre accord avant de la lire. « ✓ Prêt ? » signale celles que vos collègues n'auront pas et les copie dans le projet en un clic.",
    "Export « Présentation web » : un dossier avec les diapositives et les vidéos, à ouvrir par double-clic dans un navigateur, sans internet ni installation.",
    "Clic dans l'aperçu : il mène au texte que vous avez écrit, même s'il est mis en page par une fonction (un chant, une fiche…). Alt + clic va dans la fonction ; une case des Réglages inverse les deux.",
    "Fichier modifié par un autre programme ou une IA : l'onglet ouvert se met à jour tout seul. Si vous l'aviez changé aussi, Typhiv demande quelle version garder.",
    "Écran du présentateur : « ＋ Ajouter une note » écrit une note sur une diapositive qui n'en a pas. En quittant la présentation, Typhiv propose d'enregistrer vos notes et vos annotations.",
    "Historique d'un fichier (panneau Versions, « 🕘 Fichier ouvert ») : ses anciennes versions jour par jour, même sans Git, et « ↩ Reprendre ce passage » pour en remettre un seul morceau.",
    "Alt + F12 montre le code d'une fonction juste sous la ligne, sans la quitter. Le code écrit sans « # » (dans un #let) est maintenant coloré, et « Aller voir » dans les modifications Git ouvre le bon endroit.",
  ] },
  { version: "0.5.6", items: [
    "Tableaux (« /tableau ») : cases plus grandes, couleur d'une case, d'une ligne ou d'une colonne, choix des bordures, et le tableau dessiné en direct.",
    "Formules (« /formule ») : la formule se dessine pendant que vous l'écrivez, et une erreur est expliquée tout de suite.",
    "Équipes : dans un projet d'équipe, « Ce projet est un modèle… » (menu Dossier) l'ajoute aux modèles de toute l'équipe. « Mettre à jour le modèle » envoie la nouvelle version à tous.",
    "Relecture par l'IA : chaque remarque s'affiche dès qu'elle est trouvée, sans attendre la fin.",
    "Barres de défilement plus larges et bien visibles, en thème clair comme en thème sombre.",
    "En anglais et en allemand : modèles inclus, snippets de départ, noms des touches (« Strg+Umschalt ») et messages d'erreur sont traduits.",
  ] },
  { version: "0.5.5", items: [
    "Guide complet dans l'application, lisible sans internet et téléchargeable, en français, en anglais et en allemand : F1, puis « 📖 Ouvrir le guide ».",
    "Vidéo de présentation de 5 minutes : le bouton est dans l'aide (F1). Elle se télécharge depuis GitHub.",
    "Corbeille : un projet supprimé en entier y apparaît maintenant, et un clic sur « ↩ Remettre » le ramène avec tous ses fichiers (sauf sur Mac).",
    "Orthographe allemande : les verbes courants (« gehen », « schreiben ») et beaucoup de mots composés ne sont plus soulignés à tort.",
  ] },
  { version: "0.5.4", items: [
    "Schémas comme dans PowerPoint : tapez « /schema » et choisissez parmi 14 schémas (étapes, cycle, organigramme, pyramide, frise…). Écrivez une ligne par élément, l'aperçu suit.",
    "Écran du présentateur : position en clair (« Diapositive 2 sur 5 »), zones redimensionnables, durée prévue avec un chronomètre qui passe à l'orange puis au rouge, et notes modifiables sur place.",
    "Annotations : étoiles, coches, croix, cercles, cœurs et flèches plus jolies. Double-clic pour réécrire une étiquette, glisser pour la déplacer.",
    "Encadré Typst : choisissez la taille du texte et la largeur ; agrandi, le texte grandit avec lui, sauf si vous verrouillez la taille (🔒). Les indices comme x₂ ne sont plus coupés.",
    "Écran tactile : glissez le doigt pour changer de diapositive ; les boutons sont plus gros au doigt ou au stylet.",
    "Export : polycopié des diapositives (deux par feuille, ou trois avec vos notes), et un fichier .pdfpc avec vos notes à côté du PDF.",
  ] },
  { version: "0.5.3", items: [
    "Présentation (F5) : appuyez sur G pour voir toutes les diapositives, B ou W pour un écran noir ou blanc, L pour un pointeur laser.",
    "Écran du présentateur : la diapositive en cours et la suivante en grand, vos notes en dessous, et le nombre de diapositives.",
    "Notes du présentateur et apparition pas à pas : tapez « / » puis « Note du présentateur » ou « Apparition pas à pas ».",
    "Annotez pendant la présentation (✏️ Annoter, ou la touche D) : stylo, surligneur, flèches, cadres, étiquettes et encadrés Typst écrits avec l'aperçu en direct. Agrandissez-les ou déplacez-les avec ✥.",
    "En fermant le projet, Typhiv propose de garder vos annotations dans un calque (annotations.typ). Le bouton « ✏️ Calque » de l'aperçu le montre ou le cache.",
    "L'écran du présentateur n'affiche plus de pages vides.",
    "Supprimer un projet entier depuis l'accueil : recopiez son nom pour confirmer, et le dossier part à la corbeille de l'ordinateur.",
    "« Compilation… » ne clignote plus à chaque lettre tapée et ne fait plus bouger le zoom de l'aperçu.",
    "Plusieurs textes restés en français sont traduits en anglais et en allemand.",
  ] },
  { version: "0.5.2", items: [
    "Relecture par l'IA (facultative) : dans le panneau Commentaires, elle lit tout le document et signale les phrases incompréhensibles, les passages hors contexte, les soucis de logique et les contradictions. Vous décidez pour chaque remarque.",
    "Relecture entre collègues : proposez une correction sans toucher au texte de l'auteur. Elle part avec votre prochaine version, et il l'accepte ou la refuse. Tout le monde doit avoir la 0.5.2.",
    "Assistant IA : il peut consulter la documentation de Typst sur internet. Pour tout autre site, il demande votre accord (réglable).",
    "Couleur d'un projet : cinq couleurs classiques, ou celle que vous voulez avec « Autre ».",
    "Un fichier ou un dossier créé en dehors de Typhiv apparaît tout seul dans le projet, et le dossier « build » est maintenant visible.",
    "Fermer un projet ou l'application ferme aussi sa fenêtre d'aperçu séparée.",
    "Git : la longue liste des fichiers modifiés se replie aussi en mode Simple.",
  ] },
  { version: "0.5.1", items: [
    "Accueil : « Mes projets » a le même cadre que « Épinglés », « Équipes » et les modèles.",
    "En anglais et en allemand, deux textes d'aide restés en français sont traduits (description d'une version, code d'un snippet).",
    "Mac : l'application est maintenant signée (sans compte Apple). Au premier lancement, macOS peut encore demander votre accord dans Réglages Système → Confidentialité et sécurité.",
  ] },
  { version: "0.5.0", items: [
    "Nouvel accueil : vos projets sont des couvertures de couleur avec la première page de chaque document. Une barre pour chercher, ouvrir ou créer ; clic droit sur un projet pour sa couleur et les autres actions. La vue en liste reste possible.",
    "Nouveau projet : choisissez un modèle en image, un nom et une couleur.",
    "Assistant IA plus simple : services en liste avec leur état (« Prêt », « Clé manquante »), trois cartes pour commencer, et un résumé de ce qui a changé.",
    "À l'ouverture d'un projet, ses premières pages s'affichent aussitôt, pendant que Typhiv prépare la suite. Le temps de compilation affiché est maintenant le vrai.",
    "Double-cliquez sur un fichier .typ dans l'Explorateur : il s'ouvre dans Typhiv.",
    "Les erreurs sont écrites au bout de la ligne concernée.",
    "Nouveaux raccourcis : Ctrl+B gras, Ctrl+I italique, F12 pour aller à l'origine d'une étiquette, d'une fonction ou d'un fichier. Le panneau de gauche se cache maintenant avec Ctrl+Alt+B.",
    "Loupe : restez appuyé sur une page de l'aperçu pour l'agrandir.",
    "L'aperçu suit maintenant le curseur dès le départ. Pour regarder ailleurs dans le document en continuant à écrire, cliquez sur « ⇢ Aperçu » ; un second clic le fait suivre de nouveau.",
    "Un fichier supprimé d'un projet ? Le bouton « Corbeille » apparaît dans ce projet pour le remettre à sa place.",
    "Accueil : survolez une couverture pour épingler, renommer, déplacer ou retirer le projet. « Mes projets » se replie, et la page de garde est montrée en entier, même en format portrait.",
    "Votre compte GitHub est en haut à droite de l'accueil : nom, état, changement de compte.",
    "Page « Équipes » : les projets s'affichent aussi en couvertures.",
    "Git : une longue liste de fichiers modifiés se replie, et les dossiers de cache peuvent être laissés hors des versions en un clic.",
    "Une référence comme @ann n'est plus prise pour le nom de quelqu'un.",
    "En écrivant une fonction, une bulle montre tous ses paramètres possibles. F2 renomme une étiquette ou une fonction partout dans le projet.",
    "Tapez « / » dans le texte pour insérer un titre, une liste, une image, un tableau, une formule…",
    "Tableaux visuels : remplissez une grille, ou collez directement un tableau copié depuis Excel.",
    "Formules visuelles : fractions, racines, matrices, intégrales, lettres grecques en cliquant.",
    "Exporter : « Comme la dernière fois » refait le même export en un clic (Ctrl+Maj+E).",
    "Bouton ⧉ : l'aperçu dans une fenêtre séparée, pour un deuxième écran.",
    "Présentation : l'écran du présentateur (touche P) montre la page suivante, un chronomètre et l'heure.",
    "Linux : la présentation (F5) ne fait plus planter l'application.",
  ] },
  { version: "0.4.0", items: [
    "Typhive s'appelle maintenant Typhiv, sans « e ». Vos projets, vos réglages et votre connexion GitHub ne changent pas.",
    "Si vous aviez épinglé l'application à la barre des tâches de Windows, épinglez-la de nouveau.",
    "Image ou PDF ouvert : le bouton « Remplacer… » met un autre fichier à sa place, avec le même nom. Votre document continue de marcher.",
  ] },
  { version: "0.3.9", items: [
    "Assistant IA : sa réponse et sa réflexion s'affichent en direct, avec un bouton pour l'arrêter.",
    "Assistant IA : un PDF annoté peut être joint, et l'IA lit aussi ses commentaires. Elle propose en une fois toutes les corrections sûres, et dit ce qu'elle n'a pas fait.",
    "Assistant IA : si un modèle gratuit est lent ou surchargé, un autre prend le relais tout seul.",
    "Assistant IA : il demande votre accord avant de lire un fichier non autorisé ou d'anciennes versions du projet.",
    "Assistant IA : une réponse écrite en LaTeX au lieu de Typst est refaite, et les tableaux sont plus lisibles (bouton « ⤢ Agrandir »).",
    "GitHub Models a été fermé par GitHub : il n'est plus dans la liste des services d'IA.",
    "Nouvelle page « Corbeille » sur l'accueil : retrouvez un fichier ou un dossier supprimé d'un projet et remettez-le à sa place.",
    "Accueil : les icônes de la barre de gauche se déplacent à la souris. Le panneau de gauche d'un projet s'élargit en tirant son bord.",
    "Fermer un projet est plus rapide.",
  ] },
  { version: "0.3.8", items: [
    "Assistant IA : s'il annonce une modification sans la proposer vraiment, Typhiv le relance avec plus de réflexion ; s'il ne propose toujours rien, c'est dit clairement.",
    "Assistant IA : une erreur simple (étiquette mal écrite, parenthèse oubliée…) est d'abord cherchée par Typhiv lui-même, sans internet et presque aussitôt ; l'IA n'est appelée que s'il ne trouve pas.",
    "Joindre un fichier, ouvrir un dossier ou exporter : si Windows refuse d'ouvrir sa fenêtre, Typhiv réessaie puis vous le dit, au lieu de ne rien faire.",
    "Bouton Accueil : il répond même si un enregistrement ou Git reste bloqué (Typhiv demande alors avant de fermer le projet).",
    "Assistant IA beaucoup plus rapide pour corriger, reformuler, raccourcir ou traduire un texte : une seule réponse au lieu d'une suite d'étapes. Le temps passé s'affiche pendant qu'il réfléchit, puis sous la réponse.",
    "Assistant IA : chaque proposition est compilée avant de vous être montrée. Si elle ne compile pas, l'IA la corrige (1 fois pour une demande courte, jusqu'à 3 fois sinon) ; ce qui ne compile toujours pas est écarté, et Typhiv vous dit pourquoi.",
    "Assistant IA : si le service tarde à répondre (fréquent avec les offres gratuites), Typhiv vous le dit et vous pouvez changer de modèle. La liste des modèles ne montre plus que ceux qui savent discuter.",
    "Assistant IA : il dispose d'un guide « comment coder en Typst » (tableaux, figures, maths, fonctions, mise en page…) pour faire moins d'erreurs du premier coup.",
    "Équipes : changez de compte GitHub en haut de la page « Équipes », et la page d'accueil montre seulement le nom de vos équipes.",
    "Nouveau projet dans une équipe : les modèles de l'équipe sont proposés en premier. Seuls les administrateurs (et les responsables d'une sous-équipe) les gèrent.",
    "Récents : un projet supprimé de l'ordinateur quitte la liste tout seul, et « Retirer de la liste » est maintenant retenu.",
    "Un point rouge marque chaque fichier pas encore enregistré (Ctrl+S), dans les onglets et dans le panneau Fichiers, même dans un dossier fermé.",
    "Aperçu beaucoup plus rapide pendant que vous tapez, surtout avec des images ou des paquets : Typhiv ne relit plus ce qui n'a pas changé.",
    "Panneau Fichiers plus clair : dossiers jaunes, icônes selon le type, case « Filtrer… », et l'étiquette MAIN sur le fichier principal.",
    "Connexion à GitHub : le code à 8 caractères est copié tout seul, il ne reste qu'à le coller.",
    "Équipes : une invitation à rejoindre une équipe s'affiche dans les notifications 🔔, et chaque projet dit à quelle sous-équipe il est confié.",
    "Assistant IA : il consulte maintenant le projet lui-même (il cherche, lit la documentation de Typst et essaie ses modifications avant de vous répondre), et vous voyez chaque étape. Réglable dans Réglages → Assistant IA.",
    "Assistant IA : il peut regarder une page du document pour vérifier la mise en page ; le bouton 👁 lui montre celle que vous avez sous les yeux.",
    "Erreurs de compilation : corrections en un clic 🔧 sans internet (parenthèse oubliée, nom mal écrit, image introuvable, LaTeX traduit en Typst…), et « ✨ Corriger avec l'IA » dans la bulle de l'erreur.",
    "Mode Présenter (F5) plus rapide : les pages sont préparées à l'avance, même quand vous les tournez vite, et le zoom suit votre geste.",
    "Fichiers : un projet s'ouvre avec tous ses dossiers fermés, et un nouveau fichier est créé à la racine ; la fenêtre permet de choisir un autre dossier (ou cliquez sur ＋ à côté d'un dossier).",
    "Mes modèles : un modèle supprimé ou renommé disparaît aussitôt de la page d'accueil.",
    "Fichiers de plus de 100 Mo : ils ne bloquent plus l'envoi vers GitHub. Typhiv les laisse en dehors des versions et vous le dit ; si un envoi est déjà bloqué, le bouton « Réparer l'envoi » le débloque.",
    "Git : un verrou oublié après une coupure de courant est enlevé tout seul, et un fichier de réservations abîmé n'efface plus celles des collègues.",
    "Versions : si un collègue envoie en même temps que vous, Typhiv récupère son travail et renvoie le vôtre tout seul.",
    "Assistant IA : bouton « ■ Arrêter » pour couper une réponse ; vous pouvez aussi écrire une autre question pendant qu'il réfléchit, elle remplace la première.",
    "Assistant IA : choisissez ce qu'il lit (onglets ouverts, ou fichiers que vous cochez) et voyez la taille envoyée avant chaque question.",
    "Assistant IA : annulez d'un clic une modification acceptée, ou toutes celles d'une réponse.",
    "Assistant IA : mode 🐞 « Débogage Typst », spécialisé dans les erreurs de compilation, et bouton « Expliquer » à côté de chaque erreur.",
    "Assistant IA : sélectionnez un passage puis clic droit pour le faire corriger, raccourcir ou expliquer.",
    "Assistant IA : joignez un PDF ou une image (bouton 📎, ou collez une capture d'écran) ; l'IA le lit une fois et en garde des notes.",
    "Assistant IA : citez un fichier dans votre question (« modifie conclusion.typ ») et l'IA le lit, même réglée sur le fichier ouvert.",
    "Assistant IA : moins de jetons utilisés (modèle léger pour les questions simples, anciennes modifications résumées) ; l'IA dit quand elle ne sait pas et donne des liens cliquables.",
    "Assistant IA : une modification remplie « à l'envers » par l'IA n'apparaît plus barrée en rouge : elle est montrée comme un ajout, avec un bouton pour la faire refaire.",
    "Fichiers : bouton ↻ pour relire le dossier, et mise à jour automatique en revenant dans Typhiv (une image ajoutée à la main apparaît).",
    "Propositions de chemins : toujours depuis la racine du projet (« /assets/… »), et un chemin long passe à la ligne au lieu d'être caché.",
    "Assistant IA : chaque modification proposée dit pourquoi (« Pourquoi : … ») ; si l'IA l'oublie, un bouton le lui demande.",
    "Assistant IA : la touche Entrée envoie la question (Maj+Entrée pour aller à la ligne).",
    "Assistant IA : il écrit mieux le Typst dans les équations (un mot entre guillemets, pas de LaTeX), et vous prévient s'il glisse quand même du LaTeX.",
    "Assistant IA : une modification prévue dans le mauvais fichier, ou un passage mal recopié, est retrouvée toute seule quand c'est sûr.",
    "Nouveau service d'IA : NVIDIA (modèles Nemotron), par le site officiel de NVIDIA.",
  ] },
  { version: "0.3.7", items: [
    "Nouvelle fenêtre « Git travaille… » : quand un téléchargement, un envoi ou une publication dure, vous voyez ce qui se passe et depuis combien de temps.",
    "La même fenêtre d'attente s'affiche pendant l'export d'un gros document et le téléchargement d'un modèle officiel.",
    "Les fichiers supprimés vont maintenant dans la corbeille de l'ordinateur : vous pouvez les récupérer en cas d'erreur.",
    "Le bouton Accueil referme aussi les panneaux (Snippets…) pour revenir à une page de départ dégagée.",
    "Assistant IA : la question que vous êtes en train d'écrire est gardée quand vous passez à un autre panneau (Snippets…) ou fermez Typhiv.",
    "Sous-équipes : un simple membre peut maintenant ajouter le premier rappel, modèle ou discussion.",
    "Cette fenêtre « Quoi de neuf » présente les nouveautés après chaque mise à jour (aussi dans la palette de commandes, Ctrl+K).",
  ] },
];

/** Preference that remembers the last version whose news was shown. */
export const SEEN_PREF = "newsSeen";

/** Compares two "1.2.3" numbers (missing parts are 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0), pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * News to show when version `current` starts.
 * - `seen`: last version already presented (null: never);
 * - `existing`: Typhiv was already used before (recent projects, settings…). A very first installation shows nothing;
 *   an existing user who gets this window for the first time only sees the news of this version.
 */
export function newsToShow(seen: string | null, current: string, existing: boolean, news: News[] = NEWS): News[] {
  if (seen === null) return existing ? news.filter((n) => compareVersions(n.version, current) === 0) : [];
  return news.filter((n) => compareVersions(n.version, seen) > 0 && compareVersions(n.version, current) <= 0);
}
