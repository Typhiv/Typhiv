// Rattrapage des modifications mal placées par l'IA (lib/ai-edits.ts : correctEdits, fuzzyLocate, rewriteEdit),
// et ce que le panneau en affiche.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiBubbleForTest } from "../panels/AiPanel";
import { alreadyThere, upsideDown, applyEdit, correctEdits, fuzzyLocate, parseEdits, rewriteEdit, similarity } from "./ai-edits";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";

// Fichier réel d'un utilisateur (graphique lilaq), avec une formule écrite en Typst.
const PLOT = [
  "= Fonctionnement à vide",
  "",
  "#figure(",
  "  lq.diagram(",
  "    lq.plot(xs, ys,",
  "      stroke: (paint: red, thickness: 1.5pt),",
  "      label: [Régression : $y = 2.29 dot 10^(-3) x + 92$],",
  "    ),",
  "    width: 100%,",
  "    height: 6cm,",
  "    xlabel: [$U_s^2$],",
  "  ),",
  "  caption: [Essai à vide.],",
  ")",
  "",
].join("\n");
const MAIN = "#import \"@preview/lilaq:0.4.0\" as lq\n= Rapport\n#include \"2_fonctionnement_a_vide.typ\"\n";
const files = { "main.typ": MAIN, "2_fonctionnement_a_vide.typ": PLOT, "refs.bib": "@book{a, title={A}}" } as Record<string, string>;
const read = async (f: string) => files[f] ?? null;
const list = Object.keys(files);

// L'IA recopie le passage en « corrigeant » la formule en LaTeX : il n'existe pas tel quel.
const BADCOPY = [
  "      stroke: (paint: red, thickness: 1.5pt),",
  "      label: [Régression : $y = 2.29 \\cdot 10^{-3} x + 92$],",
  "    ),",
  "    width: 100%,",
  "    height: 6cm,",
].join("\n");
const NEW = [
  "      stroke: (paint: red, thickness: 1.5pt),",
  "      label: [Régression linéaire],",
  "    ),",
  "    width: 100%,",
  "    height: 9cm,",
].join("\n");
const block = (file: string, search: string, replace: string) => `<<<<<<< ${file}\n${search}\n=======\n${replace}\n>>>>>>>`;

describe("passage mal recopié par l'IA", () => {
  it("retrouvé à peu près au seul endroit qui lui ressemble, puis appliqué exactement à cet endroit", async () => {
    expect(applyEdit(PLOT, { file: "x", search: BADCOPY, replace: NEW })).toEqual({ ok: false, reason: "missing" }); // avant : introuvable
    const reply = `Je change la légende et la hauteur.\n${block("2_fonctionnement_a_vide.typ", BADCOPY, NEW)}\n`;
    const r = await correctEdits(reply, list, read);
    expect(r.fixes).toEqual([{ edit: 0, kind: "approx" }]);
    const e = parseEdits(r.content).edits[0]!;
    expect(e.search).toContain("$y = 2.29 dot 10^(-3) x + 92$"); // la partie rouge montre le VRAI texte du fichier
    expect(e.replace).toBe(NEW);
    const out = applyEdit(PLOT, e);
    expect(out.ok && out.text).toContain("label: [Régression linéaire],\n    ),\n    width: 100%,\n    height: 9cm,\n    xlabel");
    expect(out.ok && out.text).toContain("caption: [Essai à vide.]");
    expect(r.content.startsWith("Je change la légende et la hauteur.\n<<<<<<< 2_fonctionnement_a_vide.typ\n")).toBe(true);
  });

  it("prudent : rien de ressemblant, ou deux endroits aussi ressemblants → pas de devinette", async () => {
    expect(fuzzyLocate(PLOT, "#table(columns: 3, [a], [b], [c])\n#pagebreak()")).toBeNull();
    const twice = PLOT + "\n" + PLOT.replace("Essai à vide.", "Essai en charge.");
    expect(fuzzyLocate(twice, BADCOPY)).toBeNull();
    expect(fuzzyLocate(PLOT, "x")).toBeNull(); // trop court pour juger
    const r = await correctEdits(block("2_fonctionnement_a_vide.typ", "Un paragraphe qui n'existe nulle part dans ce projet.", "Autre"), list, read);
    expect(r.fixes).toEqual([]);
  });

  it("ressemblance : 1 pour identique, plus bas quand le texte change", () => {
    expect(similarity("abc", "abc")).toBe(1);
    expect(similarity("abcd", "abcx")).toBe(0.75);
    expect(similarity("", "")).toBe(1);
  });
});

