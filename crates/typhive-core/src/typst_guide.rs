//! « Comment coder en Typst » : guide donné à l'assistant IA pour qu'il écrive du code juste du premier coup. Les pièges
//! partent avec chaque question (courts) ; les chapitres sont lus par l'IA quand elle en a besoin (outil `typst_guide`).
//! Chaque exemple est compilé par tests/typst_guide.rs avec le Typst embarqué : le guide ne peut pas enseigner une erreur.

/// Une habitude d'un autre langage (Markdown, LaTeX, Python…) et ce qu'il faut écrire en Typst.
pub struct Pitfall {
    pub wrong: &'static str,
    pub right: &'static str,
    pub why: &'static str,
    /// Typst refuse-t-il la mauvaise version ? (Sinon elle compile, mais s'affiche de travers.)
    pub fails: bool,
}

const fn bad(wrong: &'static str, right: &'static str, why: &'static str) -> Pitfall {
    Pitfall { wrong, right, why, fails: true }
}
const fn ugly(wrong: &'static str, right: &'static str, why: &'static str) -> Pitfall {
    Pitfall { wrong, right, why, fails: false }
}

pub const PITFALLS: &[Pitfall] = &[
    ugly("**gras**", "*gras*", "pas de Markdown"),
    bad("## Titre", "== Titre", "les titres s'écrivent avec ="),
    ugly("[texte](https://typst.app)", "#link(\"https://typst.app\")[texte]", "lien"),
    bad("#let double(n) = n * 2\n#let x = #double(2)", "#let double(n) = n * 2\n#let x = double(2)", "le # sert à passer du texte au code : jamais de # quand on est déjà dans du code"),
    bad("#let x = 1\n#if x == 1 { Bonjour à tous }", "#let x = 1\n#if x == 1 [Bonjour à tous]", "du texte va entre [ ], du code entre { }"),
    bad("#table(columns: 2, Nom, Âge)", "#table(columns: 2, [Nom], [Âge])", "chaque case est un contenu entre [ ]"),
    bad("#set text(size: 12)", "#set text(size: 12pt)", "une longueur a toujours une unité : pt, mm, cm, em, %, fr"),
    bad("Prix : 5 $", "Prix : 5 \\$", "dans le texte, $ # @ * _ < ` s'écrivent avec un \\ devant pour être affichés"),
    bad("Écrire à info@exemple.", "Écrire à info\\@exemple.", "un @ dans le texte est un renvoi"),
    bad("#let n = 3\n#(\"n = \" + n)", "#let n = 3\n#(\"n = \" + str(n))", "un nombre se convertit avec str() avant d'être collé à du texte"),
    bad("#(1).len()", "#(1,).len()", "une liste d'un seul élément garde sa virgule"),
    bad("#for i in 1..3 [#i ]", "#for i in range(1, 4) [#i ]", "suite de nombres : range(début, fin non comprise)"),
    bad("#if true && false [a]", "#if true and false [a]", "and, or, not (pas && || !) ; none (pas null) ; else if (pas elif)"),
    bad("#counter(page).get()", "#context counter(page).get().first()", "compteurs, numéros de page et tailles mesurées se lisent dans un bloc context"),
    bad("#locate(loc => [page #loc.page()])", "#context [page #here().page()]", "locate(loc => …) et style(…) n'existent plus : context"),
    bad("#if 5 % 2 == 1 [impair]", "#if calc.odd(5) [impair]", "pas de % : calc.odd, calc.even, calc.rem(a, b)"),
    bad("#if calc.even(here().page()) { page[] }\nSuite", "#pagebreak(to: \"odd\", weak: true)\nSuite", "commencer sur une page impaire (droite) : Typst ajoute seul la page blanche, seulement si besoin"),
];

pub struct Chapter {
    /// Nom donné à l'IA (sans accents).
    pub id: &'static str,
    pub title: &'static str,
    pub rules: &'static str,
    pub examples: &'static [&'static str],
}

