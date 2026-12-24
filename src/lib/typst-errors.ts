// Traduction (au mieux) des messages d'erreur de Typst, qui sont en anglais.
// Chaque règle reconnaît une forme de message ; les messages inconnus restent en anglais.
// Dans une règle : $1 = repris tel quel (un nom, du code), %1 = mots de Typst traduits (WORDS).
import type { UiLang } from "../i18n";

/**
 * Mots de Typst dans ses messages (« expected colon, found string ») : [français, allemand], avec le signe quand il y en a un.
 * Un mot absent reste en anglais. Noms repris de typst-syntax (kind.rs) et des types de Typst.
 */
export const WORDS: Record<string, [string, string]> = {
  "end of tokens": ["fin du texte", "Textende"], "syntax error": ["erreur de syntaxe", "Syntaxfehler"],
  "line comment": ["commentaire", "Kommentar"], "block comment": ["commentaire /* … */", "Kommentar /* … */"], markup: ["texte", "Text"], text: ["texte", "Text"],
  space: ["espace", "Leerzeichen"], "line break": ["retour à la ligne", "Zeilenumbruch"], "paragraph break": ["fin de paragraphe", "Absatzende"],
  "escape sequence": ["caractère protégé par \\", "mit \\ geschütztes Zeichen"], "smart quote": ["guillemet", "Anführungszeichen"],
  "strong content": ["texte en gras", "fetter Text"], "emphasized content": ["texte en italique", "kursiver Text"],
  "raw block": ["bloc de code", "Codeblock"], "raw delimiter": ["accent grave (`)", "Backtick (`)"], link: ["lien", "Link"], label: ["étiquette", "Label"],
  reference: ["renvoi (@)", "Verweis (@)"], heading: ["titre", "Überschrift"], "heading marker": ["signe de titre (=)", "Überschriftzeichen (=)"],
  "list item": ["élément de liste", "Listeneintrag"], "list marker": ["signe de liste (-)", "Listenzeichen (-)"],
  "enum item": ["élément de liste numérotée", "Eintrag einer nummerierten Liste"], "enum marker": ["signe de liste numérotée (+)", "Nummerierungszeichen (+)"],
  "term marker": ["signe de définition (/)", "Definitionszeichen (/)"], equation: ["formule", "Formel"], math: ["formule", "Formel"], "math text": ["texte de formule", "Formeltext"],
  hash: ["dièse (#)", "Raute (#)"], "opening brace": ["accolade ouvrante ({)", "öffnende geschweifte Klammer ({)"], "closing brace": ["accolade fermante (})", "schließende geschweifte Klammer (})"],
  "opening bracket": ["crochet ouvrant ([)", "öffnende eckige Klammer ([)"], "closing bracket": ["crochet fermant (])", "schließende eckige Klammer (])"],
  "opening paren": ["parenthèse ouvrante", "öffnende runde Klammer"], "closing paren": ["parenthèse fermante", "schließende runde Klammer"],
  comma: ["virgule (,)", "Komma (,)"], semicolon: ["point-virgule (;)", "Semikolon (;)"], colon: ["deux-points (:)", "Doppelpunkt (:)"],
  star: ["étoile (*)", "Sternchen (*)"], underscore: ["tiret bas (_)", "Unterstrich (_)"], "dollar sign": ["dollar ($)", "Dollarzeichen ($)"],
  plus: ["plus (+)", "Plus (+)"], minus: ["moins (-)", "Minus (-)"], slash: ["barre oblique (/)", "Schrägstrich (/)"], hat: ["accent circonflexe (^)", "Zirkumflex (^)"],
  dot: ["point (.)", "Punkt (.)"], "equals sign": ["signe égal (=)", "Gleichheitszeichen (=)"], "equality operator": ["double égal (==)", "doppeltes Gleichheitszeichen (==)"],
  "inequality operator": ["signe différent (!=)", "Ungleichheitszeichen (!=)"], "less-than operator": ["signe inférieur (<)", "Kleiner-als-Zeichen (<)"],
  "less-than or equal operator": ["signe inférieur ou égal (<=)", "Kleiner-gleich-Zeichen (<=)"], "greater-than operator": ["signe supérieur (>)", "Größer-als-Zeichen (>)"],
  "greater-than or equal operator": ["signe supérieur ou égal (>=)", "Größer-gleich-Zeichen (>=)"], "add-assign operator": ["signe +=", "Zeichen +="],
  "subtract-assign operator": ["signe -=", "Zeichen -="], "multiply-assign operator": ["signe *=", "Zeichen *="], "divide-assign operator": ["signe /=", "Zeichen /="],
  dots: ["deux points de suite (..)", "zwei Punkte (..)"], arrow: ["flèche (=>)", "Pfeil (=>)"], root: ["racine (√)", "Wurzel (√)"], "exclamation mark": ["point d'exclamation (!)", "Ausrufezeichen (!)"],
  operator: ["opérateur", "Operator"], keyword: ["mot-clé", "Schlüsselwort"], expression: ["expression", "Ausdruck"], code: ["code", "Code"],
  identifier: ["nom (de variable ou de fonction)", "Name (einer Variable oder Funktion)"], "numeric value": ["nombre avec unité", "Zahl mit Einheit"],
  "code block": ["bloc de code { }", "Codeblock { }"], "content block": ["bloc de contenu [ ]", "Inhaltsblock [ ]"], group: ["groupe entre parenthèses", "Gruppe in Klammern"],
  "named pair": ["paire « nom: valeur »", "Paar „Name: Wert“"], "keyed pair": ["paire « clé: valeur »", "Paar „Schlüssel: Wert“"],
  "unary expression": ["expression", "Ausdruck"], "binary expression": ["expression", "Ausdruck"], "field access": ["accès à un champ", "Feldzugriff"],
  "function call": ["appel de fonction", "Funktionsaufruf"], "call arguments": ["arguments", "Argumente"], argument: ["argument", "Argument"], "argument list": ["liste d'arguments", "Argumentliste"], block: ["bloc", "Block"],
  spread: ["étalement (..)", "Entpacken (..)"], closure: ["fonction", "Funktion"], pattern: ["modèle de variables", "Muster"], "destructuring pattern": ["modèle de variables", "Muster"],
  "import items": ["éléments à importer", "zu importierende Elemente"], "semicolon or line break": ["point-virgule (;) ou retour à la ligne", "Semikolon (;) oder Zeilenumbruch"],
  // Types de valeurs
  boolean: ["vrai / faux (true, false)", "Wahrheitswert (true, false)"], integer: ["nombre entier", "ganze Zahl"], float: ["nombre à virgule", "Kommazahl"], number: ["nombre", "Zahl"],
  decimal: ["nombre décimal exact", "exakte Dezimalzahl"], length: ["longueur (2cm, 10pt…)", "Länge (2cm, 10pt …)"], "relative length": ["longueur ou pourcentage (2cm, 50%…)", "Länge oder Prozentwert (2cm, 50% …)"],
  ratio: ["pourcentage", "Prozentwert"], fraction: ["fraction (1fr)", "Bruchteil (1fr)"], angle: ["angle (90deg)", "Winkel (90deg)"], string: ['texte entre guillemets ("…")', 'Text in Anführungszeichen ("…")'],
  bytes: ["octets", "Bytes"], content: ["contenu entre crochets [ ]", "Inhalt in eckigen Klammern [ ]"], styles: ["styles", "Stile"], array: ["liste de valeurs ( , )", "Liste von Werten ( , )"], dictionary: ["dictionnaire (nom: valeur)", "Wörterbuch (Name: Wert)"],
  function: ["fonction", "Funktion"], arguments: ["arguments", "Argumente"], type: ["type", "Typ"], module: ["module", "Modul"], path: ["chemin de fichier", "Dateipfad"], color: ["couleur", "Farbe"], gradient: ["dégradé", "Farbverlauf"], tiling: ["motif", "Muster"],
  stroke: ["trait", "Linie"], alignment: ["alignement (left, center…)", "Ausrichtung (left, center …)"], direction: ["direction (ltr, ttb…)", "Richtung (ltr, ttb …)"], symbol: ["symbole", "Symbol"], version: ["version", "Version"],
  datetime: ["date", "Datum"], duration: ["durée", "Dauer"], selector: ["sélecteur", "Selektor"], regex: ["expression régulière", "regulärer Ausdruck"], location: ["emplacement", "Position"], counter: ["compteur", "Zähler"], state: ["état", "Zustand"],
  or: ["ou", "oder"], and: ["et", "und"],
};