describe("modification visant le mauvais fichier (celui qui est ouvert)", () => {
  it("le passage n'est pas dans le fichier nommé mais dans un seul autre : la modification va dans ce fichier-là", async () => {
    const search = "      label: [Régression : $y = 2.29 dot 10^(-3) x + 92$],";
    const reply = block("main.typ", search, "      label: [Régression linéaire],");
    const r = await correctEdits(reply, list, read);
    expect(r.fixes).toEqual([{ edit: 0, kind: "moved", from: "main.typ" }]);
    const e = parseEdits(r.content).edits[0]!;
    expect(e.file).toBe("2_fonctionnement_a_vide.typ");
    const out = applyEdit(files[e.file]!, e);
    expect(out.ok && out.text).toContain("label: [Régression linéaire],");
  });

  it("une modification déjà juste, une création de fichier ou un passage présent dans deux fichiers ne bougent pas", async () => {
    const ok = block("main.typ", "= Rapport", "= Rapport final");
    const create = block("annexe.typ", "", "= Annexe");
    const both: Record<string, string> = { ...files, "copie.typ": PLOT };
    const reply = `${ok}\n${create}\n${block("main.typ", "    height: 6cm,", "    height: 7cm,")}`;
    const r = await correctEdits(reply, Object.keys(both), async (f) => both[f] ?? null);
    expect(r.fixes).toEqual([]);
    expect(r.content).toBe(reply);
  });

  it("ne cherche que dans les fichiers du même genre (un passage .typ n'est pas déplacé dans un .bib)", async () => {
    const r = await correctEdits(block("main.typ", "@book{a, title={A}}", "@book{a, title={B}}"), list, read);
    expect(r.fixes).toEqual([]);
  });
});

describe("bloc rempli à l'envers (nouveau texte au-dessus, rien en dessous)", () => {
  // Cas réel : « la conclusion est trop longue », l'IA met sa conclusion courte AU-DESSUS de ======= et rien en dessous.
  const OLD = "= Conclusion\n\nCe laboratoire nous a permis de caractériser un moteur asynchrone à cage de 2.2 kW à travers ses essais à vide et en charge.\n\nL'essai à vide a permis d'isoler les pertes de la machine.\n";
  const SHORT = "= Conclusion\n\nLes essais confirment un bon rendement près du point nominal.";
  const conc: Record<string, string> = { "conclusion.typ": OLD, "main.typ": MAIN };

  it("devient un AJOUT à la fin du fichier (vert dans le panneau comme dans l'éditeur), sans rien supprimer, et c'est signalé", async () => {
    const reply = `Pourquoi : conclusion plus courte.\n<<<<<<< conclusion.typ\n${SHORT}\n=======\n>>>>>>>`;
    const r = await correctEdits(reply, Object.keys(conc), async (f) => conc[f] ?? null);
    expect(r.fixes).toEqual([{ edit: 0, kind: "reversed" }]);
    const e = parseEdits(r.content).edits[0]!;
    expect(e).toMatchObject({ file: "conclusion.typ", search: "", replace: SHORT, why: "conclusion plus courte." });
    const out = applyEdit(OLD, e);
    expect(out.ok && out.text).toBe(OLD + SHORT); // l'ancienne conclusion n'est PAS effacée
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "assistant", content: r.content, fixes: r.fixes }, root: "C:/p", chatId: "c", index: 1, onAsk: () => {} }));
    expect(html).toContain('data-fix="reversed"');
    expect(html).toContain("Lui demander de refaire");
    expect(html).not.toContain("line-through"); // plus rien de barré en rouge
  });

  it("une vraie suppression (passage présent) reste une suppression ; un passage ressemblant n'est jamais supprimé à sa place", async () => {
    const del = `<<<<<<< conclusion.typ\nL'essai à vide a permis d'isoler les pertes de la machine.\n=======\n>>>>>>>`;
    const r = await correctEdits(del, Object.keys(conc), async (f) => conc[f] ?? null);
    expect(r.fixes).toEqual([]);
    const near = `<<<<<<< conclusion.typ\nL'essai à vide a permis d'isoler les pertes de la machine électrique.\n=======\n>>>>>>>`;
    const r2 = await correctEdits(near, Object.keys(conc), async (f) => conc[f] ?? null);
    expect(r2).toEqual({ content: near, fixes: [] }); // ni deviné, ni ajouté au fichier : « introuvable », l'IA peut le refaire
    expect(applyEdit(OLD, parseEdits(near).edits[0]!)).toEqual({ ok: false, reason: "missing" });
  });

  it("suppression déjà faite, ou mal recopiée : son texte n'est jamais ajouté à la fin du fichier", async () => {
    const lost = async (search: string, why = "") => (await correctEdits(`${why && `Pourquoi : ${why}\n`}<<<<<<< conclusion.typ\n${search}\n=======\n>>>>>>>`, Object.keys(conc), async (f) => conc[f] ?? null)).fixes;
    for (const why of ["cette phrase est en trop.", "je supprime ce passage.", "remove the duplicate sentence.", "diesen Satz entfernen."]) expect(await lost("Phrase qui n'existe plus du tout ici.", why), why).toEqual([]);
    // Deux endroits aussi ressemblants : on ne sait pas lequel, mais ce n'est pas un nouveau texte.
    conc["conclusion.typ"] = "Le moteur A tourne à vide ici.\n\nLe moteur B tourne à vide ici.\n";
    try { expect(await lost("Le moteur C tourne à vide ici.")).toEqual([]); } finally { conc["conclusion.typ"] = OLD; }
    // La moitié des lignes est déjà là (une ligne en trop au milieu, par exemple).
    expect(await lost("L'essai à vide a permis d'isoler les pertes de la machine.\nUne autre ligne inventée par le modèle.")).toEqual([]);
  });
});

