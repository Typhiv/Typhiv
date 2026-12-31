#import "../outils.typ": *

= Orthographe et grammaire

== L'orthographe, hors ligne

L'orthographe est vérifiée *pendant que vous écrivez*, sans internet : les dictionnaires *français, anglais et allemand* sont inclus.
Seul le texte est vérifié, pas le code.

- Les mots fautifs sont *soulignés en pointillés violets* (la grammaire en bleu). Le rouge est réservé aux erreurs qui empêchent le document de compiler. *Clic droit* (ou clic) sur un mot : les corrections proposées, *Ignorer*, *Ajouter au dictionnaire*.
- La *langue* suit votre document : `#set text(lang: "fr")`. Sans indication, c'est celle des Réglages.
- Le panneau *Orthographe* (#touche[Ctrl] + #touche[Maj] + #touche[L]) liste les fautes du fichier ouvert ; un clic y mène.
- *abc* à côté d'un fichier (panneau Fichiers) le retire de la vérification : utile pour les annexes de code ou une citation en anglais.

== Votre dictionnaire

Dans *Réglages → Langue et orthographe*, chaque langue (FR, EN, DE) a sa liste de mots ajoutés :

- *Tous mes projets* : les mots restent sur cet ordinateur ;
- *Ce projet* : les mots sont rangés dans le fichier `.typhive-dictionary.json` du projet, et *suivent le projet sur GitHub* (vos collègues en profitent).

#astuce[La *correction automatique* des fautes évidentes en tapant existe, mais elle est désactivée au départ : activez-la dans Réglages → Langue et orthographe.]

== La grammaire (en ligne, facultative)

Accords, conjugaisons, ponctuation : cochez *Vérifier aussi la grammaire* dans Réglages → Général. Elle utilise le service
*LanguageTool* par internet : le texte de votre document (sans le code) lui est envoyé.

#attention[À éviter pour un document confidentiel. Vous pouvez aussi indiquer votre propre serveur LanguageTool.]
