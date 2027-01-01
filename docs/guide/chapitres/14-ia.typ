#import "../outils.typ": *
#import "../schemas.typ": *

= L'assistant IA (facultatif)

Typhiv peut demander de l'aide à une intelligence artificielle : corriger les fautes, reformuler, traduire, expliquer une erreur,
écrire un tableau, relire tout le document… L'assistant est *désactivé au départ* : rien n'est envoyé nulle part tant que vous ne l'activez pas.

== Les trois règles de l'assistant

#schema-blocs(([Il ne lit que les fichiers texte du projet ouvert], [Rien ne change sans « Accepter »], [Chaque proposition est vérifiée : elle compile]),
  couleurs: "vert", colonnes: 3, largeur: 4.6cm, hauteur: 1.6cm)

== L'activer

#etapes(
  [*Réglages → Assistant IA* → cochez *Activer l'assistant IA*.],
  [Choisissez un *service* dans la liste (voir le tableau). Les conseillés et les vôtres sont en haut, les autres sous *Autres services*. « Prêt » s'affiche quand le service accepte votre clé (Typhiv le lui demande, sans rien envoyer de votre projet). « Paramètres » : il manque quelque chose ; un clic ouvre les réglages de ce service.],
  [Collez votre *clé* (fournie gratuitement par la plupart des services) : elle est rangée dans le *trousseau sécurisé* de l'ordinateur, jamais dans vos projets.],
  [Le bouton *Assistant* apparaît dans la barre de gauche.],
)

#table(columns: (auto, 1fr), inset: 5pt, fill: (x, y) => if y == 0 { accent.lighten(85%) },
  table.header([*Type de service*], [*Exemples*]),
  [Gratuits, en ligne], [Google Gemini, OpenRouter, Groq, NVIDIA ; ou le mode « copier-coller » avec le site d'une IA, sans aucune clé.],
  [Gratuits, sur votre ordinateur], [Ollama, LM Studio : rien ne quitte l'ordinateur (il faut un ordinateur puissant).],
  [Payants], [Claude, OpenAI, DeepSeek, Mistral, Grok, Cerebras, et tout service compatible OpenAI.],
)

Options du même onglet : choix du *modèle*, mode *par étapes* (l'IA consulte le projet en plusieurs fois, 12 au plus), accès à *internet*
(documentation de Typst, Universe, forum ; tout autre site demande votre accord), *modèle léger* automatique pour les questions simples, réponses *en direct*.

== Le panneau Assistant

#grid(columns: (44%, 1fr), gutter: 1.2em,
  ecran("images/panneau-assistant.jpg", [Le panneau Assistant.]),
  [
    - En haut, la liste des *discussions* (une nouvelle par sujet).
    - Des *cartes* pour les demandes fréquentes : *Corriger les fautes*, *Améliorer ce texte*, *Relire tout le document*, *Expliquer l'erreur*.
    - *Ce que l'IA lit* : tout le projet, le fichier ouvert, ou les fichiers de votre choix.
    - 📎 joindre un PDF ou une image (un sujet, un barème, une photo de tableau) ;
      👁 montrer une page de l'aperçu ;
      🐞 mode *Débogage Typst*.
    - Si les fichiers à lire sont longs, un message vous *prévient* avant l'envoi.
    - *Changer d'IA* : cliquez sur le nom du service, tout en bas. ⚙, à côté, règle sa clé et son modèle. Ce choix vaut pour le projet ouvert, et la discussion continue.
    - #bouton[Arrêter] coupe une réponse trop longue.
    - #bouton[Écrire les consignes de ce projet pour l'IA] crée le fichier `consignes-ia.md` : « tutoie-moi », « style d'un rapport de stage »… Elles sont jointes à chaque question.
  ],
)

== Les propositions

L'IA ne modifie jamais vos fichiers directement. Elle *propose* : l'ancien texte en rouge, le nouveau en vert, directement dans l'éditeur.

#ecran("images/ia.png", [Une proposition de l'IA, à accepter ou refuser.])

- #bouton[Accepter] ou #bouton[Refuser] chaque proposition, ou *toutes* d'un coup.
- *Voir avant d'accepter* : laissez la souris sur le passage vert, ou cliquez sur #bouton[👁 Voir le rendu]. La page s'affiche telle qu'elle serait ; rien n'est encore modifié.
- Une proposition acceptée peut être *annulée* ensuite.
- Typhiv *compile chaque proposition avant de vous la montrer*. Si elle casse le document, l'IA doit la refaire ; sinon elle est retirée.
- Demande peu précise (« fais une belle mise en page ») : l'IA pose d'abord une question, avec des réponses à cliquer. Vous pouvez aussi écrire la vôtre.
- *Détails*, sous la réponse : le modèle utilisé, la durée, ce que l'IA a consulté et les erreurs rencontrées.
- Une réponse écrite en LaTeX au lieu de Typst est redemandée.
- Si l'IA veut lire un fichier que vous n'avez pas permis, ou une ancienne version, elle *demande* : #bouton[Autoriser] / #bouton[Refuser].

#savoir[Avec un service gratuit lent ou surchargé, Typhiv lance au bout de 10 secondes un second modèle du même service, et garde le premier qui répond.
  Avec un service payant, jamais deux demandes sans votre accord.]

== Signaler une réponse

Chaque réponse a un bouton *Signaler cette réponse* (contenu choquant, faux ou dangereux).

#attention[Ce que vous envoyez à un service en ligne est traité par ce service, selon ses propres règles. Pour un document confidentiel, préférez Ollama ou LM Studio.]

#pasteste[Gemini et NVIDIA ont été essayés en vrai. Claude, OpenAI, Groq, OpenRouter, Ollama et les autres ont été essayés contre une imitation seulement.]