describe("réécriture d'un bloc de la réponse", () => {
  it("change seulement le bloc demandé (les blocs au chemin refusé ne comptent pas)", () => {
    const src = `${block("../hors.typ", "a", "b")}\n${block("a.typ", "x", "y")}\n${block("b.typ", "z", "w")}\nFin.`;
    const out = rewriteEdit(src, 1, { file: "c.typ", search: "Z" });
    expect(parseEdits(out).edits).toEqual([{ file: "a.typ", search: "x", replace: "y" }, { file: "c.typ", search: "Z", replace: "w" }]);
    expect(out).toContain("../hors.typ");
    expect(out.endsWith("Fin.")).toBe(true);
  });
});

describe("dans le panneau", () => {
  it("la modification rattrapée le dit clairement ; une modification introuvable explique que le fichier n'a pas été touché", async () => {

    const r = await correctEdits(block("2_fonctionnement_a_vide.typ", BADCOPY, NEW), list, read);
    const m = { role: "assistant" as const, content: r.content, fixes: r.fixes };
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m, root: "C:/p", chatId: "c", index: 1 }));
    expect(html).toContain('data-fix="approx"');
    expect(html).toContain("vérifiez avant d&#x27;accepter");
    const moved = { role: "assistant" as const, content: block("2_fonctionnement_a_vide.typ", "    height: 6cm,", "    height: 7cm,"), fixes: [{ edit: 0, kind: "moved" as const, from: "main.typ" }] };
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: moved, root: "C:/p", chatId: "c", index: 1 }))).toContain("n&#x27;est pas dans « main.typ »");
    const missing = { ...moved, fixes: undefined, edits: ["missing" as const] };
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: missing, root: "C:/p", chatId: "c", index: 1 }))).toContain("Votre fichier n&#x27;a pas été touché");
  });

  it("chaque modification montre POURQUOI l'IA la propose ; sinon, on peut le lui demander", () => {
    const why = { role: "assistant" as const, content: `Pourquoi : la hauteur de 6 cm écrasait les étiquettes.\n${block("2_fonctionnement_a_vide.typ", "    height: 6cm,", "    height: 9cm,")}` };
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: why, root: "C:/p", chatId: "c", index: 1 }));
    expect(html).toMatch(/data-why[^>]*>.*Pourquoi :.*la hauteur de 6 cm écrasait les étiquettes\./);
    expect(html).not.toContain("data-why-missing");
    const bare = { role: "assistant" as const, content: block("2_fonctionnement_a_vide.typ", "    height: 6cm,", "    height: 9cm,") };
    const asked: string[] = [];
    const html2 = renderToStaticMarkup(createElement(AiBubbleForTest, { m: bare, root: "C:/p", chatId: "c", index: 1, onAsk: (q: string) => asked.push(q) }));
    expect(html2).toContain("data-why-missing");
    expect(html2).toContain("L&#x27;IA n&#x27;a pas expliqué cette modification.");
    expect(html2).toContain("Lui demander pourquoi");
    // Sans possibilité de demander (ancienne réponse, IA en train de répondre) : pas de bouton.
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: bare, root: "C:/p", chatId: "c", index: 1 }))).not.toContain("Lui demander pourquoi");
  });

  it("chaque nouvelle phrase est traduite", () => {
    for (const k of [
      "↪ Placée dans ce fichier : le passage cité n'est pas dans « {from} », mais il est ici.",
      "Lui demander de refaire",
      "⚠ L'IA a rempli son bloc à l'envers : son texte sera AJOUTÉ à la fin du fichier, sans rien enlever. Si elle voulait remplacer un passage, demandez-lui de refaire.",
      "Ta modification de « {file} » est à l'envers : le nouveau texte est au-dessus de ======= et rien en dessous. Refais-la : au-dessus, le passage ACTUEL à remplacer, recopié exactement depuis le fichier ; en dessous, le nouveau texte.",
      "Pourquoi :", "L'IA n'a pas expliqué cette modification.", "Lui demander pourquoi",
      "Explique en une ou deux phrases simples pourquoi tu proposes la modification de « {file} » (« {quote} »), sans refaire de bloc.",
      "≈ L'IA avait mal recopié le passage : Typhive a retrouvé le plus ressemblant. La partie rouge montre le vrai texte qui sera remplacé : vérifiez avant d'accepter.",
      "Pas appliquée : le passage que l'IA veut remplacer n'existe pas tel quel dans ce fichier (elle l'a mal recopié, ou le fichier a changé). Votre fichier n'a pas été touché : demandez-lui de la refaire, ou insérez le nouveau texte vous-même.",
    ]) { expect(EN[k], k).toBeTruthy(); expect(DE[k], k).toBeTruthy(); }
  });
});