/** « comma, integer, or `none` » mot à mot ; ce qui est entre ` ou " est du code : gardé tel quel. */
export function things(s: string, lang: "fr" | "de"): string {
  const word = (w: string) => WORDS[w]?.[lang === "fr" ? 0 : 1];
  const whole = word(s.trim());
  if (whole) return whole;
  return s.replace(/"(?:[^"\\]|\\.)*"|`[^`]*`|,? (?:or|and) |, |[^,"`]+?(?=,? (?:or|and) |, |["`]|$)/g, (part) => {
    if (/^["`]/.test(part)) return part;
    const link = /^,? (or|and) $/.exec(part);
    if (link) return ` ${word(link[1]!)} `;
    const m = /^(\s*)(.*?)(\s*)$/s.exec(part)!;
    return m[1] + (word(m[2]!) ?? m[2]) + m[3];
  });
}

interface Rule { re: RegExp; fr: string; de: string }

const R = (re: RegExp, fr: string, de: string): Rule => ({ re, fr, de });

const RULES: Rule[] = [
  // Messages de Typhiv (guard.rs) : document qui dévore la mémoire.
  R(/^document stopped: it was using too much memory.*$/, "document arrêté : il utilisait trop de mémoire (un tableau, un texte ou une fonction qui grandit sans fin)", "Dokument angehalten: Es verbrauchte zu viel Speicher (eine Tabelle, ein Text oder eine Funktion, die endlos wächst)"),
  R(/^document not compiled: last time, it filled the memory.*$/, "document pas compilé : la dernière fois, il a rempli la mémoire et Typhiv a dû se relancer. Modifiez le passage en cause pour réessayer", "Dokument nicht kompiliert: Beim letzten Mal füllte es den Speicher, und Typhiv musste neu starten. Ändern Sie die betreffende Stelle, um es erneut zu versuchen"),
  R(/^unknown variable: (.+)$/, "variable inconnue : $1", "unbekannte Variable: $1"),
  R(/^unexpected argument: (.+)$/, "argument inattendu : $1", "unerwartetes Argument: $1"),
  R(/^missing argument: (.+)$/, "argument manquant : $1", "fehlendes Argument: $1"),
  R(/^unexpected argument$/, "argument inattendu", "unerwartetes Argument"),
  R(/^file not found \(searched at (.+)\)$/, "fichier introuvable (cherché à l'emplacement : $1)", "Datei nicht gefunden (gesucht in: $1)"),
  R(/^failed to load file \(.*?\)$/, "impossible de lire le fichier", "Datei konnte nicht gelesen werden"),
  R(/^failed to decode image \((.+)\)$/, "image illisible ($1)", "Bild nicht lesbar ($1)"),
  R(/^failed to load image.*$/, "impossible de charger l'image", "Bild konnte nicht geladen werden"),
  R(/^failed to download package \((.+)\)$/, "échec du téléchargement du paquet ($1) — vérifie ta connexion internet", "Paket konnte nicht heruntergeladen werden ($1) — prüfe deine Internetverbindung"),
  R(/^package not found \(searched for (.+)\)$/, "paquet introuvable ($1)", "Paket nicht gefunden ($1)"),
  R(/^cannot loop over (.+)$/, "impossible de parcourir avec #for : %1", "mit #for nicht durchlaufbar: %1"),
  R(/^cannot spread (.+) into (.+)$/, "« .. » impossible : %1 dans %2", "„..“ nicht möglich: %1 in %2"),
  R(/^cannot destructure (.+)$/, "impossible de séparer en plusieurs variables : %1", "nicht in mehrere Variablen zerlegbar: %1"),
  R(/^cannot (break|continue) outside of loop$/, "« $1 » n'a de sens que dans une boucle", "„$1“ ist nur in einer Schleife möglich"),
  R(/^cannot return outside of function$/, "« return » n'a de sens que dans une fonction", "„return“ ist nur in einer Funktion möglich"),
  R(/^cannot assign to this expression$/, "impossible de donner une valeur à cette expression", "diesem Ausdruck kann kein Wert zugewiesen werden"),
  R(/^cyclic import$/, "deux fichiers s'importent l'un l'autre", "zwei Dateien importieren sich gegenseitig"),
  R(/^not enough arguments$/, "il manque des arguments", "es fehlen Argumente"),
  R(/^expected expression$/, "une expression est attendue", "Ausdruck erwartet"),
  R(/^expected (.+), found (.+)$/, "attendu : %1 ; trouvé : %2", "erwartet: %1; gefunden: %2"),
  R(/^expected (.+)$/, "il manque ici : %1", "hier fehlt: %1"),
  R(/^unclosed delimiter$/, "parenthèse, crochet ou accolade non fermé", "nicht geschlossene Klammer (die schließende Klammer fehlt)"),
  R(/^unclosed string$/, "chaîne de caractères non fermée (il manque un guillemet)", "nicht geschlossene Zeichenkette (Anführungszeichen fehlt)"),
  R(/^unclosed label$/, "étiquette non fermée (il manque un >)", "nicht geschlossenes Label (> fehlt)"),
  R(/^unclosed raw text$/, "bloc de code non fermé (il manque un ` )", "nicht geschlossener Codeblock (` fehlt)"),
  R(/^unclosed block comment$/, "commentaire /* … */ non fermé", "nicht geschlossener Blockkommentar /* … */"),
  R(/^unclosed equation$/, "formule non fermée (il manque un $)", "nicht geschlossene Formel ($ fehlt)"),
  R(/^unexpected end of block comment$/, "fin de commentaire inattendue", "unerwartetes Ende des Kommentars"),
  R(/^unexpected (closing .+)$/, "en trop ici : %1", "hier zu viel: %1"),
  R(/^unexpected (.+)$/, "inattendu ici : %1", "hier unerwartet: %1"),
  R(/^invalid number suffix: (.+)$/, "suffixe de nombre invalide : $1", "ungültiges Zahlensuffix: $1"),
  R(/^invalid (.+)$/, "valeur invalide : %1", "ungültiger Wert: %1"),
  R(/^cannot add (.+) and (.+)$/, "impossible d'additionner : %1 et %2", "Addieren nicht möglich: %1 und %2"),
  R(/^cannot subtract (.+) from (.+)$/, "soustraction impossible : %2 moins %1", "Subtrahieren nicht möglich: %2 minus %1"),
  R(/^cannot multiply (.+) with (.+)$/, "multiplication impossible : %1 par %2", "Multiplizieren nicht möglich: %1 mal %2"),
  R(/^cannot divide (.+) by (.+)$/, "division impossible : %1 par %2", "Teilen nicht möglich: %1 durch %2"),
  R(/^cannot compare (.+) with (.+)$/, "comparaison impossible : %1 avec %2", "Vergleich nicht möglich: %1 mit %2"),
  R(/^cannot access (.+)$/, "accès impossible à $1", "Zugriff auf $1 nicht möglich"),
  R(/^cannot mutate a temporary value$/, "impossible de modifier une valeur temporaire", "ein temporärer Wert kann nicht verändert werden"),
  R(/^division by zero$/, "division par zéro", "Division durch null"),
  R(/^label `<(.+)>` does not exist in the document$/, "l'étiquette <$1> n'existe pas dans le document", "das Label <$1> existiert im Dokument nicht"),
  R(/^label `<(.+)>` occurs multiple times in the document$/, "l'étiquette <$1> apparaît plusieurs fois dans le document", "das Label <$1> kommt mehrfach im Dokument vor"),
  R(/^cannot reference (.+)$/, "impossible de faire référence à $1", "Verweis auf $1 nicht möglich"),
  R(/^unknown font family: (.+)$/, "police inconnue : $1 (une autre sera utilisée)", "unbekannte Schriftfamilie: $1 (eine andere wird verwendet)"),
  R(/^dictionary does not contain key (.+)$/, "le dictionnaire ne contient pas la clé $1", "das Dictionary enthält den Schlüssel $1 nicht"),
  R(/^array index out of bounds \(index: (.+), len: (.+)\)$/, "indice hors limites (indice : $1, taille : $2)", "Index außerhalb des Bereichs (Index: $1, Länge: $2)"),
  R(/^type (.+) has no method `(.+)`$/, "le type $1 n'a pas de méthode « $2 »", "der Typ $1 hat keine Methode „$2“"),
  R(/^maximum function call depth exceeded$/, "profondeur maximale d'appels de fonctions dépassée (boucle infinie ?)", "maximale Aufruftiefe überschritten (Endlosschleife?)"),
  R(/^maximum show rule depth exceeded$/, "profondeur maximale des règles show dépassée (boucle infinie ?)", "maximale Tiefe der Show-Regeln überschritten (Endlosschleife?)"),
  R(/^layout did not converge within 5 attempts$/, "la mise en page ne se stabilise pas (5 essais)", "das Layout konvergiert nicht (5 Versuche)"),
  R(/^panicked with: (.+)$/, "erreur : $1", "Fehler: $1"),
  R(/^can only be used when context is known \(try wrapping this in a `context` expression\)$/, "utilisable seulement dans un contexte (essaie de l'entourer de #context)", "nur im Kontext verwendbar (versuche, es in #context zu setzen)"),
  R(/^the document is empty$/, "le document est vide", "das Dokument ist leer"),
  R(/^this function is deprecated.*$/, "cette fonction est obsolète", "diese Funktion ist veraltet"),
  R(/^no text within (.+)$/, "rien entre : %1", "nichts zwischen: %1"),
  R(/^this (.+) is empty$/, "vide : %1", "leer: %1"),
  R(/^unknown (.+): (.+)$/, "inconnu (%1) : $2", "unbekannt (%1): $2"),
  R(/^no such (.+)$/, "introuvable : %1", "nicht gefunden: %1"),
];

