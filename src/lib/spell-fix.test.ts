// Seen by the user (25 Dec 2026): correcting "composéeeee" added letters instead of replacing the word.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { checkGrammar, checkSpelling } from "../spell-actions";
import { useStore } from "../store";
import { followFaults, type Fault } from "./spell";
import { makeSpeller, proposals, soundsLike } from "./speller";

const g = (text: string, word: string): Fault => { const from = text.indexOf(word); return { from, to: from + word.length, word, lang: "fr", grammar: { message: "Accord", replacements: ["composée"], rule: "A" } }; };

describe("remarques de grammaire pendant qu'on écrit", () => {
  const was = "La pièce composé au moins";
  it("lettres ajoutées au mot, collées avant ou dedans : la remarque disparaît", () => {
    for (const now of ["La pièce composéeeee au moins", "La pièce xcomposé au moins", "La pièce compzosé au moins", "La pièce compos au moins", "La pièce au moins", ""]) expect(followFaults([g(was, "composé")], was, now)).toEqual([]);
  });
  it("texte écrit avant : elle se décale ; après : elle ne bouge pas", () => {
    for (const now of ["Oui. La pièce composé au moins", "La pièce composé au moins, bien"]) {
      const [f] = followFaults([g(was, "composé")], was, now);
      expect(now.slice(f!.from, f!.to)).toBe("composé");
    }
  });
  it("vraie suite : remarque reçue, lettres tapées, vérification de l'orthographe → plus d'ancienne position", async () => {
    const KEY = "C:/p\0main.typ", st = useStore.getState();
    useStore.setState({ online: true, faults: {}, grammarFaults: {}, settings: { ...st.settings, prefs: { spellEnabled: true, grammarOn: true } } });
    vi.spyOn(api, "spellZones").mockImplementation(async () => ({ ranges: [], langs: [] }) as never);
    vi.spyOn(api, "spellZones").mockImplementationOnce(async (t: string) => ({ ranges: [{ from: 0, to: t.length }], langs: [] }) as never);
    vi.spyOn(api, "grammarCheck").mockResolvedValue([{ offset: 9, length: 7, message: "Accord", replacements: ["composée"], rule: "A" }] as never);
    await checkGrammar("C:/p", "main.typ", was);
    expect(useStore.getState().grammarFaults[KEY]).toHaveLength(1);
    await checkSpelling("C:/p", "main.typ", "Oui. " + was);
    expect(useStore.getState().grammarFaults[KEY]).toMatchObject([{ from: 14, to: 21, word: "composé" }]);
    await checkSpelling("C:/p", "main.typ", "La pièce composéeeee au moins");
    expect(useStore.getState().grammarFaults[KEY]).toEqual([]);
    vi.restoreAllMocks(); useStore.setState({ settings: st.settings });
  });
});

describe("propositions pour une lettre restée enfoncée", () => {
  const load = (l: string) => { const r = (f: string) => readFileSync(`node_modules/dictionary-${l}/index.${f}`, "utf8"); return makeSpeller(l, r("aff"), r("dic")); };
  let fr: ReturnType<typeof load>;
  beforeEach(() => { fr ??= load("fr"); }, 30_000);
  it("le mot sans les lettres en trop est proposé, en premier", () => {
    for (const [bad, good] of [["composéeeee", "composée"], ["composéeeeee", "composé"], ["Composéeee", "Composée"], ["maisonnnn", "maison"], ["bonjourrrr", "bonjour"], ["électriqueee", "électrique"], ["bellllle", "belle"]] as const) {
      const list = proposals(fr, bad);
      expect(list.slice(0, 2), bad).toContain(good);
      expect(list.every((w) => w.length < bad.length), bad).toBe(true);
    }
  }, 30_000);
  it("les autres fautes gardent leurs propositions", () => {
    for (const w of ["courrant", "machinne", "tennsion"]) expect(proposals(fr, w)).toEqual(fr.suggest(w).slice(0, 6));
  }, 30_000);
  it("un mot écrit comme il s'entend : le bon mot vient en premier", () => {
    for (const [bad, good] of [["fotte", "faute"], ["Fotte", "Faute"], ["fottes", "fautes"], ["gato", "gâteau"], ["kestion", "question"], ["fransais", "français"], ["ossi", "aussi"], ["sinfonie", "symphonie"], ["maizon", "maison"], ["farmacie", "pharmacie"]] as const) expect(proposals(fr, bad)[0], bad).toBe(good);
    // The other suggestions stay behind it, and the window never lists more than six.
    expect(proposals(fr, "fotte")).toEqual(["faute", ...fr.suggest("fotte").slice(0, 5)]);
    // Only real words, and nothing for the other languages, whose sounds are written otherwise.
    for (const w of ["xqzt", "a", "l'eau", "abc123"]) expect(soundsLike(fr, w)).toEqual([]);
    const en = load("en");
    for (const w of ["fotte", "recieve", "hous"]) expect(proposals(en, w)).toEqual([...new Set(en.suggest(w))].slice(0, 6));
  }, 30_000);
});
