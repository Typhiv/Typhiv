// Fewer steps for long questions (26 Dec 2026): files given upfront, complete searches, and after a refusal,
// only the faulty changes are redone.
import { describe, expect, it } from "vitest";
import type { CompileRequest } from "../api";
import { likelyFiles } from "./ai";
import { BREAKS, FAILED } from "./ai-agent";
import { closest, parseEdits } from "./ai-edits";
import { makeTools } from "./ai-tools";

const TEXTS: Record<string, string> = {
  "main.typ": "= Labo\n\nLe moteur tourne à vide.\n\nLes pertes sont faibles.\n\nLa tension vaut 400 V.\n",
  "intro.typ": "= Intro\n\nCe rapport présente les mesures du laboratoire.\n",
};
function tools(texts = TEXTS) {
  const compiled: CompileRequest[] = [];
  const ok = { ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0 };
  const m = makeTools({
    root: "R", main: "main.typ", files: Object.keys(texts), readable: Object.keys(texts), unsaved: {}, readOnly: false,
    read: async (f) => texts[f] ?? null,
    // Compiles like Typst: the error is on the line containing "#casse"; "#loin" breaks elsewhere than in the change.
    compile: async (r) => {
      compiled.push(r);
      for (const [file, s] of Object.entries(r.overlay)) for (const [i, l] of s.split("\n").entries()) {
        const far = l.includes("#loin");
        if (l.includes("#casse") || far) return { ...ok, ok: false, files: Object.keys(texts), diagnostics: [{ severity: "error" as const, file, line: far ? 1 : i + 1, column: 1, end_line: 1, end_column: 2, message: "unknown variable: casse", hints: [] }] };
      }
      return { ...ok, files: Object.keys(texts) };
    },
    pageImage: async () => ["", 1], docs: async () => null, guide: async () => "", refs: async () => undefined, outline: async () => [], t: (s) => s,
  });
  const run = async (name: string, args: Record<string, unknown>) => {
    try { const r = await m.tools.find((x) => x.name === name)!.run(args); return typeof r === "string" ? { text: r, done: undefined } : r; } catch (e) { return { text: FAILED + (e as Error).message, done: undefined }; }
  };
  const propose = (changes: [string, string, string][], message = "Voilà.") => run("propose_changes", { message, changes: changes.map(([file, old, neu]) => ({ file, old, new: neu, why: "mieux" })) });
  const edits = () => parseEdits(m.proposal()?.blocks ?? "").edits.map((e) => [e.file, e.search, e.replace]);
  return { ...m, run, propose, edits, compiled };
}
const VIDE: [string, string, string] = ["main.typ", "Le moteur tourne à vide.", "Le moteur tourne sans charge."];
const PERTES: [string, string, string] = ["main.typ", "Les pertes sont faibles.", "Les pertes restent faibles."];
const INTRO: [string, string, string] = ["intro.typ", "= Intro", "= Introduction"];

describe("après un refus, l'IA ne refait que ce qui est en cause", () => {
  it("passage mal recopié : le vrai texte lui est rendu, les autres modifications sont gardées", async () => {
    const x = tools();
    const no = await x.propose([VIDE, ["main.typ", "La tension du réseau mesurée vaut environ 400 volts en tout", "La tension vaut 230 V."], INTRO]);
    expect(no.text.startsWith(FAILED)).toBe(true);
    expect(no.text).toContain("modification 2 :");
    expect(no.text).toContain("La tension vaut 400 V."); // can be copied without reading the file again
    expect(no.text).toContain("2 autre(s) modification(s) sont gardées");
    expect(x.proposal()).toBeNull(); // nothing is shown until everything is right
    const yes = await x.propose([["main.typ", "La tension vaut 400 V.", "La tension vaut 230 V."]]);
    expect(yes.done).toBe("Voilà.");
    expect(x.edits()).toEqual([VIDE, INTRO, ["main.typ", "La tension vaut 400 V.", "La tension vaut 230 V."]]);
    expect(x.compiled.at(-1)!.overlay["main.typ"]).toContain("sans charge"); // tried together
  });

  it("l'IA renvoie quand même tout : rien en double, sa dernière version gagne, même avec un passage qui se chevauche", async () => {
    const x = tools();
    await x.propose([VIDE, PERTES, ["main.typ", "introuvable nulle part ici", "x"]]);
    const yes = await x.propose([["main.typ", "Le moteur tourne à vide.", "Moteur à vide."], ["main.typ", "pertes sont faibles", "pertes sont petites"]]);
    expect(yes.done).toBeTruthy();
    expect(x.edits()).toEqual([["main.typ", "Le moteur tourne à vide.", "Moteur à vide."], ["main.typ", "pertes sont faibles", "pertes sont petites"]]);
  });

  it("erreur de compilation dans UNE modification : elle seule est redemandée", async () => {
    const x = tools();
    const no = await x.propose([VIDE, ["main.typ", "Les pertes sont faibles.", "Les pertes sont #casse."], INTRO]);
    expect(no.text.startsWith(FAILED + BREAKS)).toBe(true);
    expect(no.text).toContain("commence par « Les pertes sont #casse. »");
    expect(no.text).toContain("2 autre(s)");
    expect((await x.propose([PERTES])).done).toBeTruthy();
    expect(x.edits()).toEqual([VIDE, INTRO, PERTES]);
  });

  it("erreur ailleurs que dans les modifications : on ne devine pas la coupable, tout est redemandé", async () => {
    const x = tools();
    const no = await x.propose([VIDE, ["main.typ", "Les pertes sont faibles.", "Les pertes #loin."]]);
    expect(no.text).toContain("TOUTES les modifications");
    await x.propose([PERTES]);
    expect(x.edits()).toEqual([PERTES]);
  });

  it("après une réussite, un nouvel appel remplace tout (rien ne revient d'un ancien refus)", async () => {
    const x = tools();
    await x.propose([VIDE, ["main.typ", "introuvable nulle part ici", "x"]]);
    await x.propose([PERTES]);
    await x.propose([INTRO]);
    expect(x.edits()).toEqual([INTRO]);
  });

  it("faute inventée : retirée sans rien faire refaire ; l'IA écrit seulement une nouvelle réponse", async () => {
    const x = tools();
    const r = await x.propose([["main.typ", "Les pertes est faibles.", "Les pertes sont faibles."], VIDE], "Deux fautes corrigées.");
    expect(r.text.startsWith(FAILED)).toBe(false);
    expect(r.done).toBeUndefined(); // "two mistakes" would be wrong
    expect(r.text).toContain("modification 1 : retirée");
    expect(x.edits()).toEqual([VIDE]);
    const only = await tools().propose([["main.typ", "Les pertes est faibles.", "Les pertes sont faibles."]]);
    expect(only.text).toMatch(/^erreur : inutile/);
  });
});

