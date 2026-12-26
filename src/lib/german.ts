// German dictionary: nspell mixes the two entries of one word ("gehen" and its form reserved for compound words, flag o:
// the word was rejected) and does not know compound words ("Rechtschreibprüfung"). Here, the dictionary is split in two before nspell,
// then compound words are checked according to the author's flags: j = first piece, e = middle piece, o + z = last piece.
export interface GermanDic { /** words that exist on their own */ words: string; /** last pieces, in lower case, with their endings */ ends: string; begins: Set<string>; middles: Set<string> }

export function splitGerman(dic: string): GermanDic {
  const words: string[] = [], ends: string[] = [];
  const begins = new Set<string>(), middles = new Set<string>();
  for (const line of dic.split(/\r?\n/).slice(1)) {
    const m = /^([^\s#/]+)(?:\/([^\s#]+))?/.exec(line);
    if (!m) continue;
    const word = m[1]!, flags = m[2] ?? "";
    if (flags.includes("d")) { words.push(line); continue; } // word forbidden by the author
    if (flags.includes("j")) begins.add(word);
    if (flags.includes("e")) middles.add(word);
    if (flags.includes("o")) { if (flags.includes("z")) ends.push(`${word}/${flags.replace(/[ozijkem]/g, "")}`); continue; }
    const own = flags.replace(/[ijke]/g, "");
    if (flags.includes("h") && own === "h") continue; // piece that does not exist on its own ("Arbeits")
    words.push(own ? `${word}/${own}` : word);
  }
  const text = (l: string[]) => `${l.length}\n${l.join("\n")}\n`;
  return { words: text(words), ends: text(ends), begins, middles };
}

/** Compound word: a start, middle pieces, a known end. Each piece has at least two letters. */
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
