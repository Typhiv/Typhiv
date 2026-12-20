// Relecture : où se place une correction proposée, qui l'a écrite, et le parcours complet (proposer, annoncer, accepter, refuser).
// Faux moteur : src/lib/fake-api.ts. Rangement sur le disque et passage par Git : testés dans suggestions.rs.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Suggestion } from "../api";
import { decideSuggestion, loadSuggestions, openFile, suggest } from "../actions";
import { SuggestionList } from "../components/Suggestions";
import { emptyProject, getProject, useStore } from "../store";
import { clearReviews, decide, hasReview, planProposals, reviewsFor } from "./ai-review";
import { installFakeApi, until, type FakeDisk } from "./fake-api";
import { setLocked } from "./readonly";
import { isMine, isSuggestionFile, passageAt, placeSuggestion, suggestionKey } from "./suggestions";

const sug = (x: Partial<Suggestion>): Suggestion => ({ id: "s1", file: "main.typ", before: "", after: "", pre: "", post: "", note: "", author: "Zoé", login: "zoe", date: "2026-12-20T10:00:00Z", ...x });
const TEXT = "= Intro\n\nLe chat dort sur le tapis.\n\nLe chien dort dehors.\n\n= Fin\nMerci.\n";
/** Correction faite sur `word` (n-ième fois) dans `text`. */
const on = (text: string, word: string, after: string, nth = 0) => {
  let from = -1;
  for (let i = 0; i <= nth; i++) from = text.indexOf(word, from + 1);
  return sug({ ...passageAt(text, from, from + word.length)!, after });
};
const apply = (text: string, s: Suggestion) => {
  const at = placeSuggestion(text, s);
  return typeof at === "string" ? at : text.slice(0, at.from) + at.insert + text.slice(at.to);
};

describe("placer une correction", () => {
  it("le bon « dort » parmi deux, même si le texte a bougé avant", () => {
    const s = on(TEXT, "dort", "aboie", 1);
    expect(apply(TEXT, s)).toBe(TEXT.replace("chien dort", "chien aboie"));
    expect(apply("Un paragraphe de plus.\n\n" + TEXT, s)).toContain("Le chien aboie dehors");
  });
  it("jamais ailleurs que prévu : passage modifié ou effacé, on ne devine pas", () => {
    const s = on(TEXT, "dort", "aboie", 1);
    expect(apply(TEXT.replace("Le chien dort dehors.", "Le loup hurle."), s)).toBe("missing");
    expect(apply("dort", s)).toBe("missing");
    expect(apply("", s)).toBe("missing");
  });
  it("un long passage seul de son espèce est retrouvé même si tout a changé autour", () => {
    const s = on(TEXT, "Le chat dort sur le tapis.", "Le chat rêve.");
    expect(apply("Autre début. Le chat dort sur le tapis. Autre fin.", s)).toBe("Autre début. Le chat rêve. Autre fin.");
    expect(apply("Le chat dort sur le tapis. Et : Le chat dort sur le tapis.", s)).toBe("missing");
  });
  it("suppression, ajout, et correction déjà faite (jamais appliquée deux fois)", () => {
    const del = on(TEXT, " sur le tapis".trim(), "");
    expect(apply(TEXT, del)).toBe(TEXT.replace("sur le tapis", ""));
    const add = on(TEXT, "chat", "chat noir");
    const once = apply(TEXT, add);
    expect(once).toBe(TEXT.replace("chat", "chat noir"));
    expect(apply(once, add)).toBe("done");
  });
  it("fins de ligne de Windows sur le disque, simples dans l'éditeur", () => {
    const s = on(TEXT, "Intro\n\nLe chat", "Début\n\nLe chat");
    const win = TEXT.replace(/\n/g, "\r\n");
    expect(apply(win, s)).toBe(win.replace("Intro", "Début"));
    expect(apply(win, on(TEXT, "dort", "aboie", 1))).toBe(win.replace("chien dort", "chien aboie"));
  });
});

