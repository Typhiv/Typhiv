// Dictionnaire allemand : nspell mélange les deux entrées d'un même mot (« gehen » et sa forme réservée aux mots composés, drapeau o :
// le mot était refusé) et ne connaît pas les mots composés (« Rechtschreibprüfung »). Ici, le dictionnaire est séparé en deux avant nspell,
// puis les mots composés sont vérifiés d'après les drapeaux de l'auteur : j = premier morceau, e = morceau du milieu, o + z = dernier morceau.
export interface GermanDic { /** mots qui existent seuls */ words: string; /** derniers morceaux, en minuscules, avec leurs terminaisons */ ends: string; begins: Set<string>; middles: Set<string> }

export function splitGerman(dic: string): GermanDic {
  const words: string[] = [], ends: string[] = [];
  const begins = new Set<string>(), middles = new Set<string>();
  for (const line of dic.split(/\r?\n/).slice(1)) {
    const m = /^([^\s#/]+)(?:\/([^\s#]+))?/.exec(line);
    if (!m) continue;
    const word = m[1]!, flags = m[2] ?? "";
    if (flags.includes("d")) { words.push(line); continue; } // mot interdit par l'auteur
    if (flags.includes("j")) begins.add(word);
    if (flags.includes("e")) middles.add(word);
    if (flags.includes("o")) { if (flags.includes("z")) ends.push(`${word}/${flags.replace(/[ozijkem]/g, "")}`); continue; }
    const own = flags.replace(/[ijke]/g, "");
    if (flags.includes("h") && own === "h") continue; // morceau qui n'existe pas seul (« Arbeits »)
    words.push(own ? `${word}/${own}` : word);
  }
  const text = (l: string[]) => `${l.length}\n${l.join("\n")}\n`;
  return { words: text(words), ends: text(ends), begins, middles };
}

/** Mot composé : un début, des morceaux du milieu, une fin connue. Chaque morceau a au moins deux lettres. */
export function isGermanCompound(word: string, d: Pick<GermanDic, "begins" | "middles">, isEnd: (w: string) => boolean): boolean {
  const dead = new Set<number>();
  const rest = (at: number): boolean => {
    if (dead.has(at)) return false;
    if (word.length - at >= 2 && isEnd(word.slice(at))) return true;
    for (let i = at + 2; i <= word.length - 2; i++) if (d.middles.has(word.slice(at, i)) && rest(i)) return true;
    dead.add(at);
    return false;
  };
  for (let i = 2; i <= word.length - 2; i++) if (d.begins.has(word.slice(0, i)) && rest(i)) return true;
  return false;
}
