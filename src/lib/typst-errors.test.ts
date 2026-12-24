import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { things, translateDiag, translateHint, WORDS } from "./typst-errors";

describe("erreurs Typst", () => {
  it("traduit les messages connus en français", () => {
    const stopped = readFileSync("crates/typhive-core/src/guard.rs", "utf8").match(/pub const (?:TOO_MUCH|PAUSED): &str = "(.+)";/g)!.map((l) => l.slice(l.indexOf('"') + 1, -2));
    expect(stopped.map((m) => translateDiag(m, "fr").text.slice(0, 16))).toEqual(["Document arrêté ", "Document pas com"]);
    expect(stopped.map((m) => translateDiag(m, "de").text.slice(0, 16))).toEqual(["Dokument angehal", "Dokument nicht k"]);
    expect(translateDiag("unknown variable: titre", "fr").text).toBe("Variable inconnue : titre");
    expect(translateDiag("file not found (searched at img/a.png)", "fr").text).toContain("img/a.png");
    expect(translateDiag("expected length, found string", "fr").text).toBe('Attendu : longueur (2cm, 10pt…) ; trouvé : texte entre guillemets ("…")');
  });
  it("traduit en allemand", () => {
    expect(translateDiag("unclosed delimiter", "de").text).toBe("Nicht geschlossene Klammer (die schließende Klammer fehlt)");
    expect(translateDiag("expected colon", "de").text).toBe("Hier fehlt: Doppelpunkt (:)");
    expect(translateDiag("expected comma", "fr").text).toBe("Il manque ici : virgule (,)");
    expect(translateDiag("unexpected closing bracket", "de").text).toBe("Hier zu viel: schließende eckige Klammer (])");
    expect(translateDiag("unexpected keyword `let`", "de").text).toBe("Hier unerwartet: Schlüsselwort `let`");
    expect(translateDiag("cannot add integer and string", "de").text).toBe('Addieren nicht möglich: ganze Zahl und Text in Anführungszeichen ("…")');
  });
  it("listes de mots : chaque mot traduit, le code entre ` ou guillemets intact", () => {
    expect(things("content, array, or `none`", "de")).toBe("Inhalt in eckigen Klammern [ ], Liste von Werten ( , ) oder `none`");
    expect(things('"left or right" and integer', "fr")).toBe('"left or right" et nombre entier');
    expect(things("semicolon or line break", "fr")).toBe("point-virgule (;) ou retour à la ligne");
    expect(things("a brand new kind", "de")).toBe("a brand new kind");
  });
  it("chaque mot a ses deux traductions, et aucun mot simple ne reste en anglais dans une phrase", () => {
    for (const [en, [fr, de]] of Object.entries(WORDS)) {
      expect(fr && de, en).toBeTruthy();
      if (en === "or" || en === "and") continue;
      for (const lang of ["fr", "de"] as const) expect(translateDiag(`expected ${en}`, lang).text, en).toContain(WORDS[en]![lang === "fr" ? 0 : 1]);
    }
  });
  it("une astuce inconnue reste entière en anglais, jamais à moitié traduite", () => {
    expect(translateHint("try setting the size manually", "de")).toEqual({ text: "try setting the size manually", original: null });
    expect(translateHint("use `table.cell` instead", "de").text).toBe("versuche `table.cell`");
  });
  it("garde l'original pour le petit texte, et rien en anglais", () => {
    expect(translateDiag("unclosed delimiter", "fr").original).toBe("unclosed delimiter");
    expect(translateDiag("unclosed delimiter", "en")).toEqual({ text: "unclosed delimiter", original: null });
  });
  it("laisse en anglais ce qui n'est pas reconnu", () => {
    expect(translateDiag("something totally new happened", "fr")).toEqual({ text: "something totally new happened", original: null });
  });
  it("traduit les astuces", () => {
    expect(translateHint("did you mean `table`?", "fr").text).toContain("table");
  });
});