describe("passage à corriger", () => {
  it("la sélection, sans les espaces du bord ; sinon le paragraphe du curseur", () => {
    const a = TEXT.indexOf(" chat ");
    expect(passageAt(TEXT, a, a + 6)).toMatchObject({ before: "chat", line: 3 });
    const c = TEXT.indexOf("chien");
    expect(passageAt(TEXT, c, c)).toMatchObject({ before: "Le chien dort dehors.", line: 5 });
    expect(passageAt(TEXT, 0, 0)!.before).toBe("= Intro");
    expect(passageAt(TEXT, TEXT.length, TEXT.length)!.before).toBe("= Fin\nMerci.");
    expect(passageAt("a\n\n\n\nb", 6, 6)!.before).toBe("b");
    expect(passageAt("  \n ", 1, 1)).toBeNull();
    expect(passageAt("", 0, 0)).toBeNull();
  });
  it("à qui est-elle ? L'identifiant GitHub d'abord, sinon le nom", () => {
    expect(isMine(sug({}), { name: "Autre", login: "ZOE" })).toBe(true);
    expect(isMine(sug({}), { name: "Zoé", login: "paul" })).toBe(false);
    expect(isMine(sug({ login: "" }), { name: "Zoé", login: "paul" })).toBe(true);
    expect(isSuggestionFile(".typhive/relecture/a-1.json")).toBe(true);
    expect(isSuggestionFile("relecture/a-1.json")).toBe(false);
  });
});