pub const CHAPTERS: &[Chapter] = &[
    Chapter {
        id: "bases",
        title: "Les trois modes : texte, code, maths",
        rules: "- Un fichier commence en mode TEXTE. `#` passe en mode code pour UNE expression, puis on revient au texte.\n\
- `[ … ]` contient du texte (un contenu) ; `{ … }` contient du code (une instruction par ligne) ; `$ … $` des maths.\n\
- Dans du code, on revient au texte avec [ ] ; dans des maths, au code avec #.\n\
- Un appel peut recevoir un contenu juste après les parenthèses : `#f(a: 1)[texte]` (aucun espace avant le crochet).\n\
- `#set` règle les valeurs par défaut jusqu'à la fin du bloc ou du fichier ; `#show` change l'affichage. Les deux se mettent AVANT ce qu'ils changent.\n\
- Types : contenu [a], texte \"a\", nombre 1 ou 1.5, longueur 2cm, liste (1, 2), dictionnaire (a: 1), none, auto, true, false.",
        examples: &[
            "#let nom = \"Léa\"\nBonjour #nom, il est #{\n  let h = 9\n  h + 1\n} heures.",
            "#{\n  set text(fill: blue)\n  [Ce texte est bleu.]\n}\nCelui-ci ne l'est pas.",
            "#let note = 5\n#if note >= 4 [Réussi] else if note >= 3 [Presque] else [Raté]",
            "#for (i, mot) in (\"un\", \"deux\").enumerate() [\n  + Élément #(i + 1) : #mot\n]",
        ],
    },
    Chapter {
        id: "texte",
        title: "Texte, listes, blocs colorés",
        rules: "- Nouveau paragraphe : une ligne vide. Aller à la ligne : ` \\` en fin de ligne.\n\
- Sous-liste : deux espaces de retrait. Numérotation : `+`.\n\
- Encadré : `block` (sur sa propre ligne) ; dans une phrase : `box` ou `highlight`.\n\
- Couleurs : red, blue, gray…, rgb(\"#1f5fbf\"), luma(230), couleur.lighten(80%).",
        examples: &[
            "- Premier point\n  - Détail\n+ Numéroté\n/ Terme: sa définition",
            "#block(fill: luma(240), inset: 10pt, radius: 4pt, width: 100%)[*À retenir.* Le texte de l'encadré.]",
            "Un mot #highlight[surligné], #underline[souligné], #strike[barré], en #smallcaps[Petites Capitales], H#sub[2]O et x#super[2].",
            "#quote(block: true, attribution: [Auteur])[Une citation.]",
        ],
    },
    Chapter {
        id: "tableaux",
        title: "Tableaux",
        rules: "- Les cases se suivent, ligne par ligne : leur nombre doit être un multiple du nombre de colonnes (les cases fusionnées comptent pour leur largeur).\n\
- `columns:` un nombre, ou des largeurs : auto (selon le contenu), 1fr (part de la place restante), 3cm.\n\
- En-tête répété en haut de chaque page : table.header. Cases fusionnées : table.cell(colspan: 2) ou rowspan.\n\
- Style réglable par case : `fill: (x, y) => …`, `align: (x, y) => …` (x = colonne, y = ligne, à partir de 0).\n\
- Pour le numéroter et le citer : le mettre dans #figure(…, caption: […]) <tab:nom>. Un long tableau dans une figure ne se coupe entre deux pages \
qu'avec `#show figure: set block(breakable: true)`.",
        examples: &[
            "#figure(\n  table(\n    columns: (auto, 1fr, 1fr),\n    align: (x, y) => if x == 0 { left } else { center },\n    fill: (x, y) => if y == 0 { luma(220) },\n    table.header[*Essai*][*Masse*][*Durée*],\n    [A], [2,5 kg], [10 s],\n    [B], [3,1 kg], [12 s],\n  ),\n  caption: [Mesures.],\n) <tab:mesures>\nVoir le @tab:mesures.",
            "#table(\n  columns: 3,\n  table.cell(colspan: 3, align: center)[*Semaine*],\n  table.cell(rowspan: 2)[Matin], [Lundi], [Mardi],\n  [Mercredi], [Jeudi],\n)",
            "#table(\n  columns: 2,\n  stroke: none,\n  table.hline(),\n  [*Nom*], [*Valeur*],\n  table.hline(stroke: 0.5pt),\n  [a], [1],\n  table.hline(),\n)",
        ],
    },
    Chapter {
        id: "figures",
        title: "Images, figures, renvois",
        rules: "- L'étiquette `<fig:nom>` se met juste APRÈS la parenthèse fermante de #figure, sur la même ligne ; on cite avec @fig:nom.\n\
- Seuls les éléments numérotés se citent : figure avec légende, titre numéroté, équation numérotée.\n\
- Chemin d'image : depuis le dossier du fichier ; avec un / au début, depuis la racine du projet.\n\
- Texte à côté d'une image : grid. Figure en haut ou en bas de page : `placement: auto`.",
        examples: &[
            "#figure(\n  image(\"/images/schema.svg\", width: 60%),\n  caption: [Le montage.],\n) <fig:montage>\nComme le montre la @fig:montage.",
            "#figure(\n  grid(\n    columns: 2,\n    gutter: 1em,\n    image(\"/images/schema.svg\"), image(\"/images/schema.svg\"),\n    [(a) Avant], [(b) Après],\n  ),\n  caption: [Deux états.],\n)",
            "#grid(\n  columns: (1fr, 2fr),\n  gutter: 1em,\n  image(\"/images/schema.svg\"),\n  [Le texte à côté de l'image.],\n)",
        ],
    },
    Chapter {
        id: "maths",
        title: "Équations",
        rules: "- Espaces après et avant les $ : équation seule sur sa ligne ; sans espaces : dans la phrase.\n\
- Les mots entre guillemets ; les unités aussi ; une virgule décimale s'écrit `2\",\"5` ou \"2,5\".\n\
- Aligner : & ; aller à la ligne : \\ . Matrice : mat(a, b; c, d) ; vecteur : vec(x, y) ; cas : cases(…).\n\
- Parenthèses qui grandissent : automatiques ; forcées : lr(…). Valeur absolue abs(x), norme norm(x).",
        examples: &[
            "$ x = (-b plus.minus sqrt(b^2 - 4 a c)) / (2 a) $",
            "#set math.equation(numbering: \"(1)\")\n$ F &= m a \\\n  &= 2 dot 9.81 \"m/s\"^2 $ <eq:force>\nD'après @eq:force.",
            "$ A = mat(1, 2; 3, 4), quad arrow(v) = vec(x, y), quad f(x) = cases(x^2 \"si\" x >= 0, 0 \"sinon\") $",
            "$ sum_(k=0)^n k = (n (n+1)) / 2, quad integral_a^b f(x) dif x, quad partial / (partial t) $",
        ],
    },
    Chapter {
        id: "fonctions",
        title: "Fonctions, variables, import",
        rules: "- `#let f(a, b: 1) = …` : a est obligatoire et donné par sa place, b a une valeur par défaut et se donne par son nom.\n\
- Le dernier contenu peut venir entre crochets : `#f[texte]`. Paramètres libres : `..reste`, puis reste.pos().\n\
- Une fonction renvoie ce que contient son bloc { } (les morceaux se collent) : `return` est rarement utile.\n\
- Une variable modifiée dans une fonction ne change pas dehors : pour compter, utiliser counter ou state, lus dans context.\n\
- `#import \"lib.typ\": f` reprend des fonctions ; `#include \"chapitre.typ\"` insère le texte. Un fichier inclus ne voit PAS les #let du fichier principal : il doit importer lui-même ce qu'il utilise.",
        examples: &[
            "#let remarque(titre: [Remarque], couleur: blue, corps) = block(\n  stroke: (left: 3pt + couleur),\n  inset: (left: 10pt, y: 4pt),\n)[*#titre.* #corps]\n#remarque[Un texte.]\n#remarque(titre: [Attention], couleur: red)[Un autre.]",
            "#let moyenne(..notes) = {\n  let n = notes.pos()\n  calc.round(n.sum() / n.len(), digits: 1)\n}\nMoyenne : #moyenne(4, 5, 5.5)",
            "#let exo = counter(\"exercice\")\n#let exercice(corps) = {\n  exo.step()\n  [*Exercice #context exo.display().* #corps]\n}\n#exercice[Calculer.]\n\n#exercice[Démontrer.]",
        ],
    },
    Chapter {
        id: "page",
        title: "Page, en-têtes, colonnes, placement",
        rules: "- `#set page(…)` au milieu du document commence une nouvelle page : le mettre en haut du fichier principal.\n\
- Numéro de page : `numbering: \"1\"` ; « 2 / 10 » : `numbering: \"1 / 1\"`. En-tête variable : `header: context …`.\n\
- Pousser à droite : `#h(1fr)` ; en bas : `#v(1fr)`. Centrer : #align(center)[…]. Poser sans décaler le texte : #place(top + right)[…].\n\
- Garder ensemble : `block(breakable: false)[…]`. Saut de page seulement si utile : `#pagebreak(weak: true)`.\n\
- Chapitre ou section toujours sur une page impaire (ou paire) : pagebreak(to: \"odd\", weak: true) (ou \"even\") juste AVANT, dans la fonction ou la règle #show qui l'affiche. La page blanche n'est ajoutée que si besoin : ne jamais tester le numéro de page, ni ajouter page[].\n\
- Cette page blanche garde l'en-tête et le numéro de page ; pour la laisser vide : set page(header: none, footer: none, foreground: none, background: none) dans le même bloc { } que le saut.",
        examples: &[
            "#set page(paper: \"a4\", margin: (x: 2.5cm, y: 2cm), numbering: \"1 / 1\", header: [Mon rapport #h(1fr) 2026])\n#set par(justify: true, leading: 0.7em)\n#set text(lang: \"fr\", size: 11pt)\nTexte.",
            "#set page(header: context {\n  if here().page() > 1 [Rapport #h(1fr) page #counter(page).display()]\n})\nPage 1\n#pagebreak()\nPage 2",
            "#align(center)[\n  #text(size: 20pt, weight: \"bold\")[Titre]\n  #v(0.5em)\n  Auteur\n]\n#columns(2, gutter: 1cm)[Première colonne. #colbreak() Seconde colonne.]",
            "#let section(titre) = {\n  {\n    set page(header: none, footer: none)\n    pagebreak(to: \"odd\", weak: true)\n  }\n  page(columns: 1)[#align(center + horizon, text(size: 30pt, titre))]\n}\n#set page(numbering: \"1\")\nCouverture\n#section[Chants de marche]\nPremier chant.",
            "#show heading.where(level: 1): it => {\n  pagebreak(to: \"odd\", weak: true)\n  it\n}\n= Un\nTexte.\n= Deux",
        ],
    },
    Chapter {
        id: "titres",
        title: "Titres, table des matières, règles d'affichage",
        rules: "- Numéroter : `#set heading(numbering: \"1.1\")` ; indispensable pour citer un titre avec @.\n\
- Titre sans numéro ni entrée dans la table : #heading(numbering: none, outlined: false)[…].\n\
- Changer l'aspect : `#show heading.where(level: 1): it => …` ; `it` est l'élément, `it.body` son texte. Pour un simple réglage : `#show heading: set text(…)`.\n\
- Dans une règle #show, réafficher `it` (ou it.body), jamais recréer le même élément : sinon boucle sans fin.",
        examples: &[
            "#set heading(numbering: \"1.1\")\n#show heading: set text(fill: rgb(\"#1f5fbf\"))\n#outline(title: [Table des matières], depth: 2, indent: auto)\n= Introduction <sec:intro>\n== But\nVoir @sec:intro.\n#heading(numbering: none, outlined: false)[Merci]",
            "#show heading.where(level: 1): it => {\n  pagebreak(weak: true)\n  block(below: 1em, text(size: 18pt, it.body))\n}\n= Chapitre",
            "#show \"Typhiv\": name => text(weight: \"bold\", name)\n#show link: underline\nTyphive et #link(\"https://typst.app\")[Typst].",
        ],
    },
    Chapter {
        id: "bibliographie",
        title: "Bibliographie et citations",
        rules: "- UN seul #bibliography par document, dans le fichier principal (fichier .bib ou .yml).\n\
- Citer : @cle ou #cite(<cle>) ; avec la page : @cle[p. 12] ; dans la phrase : #cite(<cle>, form: \"prose\").\n\
- Une clé absente du fichier est une erreur : ne jamais inventer une source.\n\
- Styles : \"ieee\", \"apa\", \"chicago-author-date\", \"mla\"…",
        examples: &["D'après @dupont2024[p. 12] et #cite(<dupont2024>, form: \"prose\").\n#bibliography(\"/refs.bib\", title: [Sources], style: \"apa\")"],
    },
    Chapter {
        id: "donnees",
        title: "Données, calculs, dessins simples",
        rules: "- csv(\"f.csv\") donne une liste de lignes de TEXTE : convertir avec float(…) ou int(…) avant de calculer.\n\
- Listes : .map(x => …), .filter(x => …), .sorted(), .sum(), .join(\", \"), .flatten(). Donner une liste à une fonction : ..liste.\n\
- Calculs : calc.round(x, digits: 2), calc.max, calc.pow, calc.sqrt. Division entière : calc.quo ; reste : calc.rem.\n\
- Dessins simples : rect, circle, line, polygon, curve. Schémas et graphiques : seulement avec un paquet déjà utilisé dans le projet, ou après l'avoir dit à l'utilisateur.",
        examples: &[
            "#let d = csv(\"/mesures.csv\")\n#table(columns: d.first().len(), ..d.flatten().map(c => [#c]))\n#let v = d.slice(1).map(l => float(l.at(1)))\nMoyenne : #calc.round(v.sum() / v.len(), digits: 2)",
            "#let notes = (\"Léa\": 5.5, \"Malik\": 5)\n#for (nom, note) in notes [- #nom : #note\n]",
            "#stack(dir: ltr, spacing: 5pt, rect(width: 2cm, height: 1cm, fill: aqua), circle(radius: 5mm), line(length: 2cm, stroke: 2pt + red))",
        ],
    },
    Chapter {
        id: "modele",
        title: "Modèle de document (gabarit)",
        rules: "- Un gabarit est une fonction qui reçoit tout le document : `#show: gabarit.with(titre: […])` en haut du fichier.\n\
- Les #set d'un gabarit agissent sur le document seulement s'ils sont dans la fonction, avant `corps`.",
        examples: &["#let rapport(titre: none, auteur: none, corps) = {\n  set page(margin: 2cm, numbering: \"1\")\n  set heading(numbering: \"1.\")\n  align(center)[\n    #text(size: 18pt, weight: \"bold\", titre)\n\n    #auteur\n  ]\n  corps\n}\n#show: rapport.with(titre: [Mon rapport], auteur: [Léa])\n= Début\nTexte."],
    },
];

/// Partie jointe à chaque question : les pièges, en une ligne chacun.
pub fn pitfalls_text() -> String {
    let one = |s: &str| s.replace('\n', " ⏎ ");
    let mut s = String::from("Pièges de Typst (n'écris PAS → écris ; ⏎ = retour à la ligne) :\n");
    for p in PITFALLS {
        s.push_str(&format!("- `{}` → `{}` ({})\n", one(p.wrong), one(p.right), p.why));
    }
    s
}

/// Liste des chapitres, pour l'outil `typst_guide`.
pub fn topics() -> String {
    CHAPTERS.iter().map(|c| format!("{} ({})", c.id, c.title)).collect::<Vec<_>>().join(", ")
}

/// Un chapitre du guide ; nom inconnu : la liste des chapitres.
pub fn chapter(id: &str) -> String {
    let q = id.trim().to_lowercase();
    let Some(c) = CHAPTERS.iter().find(|c| c.id == q) else {
        return format!("Chapitre inconnu. Chapitres : {}", topics());
    };
    let mut s = format!("{}\n{}\nExemples (ils compilent tels quels) :\n", c.title, c.rules);
    for e in c.examples {
        s.push_str(&format!("```typst\n{e}\n```\n"));
    }
    s
}