// Vrai cas (15.12.2026, NVIDIA) : la phrase est déjà juste dans le fichier, l'IA invente la faute « se trouve ».
describe("une phrase au milieu d'un long paragraphe", () => {
  const PARA = "Le moteur est alimenté par le réseau triphasé. Il est accouplé à une machine à courant continu. Les caractéristiques principales de ce moteur se trouvent sur sa plaque signalétique ( @fig:plaque).";
  const one = { "i.typ": `= Intro\n\n${PARA}\n\nSuite du texte.\n` } as Record<string, string>;
  const get = async (f: string) => one[f] ?? null;
  const good = "Les caractéristiques principales de ce moteur se trouvent sur sa plaque signalétique ( @fig:plaque).";
  const bad = good.replace("trouvent", "trouve");

  it("faute inventée : reconnue, et jamais rapprochée « à peu près »", async () => {
    expect(alreadyThere(one["i.typ"]!, { file: "i.typ", search: bad, replace: good })).toBe(true);
    const r = await correctEdits(block("i.typ", bad, good), ["i.typ"], get);
    expect(r.fixes).toEqual([]);
    // Une vraie correction, un raccourci et une suppression ne sont pas « déjà faits ».
    expect(alreadyThere(one["i.typ"]!, { file: "i.typ", search: good, replace: "Les caractéristiques sont sur la plaque." })).toBe(false);
    expect(alreadyThere(one["i.typ"]!, { file: "i.typ", search: "Suite du texte. Et encore une phrase en trop.", replace: "Suite du texte." })).toBe(false);
    expect(alreadyThere(one["i.typ"]!, { file: "i.typ", search: "Absent du fichier.", replace: "" })).toBe(false);
  });

  it("textes à l'envers : remis dans le bon sens ; faute inventée : non ; sans preuve : on ne devine pas", async () => {
    const t0 = one["i.typ"]!;
    const now = "Il est accouplé à une machine à courant continu.", better = "Il est couplé à une machine à courant continu.";
    // Le haut contient la version de l'IA, le bas le texte de l'utilisateur.
    const inv = { file: "i.typ", search: better, replace: now };
    expect(upsideDown(t0, { ...inv, why: "remplacer « accouplé » par « couplé », plus courant." })).toBe("swapped");
    expect(upsideDown(t0, inv)).toBe("unsure");
    expect(upsideDown(t0, { file: "i.typ", search: bad, replace: good, why: "corriger l'accord verbal « se trouve » en « se trouvent » (sujet pluriel « caractéristiques »)." })).toBe("useless");
    expect(upsideDown(t0, { file: "i.typ", search: now, replace: better })).toBeNull();
    const r = await correctEdits(`Pourquoi : remplacer « accouplé » par « couplé ».\n${block("i.typ", better, now)}`, ["i.typ"], get);
    expect(r.fixes).toEqual([{ edit: 0, kind: "swapped" }]);
    expect(applyEdit(t0, parseEdits(r.content).edits[0]!)).toMatchObject({ ok: true, text: t0.replace(now, better) });
  });

  it("phrase mal recopiée : retrouvée seule, le reste du paragraphe ne bouge pas", async () => {
    const r = await correctEdits(block("i.typ", "Il est accouplé a une machine à courants continu.", "Il entraîne une machine à courant continu."), ["i.typ"], get);
    expect(r.fixes).toEqual([{ edit: 0, kind: "approx" }]);
    const out = applyEdit(one["i.typ"]!, parseEdits(r.content).edits[0]!);
    expect(out).toMatchObject({ ok: true, text: one["i.typ"]!.replace("Il est accouplé à une machine", "Il entraîne une machine") });
  });

  it("deux phrases presque pareilles : on ne devine pas", () => {
    expect(fuzzyLocate("Le moteur A tourne à vide ici. Le moteur B tourne à vide ici.", "Le moteur C tourne à vide ici.")).toBeNull();
  });
});