describe("parcours de relecture", () => {
  const ROOT = "C:/projets/these";
  let disk: FakeDisk, kept: Suggestion[];
  beforeEach(() => {
    disk = installFakeApi({ "main.typ": TEXT, "annexe.typ": TEXT });
    kept = [];
    vi.mocked(api.suggestionsList).mockImplementation(async () => [...kept]);
    vi.mocked(api.suggestionSave).mockImplementation(async (_r, s) => { kept = [...kept.filter((x) => x.id !== s.id), s]; });
    vi.mocked(api.suggestionDelete).mockImplementation(async (_r, id) => { kept = kept.filter((x) => x.id !== id); });
    clearReviews();
    useStore.setState({
      notices: [], suggestions: {}, toasts: [], user: null, panes: [ROOT], focus: 0,
      projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", tree: ["main.typ", "annexe.typ"].map((path) => ({ path, is_dir: false, kind: "typst" as const, size: 1 })) } },
    });
  });
  afterEach(() => { setLocked(ROOT, false); vi.restoreAllMocks(); });

  it("proposer n'écrit rien dans le texte ; la correction apparaît dans l'éditeur avec son auteur et sa raison", async () => {
    await openFile(ROOT, "main.typ");
    expect(await suggest(ROOT, { ...on(TEXT, "chat", "lynx"), note: "plus juste" })).toBe(true);
    expect(kept).toHaveLength(1);
    expect(getProject(ROOT)!.buffers["main.typ"]).toBe(TEXT);
    const plan = planProposals(TEXT, reviewsFor(ROOT, "main.typ"), []);
    expect(plan.proposals).toHaveLength(1);
    expect(plan.proposals[0]).toMatchObject({ insert: "lynx", by: "Votre correction — plus juste" });
  });

  it("celles des autres sont annoncées une seule fois dans la cloche", async () => {
    kept = [{ ...on(TEXT, "chat", "lynx"), id: "n1" }, { ...on(TEXT, "tapis", "lit"), id: "n2" }];
    await loadSuggestions(ROOT);
    expect(useStore.getState().notices.map((n) => n.title)).toEqual(["✎ 2 correction(s) proposée(s) dans « these »"]);
    await loadSuggestions(ROOT);
    expect(useStore.getState().notices).toHaveLength(1);
  });

  it("accepter une seule change le texte et la retire ; l'autre reste ; refuser ne touche à rien", async () => {
    const a = { ...on(TEXT, "chat", "lynx"), id: "a" }, b = { ...on(TEXT, "tapis", "lit"), id: "b" };
    kept = [a, b];
    await loadSuggestions(ROOT);
    await decideSuggestion(ROOT, a, true);
    await until(() => kept.length === 1, "correction retirée du disque");
    const after = TEXT.replace("chat", "lynx");
    expect(getProject(ROOT)!.buffers["main.typ"]).toBe(after);
    expect(hasReview(ROOT, suggestionKey("a"))).toBe(false);
    expect(hasReview(ROOT, suggestionKey("b"))).toBe(true);
    await decideSuggestion(ROOT, b, false);
    await until(() => !kept.length, "correction refusée retirée");
    expect(getProject(ROOT)!.buffers["main.typ"]).toBe(after);
    // « Annuler » après un refus : elle revient.
    await until(() => useStore.getState().toasts.some((x) => x.action?.label === "Annuler"), "message avec Annuler");
    useStore.getState().toasts.find((x) => x.action?.label === "Annuler")!.action!.run();
    await until(() => kept.length === 1 && useStore.getState().suggestions[ROOT]?.length === 1, "correction remise");
  });

  it("décidée dans l'éditeur (✓ / ✗ sur place) : même résultat", async () => {
    kept = [{ ...on(TEXT, "chat", "lynx"), id: "a" }];
    await loadSuggestions(ROOT);
    decide(ROOT, suggestionKey("a"), "missing"); // introuvable pour l'instant : jamais perdue
    expect(kept).toHaveLength(1);
    expect(useStore.getState().suggestions[ROOT]).toHaveLength(1);
    decide(ROOT, suggestionKey("a"), "ok");
    await until(() => !kept.length, "retirée");
  });

  it("passage trop changé : le texte n'est pas touché, la correction reste", async () => {
    const a = { ...on(TEXT, "chat", "lynx"), id: "a" };
    disk.files.set("main.typ", "Tout autre chose.");
    kept = [a];
    await loadSuggestions(ROOT);
    await decideSuggestion(ROOT, a, true);
    expect(getProject(ROOT)!.buffers["main.typ"]).toBeUndefined();
    expect(kept).toHaveLength(1);
  });

  it("retirée par un collègue : elle disparaît aussi de l'éditeur ; si le disque refuse, elle revient", async () => {
    const a = { ...on(TEXT, "chat", "lynx"), id: "a" };
    kept = [a];
    await loadSuggestions(ROOT);
    vi.mocked(api.suggestionDelete).mockRejectedValueOnce(new Error("disque plein"));
    await decideSuggestion(ROOT, a, false);
    await until(() => useStore.getState().suggestions[ROOT]?.length === 1, "revenue");
    kept = [];
    await loadSuggestions(ROOT);
    expect(hasReview(ROOT, suggestionKey("a"))).toBe(false);
  });

  it("projet en lecture seule : rien à proposer ni à décider", async () => {
    const a = { ...on(TEXT, "chat", "lynx"), id: "a" };
    kept = [a];
    setLocked(ROOT, true);
    await loadSuggestions(ROOT);
    expect(reviewsFor(ROOT, "main.typ")).toEqual([]);
    expect(await suggest(ROOT, a)).toBe(false);
    await decideSuggestion(ROOT, a, true);
    expect(kept).toHaveLength(1);
  });

  it("le panneau montre l'ancien et le nouveau texte, l'auteur et les deux boutons", async () => {
    const init = useStore.getInitialState(), saved = { ...init };
    Object.assign(init, { suggestions: { [ROOT]: [{ ...on(TEXT, "chat", "lynx"), id: "a", note: "plus juste" }] } });
    const html = renderToStaticMarkup(createElement(SuggestionList, { project: getProject(ROOT)! }));
    Object.assign(init, saved);
    for (const x of ["Zoé", "chat", "lynx", "plus juste", "✓ Accepter", "✗ Refuser", "1 correction(s) proposée(s)"]) expect(html).toContain(x);
  });
});