describe("recherche", () => {
  it("peu de résultats : texte exact et complet, avec les lignes autour, assez pour proposer aussitôt", async () => {
    const long = `Un paragraphe. ${"Une phrase de plus. ".repeat(40)}Fin du paragraphe.`;
    const x = tools({ "main.typ": `= A\n\n${long}\n\nSuite.\n` });
    const r = await x.run("search_project", { query: "fin du para" });
    expect(r.text).toContain(long); // before: cut at 200 letters
    expect((await x.propose([["main.typ", long, "Court."]])).done).toBeTruthy();
  });
  it("plusieurs mots en une fois ; « | » dans le code reste cherché tel quel ; beaucoup de résultats : liste courte", async () => {
    const x = tools();
    const r = await x.run("search_project", { query: "tension | intro" });
    expect(r.text).toContain("main.typ:7");
    expect(r.text).toContain("intro.typ:1");
    const code = tools({ "main.typ": "$|x|$\nx\n" });
    expect((await code.run("search_project", { query: "|x|" })).text).toMatch(/^1 résultat/);
    const many = tools({ "main.typ": "mot\n".repeat(100) });
    const list = (await many.run("search_project", { query: "mot" })).text;
    expect(list).toMatch(/^main\.typ:1 : mot\n/);
    expect(list).toContain("précise la recherche");
  });
});

describe("fichiers donnés d'office", () => {
  const f = (path: string, text: string) => ({ path, text });
  it("tout s'il y a la place ; sinon les mots de la demande décident, les mots partout présents ne comptent pas", () => {
    const small = [f("main.typ", "a"), f("b.typ", "b")];
    expect(likelyFiles("n'importe quoi", small, ["b.typ"], 100)).toEqual(["b.typ", "main.typ"]);
    const pad = " moteur".repeat(60);
    const big = [f("main.typ", "début"), f("a.typ", `les pertes fer${pad}`), f("b.typ", `rien${pad}`), f("essai-vide.typ", `mesure${pad}`), f("énorme.typ", `perte ${"x".repeat(5000)}`)];
    expect(likelyFiles("Corrige la perte du moteur", big, ["main.typ"], 1000)[1]).toBe("a.typ"); // plural included
    expect(likelyFiles("Réécris l'essai à vide", big, ["main.typ"], 1000)[1]).toBe("essai-vide.typ");
    expect(likelyFiles("Corrige la perte", big, [], 1000)).not.toContain("énorme.typ"); // does not fit: the AI will read it in pieces
    expect(likelyFiles("Ajoute une page", big, ["main.typ"], 1000)).toEqual(["main.typ"]); // nothing certain: nothing more
  });
  it("ne dépasse jamais la place, ne donne rien deux fois", () => {
    const files = Array.from({ length: 30 }, (_, i) => f(`c${i}.typ`, `moteur ${"x".repeat(i * 37)}`));
    const got = likelyFiles("moteur", files, ["c3.typ", "c3.typ", "absent.typ"], 3000);
    expect(new Set(got).size).toBe(got.length);
    expect(got.reduce((n, p) => n + files.find((x) => x.path === p)!.text.length, 0)).toBeLessThanOrEqual(3000);
    expect(got[0]).toBe("c3.typ");
  });
});

describe("passage le plus proche, rendu à l'IA", () => {
  it("texte exact du bon endroit ; rien qui ressemble : rien", () => {
    expect(closest(TEXTS["main.typ"]!, "Les pertes du moteur sont très faibles")).toContain("Les pertes sont faibles.");
    expect(closest(TEXTS["main.typ"]!, "Une phrase totalement étrangère au sujet")).toBeNull();
    expect(closest("a\r\nLes pertes sont faibles.\r\nb", "Les pertes sont très faibles")).toBe("a\nLes pertes sont faibles.\nb");
  });
});
