#import "../outils.typ": *

= Exporter et les outils

== Le menu Exporter

#grid(columns: (42%, 1fr), gutter: 1.2em, align: top,
  ecran("images/menu-exporter.jpg", [Le menu Exporter.]),
  [
    #tableau(titres: ([Choix], [Résultat]),
      ([✓ Prêt à rendre ?], [Vérifie le document avant de l'exporter (voir plus bas).]),
      ([PDF — enregistrer sous…], [Le PDF où vous voulez.]),
      ([PDF — dossier build/], [Le PDF dans le dossier `build/` du projet, sans question.]),
      ([PDF/A], [Un PDF pour l'archivage (exigé par certaines écoles et administrations).]),
      ([PDF accessible (PDF/UA)…], [Un PDF lisible par un lecteur d'écran (voir plus bas).]),
      ([Un PDF par personne…], [Le publipostage : bulletins, invitations, attestations (voir plus bas).]),
      ([Images PNG / SVG], [Une image par page.]),
      ([PowerPoint, Word ou Excel…], [Le document dans un format Office (voir plus bas).]),
      ([Polycopiés], [Pour les présentations (chapitre précédent).]),
    )
  ],
)

#astuce[#touche[Ctrl] + #touche[Maj] + #touche[E] refait le *dernier export* (même format, même endroit), sans aucune question.]

== Un PDF par personne (publipostage)

Un document et un tableau Excel donnent un PDF par ligne du tableau : bulletins, invitations, attestations…

#etapes(
  [#bouton[⬇ Exporter] → *Un PDF par personne (publipostage)…*, puis choisissez le tableau (Excel ou CSV). Sa première ligne contient les noms des colonnes.],
  [Dans le panneau Format, cliquez sur une colonne : elle se pose dans le texte, par exemple `«Prénom»`.],
  [Les flèches ◀ ▶ montrent le document de chaque personne dans l'aperçu.],
  [#bouton[Créer les PDF…] : toutes les lignes ou seulement certaines, et le nom de chaque fichier. Typhiv signale avant les cases vides.],
)

Les PDF vont dans un dossier neuf ; rien n'est remplacé, rien n'est envoyé sur internet. Le tableau n'est pas copié dans le projet.

== Un PDF accessible (PDF/UA)

Une personne aveugle peut écouter ce PDF avec un lecteur d'écran ; des écoles et des administrations le demandent.
#bouton[⬇ Exporter] → *PDF accessible (PDF/UA)…* : Typhiv montre chaque image sans description. Écrivez une phrase à côté, puis #bouton[Ajouter au document].
Quand tout y est, enregistrez le PDF.

#attention[Une formule est décrite par son écriture dans le code (« x^2 »), ajoutée seulement dans le PDF. Pour une formule importante, mieux vaut l'expliquer aussi dans le texte.]

== Vers PowerPoint, Word ou Excel

#bouton[⬇ Exporter] → *PowerPoint, Word ou Excel…*

#tableau(titres: ([Format], [Ce que vous obtenez]),
  ([PowerPoint, textes modifiables], [Une diapositive par page. Textes, photos, tableaux et formes simples sont de vrais objets PowerPoint ; formules et dessins compliqués restent en image.]),
  ([PowerPoint, identique au PDF], [Chaque diapositive est une image : rien ne bouge, mais rien ne se modifie.]),
  ([Word], [Titres, listes, tableaux, notes, liens et formules modifiables. La police, les marges, les en-têtes, les numéros de page, les bordures et les fonds de couleur suivent votre document ; les coupures de page peuvent changer un peu. *Comme mon modèle Word* : choisissez un fichier Word de votre école ou de votre entreprise, l'export prend ses polices, ses couleurs, ses titres, ses marges, son logo et ses en-têtes. Son texte n'est pas repris.]),
  ([Excel], [Chaque tableau du document dans sa feuille, avec de vrais nombres.]),
)

Les notes du présentateur et les vidéos MP4 vont aussi dans le fichier PowerPoint. Il n'y a pas d'export vers LaTeX.

== Importer un document

Sur la page d'accueil, *glissez le fichier dans la fenêtre*. Ou, sur l'accueil et dans le menu #bouton[Dossier], *Importer un document…* : Typhiv accepte Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), PDF et LaTeX (`.tex`).

#etapes(
  [Choisissez le fichier, puis l'aspect : *Comme l'original*, ou *Mise en page propre* (simple et soignée).],
  [Typhiv crée un *nouveau projet* : le texte dans `main.typ`, la mise en page dans `style.typ`. Votre fichier n'est jamais modifié.],
  [Un *bilan* dit ce qui est à vérifier : une police absente, un graphique à refaire, une commande LaTeX inconnue…],
)

#attention[Un PDF ne dit pas ce qui est un titre ou un tableau : Typhiv le devine. Si vous avez le fichier Word, PowerPoint ou LaTeX d'origine, partez plutôt de lui.]

#astuce[Dans un Word importé, les renvois (« voir Figure 2 », « page 5 ») et la table des matières restent vivants : ils suivent le texte. Les commentaires, les dessins et les graphiques d'Office ne sont pas repris ; le bilan le dit.]

Tout se fait sur votre ordinateur, sans internet.

== Prêt à rendre ?

Avant de rendre un devoir ou d'envoyer un rapport, cette vérification passe en revue le document :

#ecran("images/pret.png", [La fenêtre « Prêt à rendre ? ».], largeur: 80%)

- *Erreurs de compilation* ;
- *Références introuvables* (`@fig:…` qui ne mène nulle part) ;
- *Sources à compléter* : auteur, titre ou année qui manque, site web sans date de consultation, source écrite deux fois ou jamais citée ;
- *Choses encore à faire* : les `TODO` oubliés ;
- *Passages surlignés* restés dans le texte ;
- *Figures sans légende* ;
- *Versions de langue vides* (un document en plusieurs langues dont une partie n'est pas écrite).

Un clic sur une ligne amène à l'endroit concerné.

== Le menu Outils

#ecran("images/menu-outils.jpg", [La fenêtre Outils.], largeur: 85%)

#tableau(titres: ([Outil], [À quoi il sert]),
  ([Archive zip], [Tout le projet en un fichier `.zip` (avec ou sans l'historique Git), pour l'envoyer par mail. Et l'inverse : importer un zip.]),
  ([Modèle de projet], [*Enregistrer comme modèle…* pour repartir de ce projet ; *Gérer mes modèles…*]),
  ([Paquets Typst hors ligne], [Télécharger d'avance les paquets utilisés par le projet (avant un voyage). Si tout est déjà là, Typhiv le dit.]),
  ([Sauvegardes], [Les 20 dernières copies automatiques du projet ; #bouton[Sauvegarder maintenant] ; remettre une copie.]),
  ([Vérifier les fichiers], [Fichiers introuvables, fichiers « probablement utilisés », fichiers que rien n'utilise ; aperçu de chacun, suppression d'une sélection.]),
  ([Alléger les grosses images], [Copies réduites (1600 pixels au plus) dans `images-reduites/`, sans toucher aux originaux.]),
  ([Polices disponibles], [La liste des polices utilisables. Déposez des `.ttf` / `.otf` dans le dossier `fonts/` du projet pour en ajouter.]),
)