/** Astuces. Une phrase à moitié traduite (« essaie adding a space ») se lit plus mal que l'original : seulement des formes entières. */
const HINTS: Rule[] = [
  R(/^if you meant to display multiple (.+), try wrapping them in `\[\]`$/, "si tu voulais afficher plusieurs $1, entoure-les de crochets [ ]", "wenn du mehrere $1 anzeigen wolltest, setze sie in eckige Klammern [ ]"),
  R(/^did you mean (.+)\?$/, "voulais-tu dire $1 ?", "meintest du $1?"),
  R(/^error occurred in this call of function `(.+)`$/, "l'erreur vient de cet appel de la fonction « $1 »", "der Fehler stammt aus diesem Aufruf der Funktion „$1“"),
  R(/^try wrapping this in a `context` expression$/, "essaie de l'entourer de `context`", "versuche, es in `context` zu setzen"),
  R(/^try wrapping your code in a markup block \(`\[ \]`\)$/, "essaie de mettre ce texte entre crochets [ ]", "versuche, diesen Text in eckige Klammern [ ] zu setzen"),
  R(/^try adding a space before the parentheses$/, "essaie d'ajouter une espace avant la parenthèse", "versuche, ein Leerzeichen vor die Klammer zu setzen"),
  R(/^try removing the `#`$/, "essaie d'enlever le `#`", "versuche, das `#` zu entfernen"),
  R(/^you are already in code mode$/, "le `#` est inutile ici : c'est déjà du code", "das `#` ist hier unnötig: das ist schon Code"),
  R(/^the preceding hash is causing this to parse in code mode$/, "à cause du `#` juste avant, Typst lit ceci comme du code", "wegen des `#` davor liest Typst dies als Code"),
  R(/^try escaping the preceding hash: `(.+)`$/, "pour écrire un vrai dièse : `$1`", "für ein echtes Rautezeichen: `$1`"),
  R(/^try using a backslash escape: (.+)$/, "essaie avec une barre oblique inverse : $1", "versuche es mit einem Backslash: $1"),
  R(/^try using a floating point number$/, "essaie avec un nombre à virgule", "versuche es mit einer Kommazahl"),
  R(/^(?:try|use) (`[^`]+`)(?: instead)?$/, "essaie $1", "versuche $1"),
  R(/^use forward slashes instead: (`.+`)$/, "écris le chemin avec des barres / : $1", "schreibe den Pfad mit Schrägstrichen /: $1"),
  R(/^a length needs a unit - did you mean (.+)\?$/, "une longueur a besoin d'une unité : voulais-tu dire $1 ?", "eine Länge braucht eine Einheit: meintest du $1?"),
  R(/^to render the (?:dots|colon) as text, .*: (`.+`)$/, "pour l'écrire comme du texte : $1", "um es als Text zu schreiben: $1"),
  R(/^labels can only be applied in markup mode$/, "une étiquette se met dans le texte, pas dans le code", "ein Label gehört in den Text, nicht in den Code"),
  R(/^there may not be any spaces before the argument list$/, "pas d'espace entre le nom de la fonction et sa parenthèse", "kein Leerzeichen zwischen Funktionsname und Klammer"),
  R(/^only the last label is used, the rest are ignored$/, "seule la dernière étiquette compte, les autres sont ignorées", "nur das letzte Label zählt, die anderen werden ignoriert"),
  R(/^cannot access files outside of the .+ sandbox$/, "seuls les fichiers du dossier du projet peuvent être lus", "nur Dateien im Projektordner können gelesen werden"),
];

function apply(rules: Rule[], msg: string, lang: UiLang): string | null {
  if (lang === "en") return null;
  const m = msg.trim();
  for (const r of rules) {
    const g = r.re.exec(m);
    if (g) return (lang === "fr" ? r.fr : r.de).replace(/([$%])(\d)/g, (_, k: string, i: string) => { const x = g[Number(i)] ?? ""; return k === "%" ? things(x, lang) : x; });
  }
  return null;
}

export interface Translated { text: string; original: string | null }

/** Message d'erreur dans la langue de l'application. `original` n'est renseigné que si une traduction a été trouvée. */
/** Document arrêté ou mis en pause parce qu'il remplissait la mémoire (guard.rs). */
export const isGreedy = (msg: string) => /^document (stopped: it was using too much memory|not compiled: last time, it filled)/.test(msg);

export function translateDiag(msg: string, lang: UiLang): Translated {
  // Calque d'annotations laissé de côté par le moteur (LAYER_IGNORED, engine.rs) : l'erreur de Typst suit, traduite aussi.
  const layer = /^annotations ignored: ([\s\S]*)$/.exec(msg);
  if (layer) {
    const why = translateDiag(layer[1]!, lang);
    const intro = lang === "fr" ? "Annotations laissées de côté, le document est fait sans elles" : lang === "de" ? "Anmerkungen ausgelassen, das Dokument wird ohne sie erstellt" : "Annotations left out, the document is made without them";
    return { text: `${intro}${lang === "fr" ? " :" : ":"} ${why.text}`, original: why.original };
  }
  const t = apply(RULES, msg, lang);
  return t ? { text: t.charAt(0).toUpperCase() + t.slice(1), original: msg } : { text: msg, original: null };
}

export function translateHint(msg: string, lang: UiLang): Translated {
  const t = apply(HINTS, msg, lang);
  return t ? { text: t, original: msg } : { text: msg, original: null };
}
