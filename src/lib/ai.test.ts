import { describe, expect, it } from "vitest";
import { AI_GROUPS, AI_PRESETS, addMsg, aiConfig, dropLastError, setEditState, withProjectProvider, chatTitle, deleteChat, loadChats, MAX_CHATS, newChat, presetById, saveChats, SENT_MSGS, splitCode, toSend, type AiChats } from "./ai";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe("réglages IA", () => {
  it("désactivée par défaut, Gemini (gratuit) choisi par défaut", () => {
    const c = aiConfig({});
    expect(c.enabled).toBe(false);
    expect(c.preset.id).toBe("gemini");
    expect(c.model).toBe("gemini-flash-latest");
  });
  it("garde un modèle par service et n'accepte une adresse que là où elle est modifiable", () => {
    const prefs = { aiEnabled: true, aiProvider: "groq", aiModels: { groq: " qwen ", claude: "x" }, aiBases: { groq: "http://pirate", other: "https://api.x.ai/v1" } };
    const c = aiConfig(prefs);
    expect(c.enabled).toBe(true);
    expect(c.model).toBe("qwen");
    expect(c.base).toBe("https://api.groq.com/openai/v1");
    expect(aiConfig({ ...prefs, aiProvider: "other" }).base).toBe("https://api.x.ai/v1");
    expect(aiConfig({ ...prefs, aiProvider: "other", aiModels: { other: "  " } }).model).toBe("");
  });
  it("un service inconnu ou des préférences abîmées ne cassent rien", () => {
    expect(presetById("n'existe pas").id).toBe("gemini");
    expect(aiConfig({ aiProvider: 42, aiModels: "x", aiBases: null, aiEnabled: "true" }).enabled).toBe(false);
  });
  it("identifiants valides pour le trousseau, une seule offre hors ligne", () => {
    for (const p of AI_PRESETS) expect(p.id).toMatch(/^[a-z0-9-]{1,32}$/);
    expect(new Set(AI_PRESETS.map((p) => p.id)).size).toBe(AI_PRESETS.length);
    // NVIDIA (Nemotron) : le service officiel, compatible OpenAI, avec une clé.
    expect(AI_PRESETS.find((p) => p.id === "nvidia")).toMatchObject({ kind: "openai", base: "https://integrate.api.nvidia.com/v1", needsKey: true, group: "free" });
    expect(AI_PRESETS.filter((p) => p.offline).map((p) => p.id)).toEqual(["ollama", "lmstudio"]);
    expect(AI_PRESETS.filter((p) => !p.needsKey).map((p) => p.id)).toEqual(["web", "ollama", "lmstudio"]);
  });
});

describe("discussions", () => {
  it("créer, écrire, ranger, supprimer", () => {
    let d: AiChats = { chats: [], current: null };
    d = newChat(d, 1);
    const a = d.current!;
    d = addMsg(d, a, { role: "user", content: "  Comment   faire un tableau\n en Typst ?" }, 2);
    expect(d.chats[0]!.title).toBe("Comment faire un tableau en Typst ?");
    d = newChat(d, 3);
    const b = d.current!;
    expect(d.chats[0]!.id).toBe(b);
    d = addMsg(d, a, { role: "assistant", content: "Avec #table" }, 4);
    expect(d.chats[0]!.id).toBe(a);
    expect(d.current).toBe(b);
    expect(d.chats[0]!.title).toBe("Comment faire un tableau en Typst ?");
    d = deleteChat(d, b);
    expect(d.current).toBe(a);
    d = deleteChat(d, a);
    expect(d).toEqual({ chats: [], current: null });
    expect(addMsg(d, "absent", { role: "user", content: "x" })).toBe(d);
  });
  it("nombre de discussions limité", () => {
    let d: AiChats = { chats: [], current: null };
    for (let i = 0; i < MAX_CHATS + 5; i++) d = newChat(d, i);
    expect(d.chats.length).toBe(MAX_CHATS);
  });
  it("titre long coupé proprement", () => {
    const t = chatTitle("a".repeat(100));
    expect(t.length).toBe(48);
    expect(t.endsWith("…")).toBe(true);
  });
  it("rangées par projet et relues ; données abîmées ignorées", () => {
    const s = mem();
    let d = newChat({ chats: [], current: null }, 1);
    d = addMsg(d, d.current!, { role: "user", content: "Q" });
    saveChats("C:/p1", d, s);
    expect(loadChats("C:/p1", s)).toEqual(d);
    expect(loadChats("C:/p2", s)).toEqual({ chats: [], current: null });
    s.setItem("typhive.ai.chats:C:/bad", "{pas du json");
    expect(loadChats("C:/bad", s)).toEqual({ chats: [], current: null });
    s.setItem("typhive.ai.chats:C:/old", JSON.stringify({ chats: [{ id: "x", title: "", msgs: [], updated: 0 }, null, { id: 3 }], current: "disparu" }));
    expect(loadChats("C:/old", s)).toEqual({ chats: [{ id: "x", title: "", msgs: [], updated: 0 }], current: "x" });
  });
  it("stockage plein : pas de plantage", () => {
    expect(() => saveChats("r", { chats: [], current: null }, { setItem: () => { throw new Error("QuotaExceeded"); } })).not.toThrow();
  });
  it("envoi : sans les erreurs, les plus récents, en commençant par une question", () => {
    expect(toSend([
      { role: "assistant", content: "bonjour" },
      { role: "user", content: "q1" },
      { role: "assistant", content: "Clé refusée", error: true },
      { role: "user", content: "q2" },
    ])).toEqual([{ role: "user", content: "q1" }, { role: "user", content: "q2" }]);
    const many = Array.from({ length: 100 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: String(i) }));
    const out = toSend(many);
    expect(out.length).toBeLessThanOrEqual(SENT_MSGS);
    expect(out[0]!.role).toBe("user");
    expect(out.at(-1)!.content).toBe("99");
  });
});

describe("blocs de code dans les réponses", () => {
  it("texte, code, texte", () => {
    expect(splitCode("Voici :\n```typst\n#table(columns: 2)[a][b]\n```\nVoilà.")).toEqual([
      { type: "text", text: "Voici :" },
      { type: "code", lang: "typst", code: "#table(columns: 2)[a][b]" },
      { type: "text", text: "Voilà." },
    ]);
  });
  it("plusieurs blocs, sans langue, lignes vides gardées", () => {
    const p = splitCode("```\na\n\nb\n```\n```Typ\nc\n```");
    expect(p).toEqual([{ type: "code", lang: "", code: "a\n\nb" }, { type: "code", lang: "typ", code: "c" }]);
  });
  it("bloc non fermé (réponse coupée) : jusqu'à la fin", () => {
    expect(splitCode("Début\n```typst\n= Titre\nsuite")).toEqual([{ type: "text", text: "Début" }, { type: "code", lang: "typst", code: "= Titre\nsuite" }]);
  });
  it("pas de bloc : un seul texte ; texte vide : rien", () => {
    expect(splitCode("Juste `x` en ligne")).toEqual([{ type: "text", text: "Juste `x` en ligne" }]);
    expect(splitCode("  \n ")).toEqual([]);
  });
  it("les ``` au milieu d'une ligne ne coupent pas le texte", () => {
    expect(splitCode("Écrivez ``` puis la langue")).toEqual([{ type: "text", text: "Écrivez ``` puis la langue" }]);
  });
});

describe("traductions de l'assistant", () => {
  it("services et messages du moteur Rust traduits en anglais et en allemand", async () => {
    const { EN } = await import("../i18n/en");
    const { DE } = await import("../i18n/de");
    const { translate } = await import("../i18n");
    const fs = await import("fs");
    const rust = fs.readFileSync("crates/typhive-core/src/ai.rs", "utf8");
    // Phrases affichées : Error::msg("…") et les phrases de explain_status (=> "…").
    const fromRust = [...rust.matchAll(/(?:Error::msg\(|=> )"([^"{]+)"/g)].map((m) => m[1]!).filter((s) => /^[A-ZÉ]/.test(s));
    expect(fromRust.length).toBeGreaterThan(12);
    const keys = [...fromRust, ...AI_PRESETS.map((p) => p.note), ...AI_PRESETS.map((p) => p.label).filter((s) => /[àéèêç«]|Autre|Copier/.test(s)), ...AI_GROUPS.map((g) => g[1])];
    for (const k of keys) {
      expect(EN[k], `EN manquant : ${k}`).toBeTruthy();
      expect(DE[k], `DE manquant : ${k}`).toBeTruthy();
    }
    expect(translate("Gemini a refusé de répondre (SAFETY).", "de")).toBe("Gemini hat die Antwort verweigert (SAFETY).");
  }, 30_000); // charge les deux gros fichiers de traduction : plus de 5 s sur une machine occupée
});

describe("service par projet et modifications", () => {
  it("chaque projet peut avoir son service ; le service par défaut sinon", () => {
    let prefs: Record<string, unknown> = { aiProvider: "groq" };
    expect(aiConfig(prefs, "C:/a").preset.id).toBe("groq");
    prefs = { ...prefs, aiProjectProvider: withProjectProvider(prefs, "C:/a", "claude") };
    expect(aiConfig(prefs, "C:/a")).toMatchObject({ projectChoice: true, model: "claude-opus-5-5" });
    expect(aiConfig(prefs, "C:/b").preset.id).toBe("groq");
    expect(aiConfig(prefs).preset.id).toBe("groq");
    // Revenir au service par défaut efface le choix propre au projet.
    prefs = { ...prefs, aiProjectProvider: withProjectProvider(prefs, "C:/a", "groq") };
    expect(prefs["aiProjectProvider"]).toEqual({});
    // Choix devenu inconnu (service retiré) : service par défaut.
    expect(aiConfig({ aiProvider: "groq", aiProjectProvider: { "C:/a": "disparu" } }, "C:/a").preset.id).toBe("groq");
  });
  it("état des modifications rangé dans le message ; réessayer retire l'erreur", () => {
    let d = newChat({ chats: [], current: null }, 1);
    const id = d.current!;
    d = addMsg(d, id, { role: "user", content: "q" });
    d = addMsg(d, id, { role: "assistant", content: "r" });
    d = setEditState(d, id, 1, 1, "ok", 3);
    expect(d.chats[0]!.msgs[1]!.edits).toEqual(["todo", "ok", "todo"]);
    d = setEditState(d, id, 1, 0, "missing", 3);
    expect(d.chats[0]!.msgs[1]!.edits).toEqual(["missing", "ok", "todo"]);
    expect(setEditState(d, id, 9, 0, "ok", 1)).toEqual(d);
    expect(dropLastError(d, id)).toEqual(d);
    d = addMsg(d, id, { role: "assistant", content: "Clé refusée", error: true });
    expect(dropLastError(d, id).chats[0]!.msgs.length).toBe(2);
  });
});

import { findInstructions, INSTRUCTIONS_FILE } from "./ai";
describe("fichier de consignes pour l'IA", () => {
  it("nouveau : dans settings ; existant : trouvé où qu'il soit", () => {
    expect(INSTRUCTIONS_FILE).toBe("settings/consignes-ia.md");
    expect(findInstructions(["main.typ", "consignes-ia.md"])).toBe("consignes-ia.md");
    expect(findInstructions(["docs/notes/Consignes_IA.md"])).toBe("docs/notes/Consignes_IA.md");
    expect(findInstructions(["a/b/consignes-ia.md", "consignes-ia.md", "settings/consignes-ia.md"])).toBe("settings/consignes-ia.md");
    expect(findInstructions(["a/b/consignes-ia.md", "x/consignes-ia.md"])).toBe("x/consignes-ia.md");
    expect(findInstructions(["main.typ"])).toBeNull();
    expect(findInstructions(["settings/consigne.ia.md"])).toBe("settings/consigne.ia.md");
    expect(findInstructions(["consignes-ia.md.bak", "consignes-ia.txt"])).toBeNull();
  });
});

import { deletesInstructions, renameLosesInstructions } from "./instructions";
describe("le fichier de consignes ne peut pas être supprimé (mais peut être déplacé)", () => {
  const files = ["main.typ", "settings/consignes-ia.md", "settings/theme.typ", "chap/01.typ"];
  it("refuse de supprimer le fichier lui-même, quel que soit son nom exact", () => {
    expect(deletesInstructions("settings/consignes-ia.md", files)).toBe(true);
    expect(deletesInstructions("Consigne.IA.md", files)).toBe(true);
  });
  it("refuse de supprimer le dossier qui le contient", () => {
    expect(deletesInstructions("settings", files)).toBe(true);
    expect(deletesInstructions("settings/", files)).toBe(true);
  });
  it("laisse supprimer tout le reste", () => {
    expect(deletesInstructions("settings/theme.typ", files)).toBe(false);
    expect(deletesInstructions("chap", files)).toBe(false);
    expect(deletesInstructions("set", files)).toBe(false);
  });
});

describe("renommer le fichier de consignes", () => {
  it("le déplacer ou changer la casse : permis", () => {
    expect(renameLosesInstructions("settings/consignes-ia.md", "docs/consignes-ia.md")).toBe(false);
    expect(renameLosesInstructions("consignes-ia.md", "settings/Consignes_IA.md")).toBe(false);
  });
  it("lui donner un nom que l'IA ne reconnaît plus : refusé", () => {
    expect(renameLosesInstructions("settings/consignes-ia.md", "settings/notes.md")).toBe(true);
    expect(renameLosesInstructions("settings/consignes-ia.md", "settings/consignes-ia.txt")).toBe(true);
  });
  it("les autres fichiers : aucune restriction", () => {
    expect(renameLosesInstructions("main.typ", "notes.md")).toBe(false);
  });
});

import { mentionedFiles, pickModel, shortReply, FULL_MSGS } from "./ai";

describe("économie de jetons et fichiers cités", () => {
  const files = ["main.typ", "chapitres/conclusion.typ", "chapitres/intro.typ", "images/logo.png", "data/mesures.csv"];
  it("les fichiers nommés dans la question sont reconnus (chemin, nom avec extension, ou @nom), sans faux positif", () => {
    expect(mentionedFiles("modifie dans conclusion.typ stp", files)).toEqual(["chapitres/conclusion.typ"]);
    expect(mentionedFiles("Regarde chapitres/intro.typ et @conclusion", files)).toEqual(["chapitres/conclusion.typ", "chapitres/intro.typ"]);
    expect(mentionedFiles("fais un tableau avec mesures.csv", files)).toEqual(["data/mesures.csv"]);
    expect(mentionedFiles("La conclusion est trop longue, et l'introduction ?", files)).toEqual([]); // un mot seul ne suffit pas
    expect(mentionedFiles("mets le logo.png", files)).toEqual([]); // pas une image (non lisible comme texte)
    expect(mentionedFiles("voir mymain.typ", files)).toEqual([]);
  });

  it("modèle léger pour une question simple, normal pour modifier / créer / un PDF ; un modèle choisi à la main est respecté", () => {
    const gemini = presetById("gemini");
    const cfg = { preset: gemini, model: gemini.model };
    expect(pickModel(cfg, "C'est quoi la différence entre #set et #show ?", { auto: true, files: 0 })).toBe("gemini-flash-lite-latest");
    expect(pickModel(cfg, "Ajoute un tableau des résultats", { auto: true, files: 0 })).toBe("gemini-flash-latest");
    expect(pickModel(cfg, "la conclusion est bcp trop longue, raccourcis-la", { auto: true, files: 0 })).toBe("gemini-flash-latest");
    expect(pickModel(cfg, "Lis ce document", { auto: true, files: 1 })).toBe("gemini-flash-latest");
    expect(pickModel(cfg, "Pourquoi ? " + "x".repeat(300), { auto: true, files: 0 })).toBe("gemini-flash-latest");
    expect(pickModel(cfg, "C'est quoi #set ?", { auto: false, files: 0 })).toBe("gemini-flash-latest"); // réglage coupé
    // L'utilisateur a choisi le modèle léger comme modèle : le choix auto passe au normal pour les vraies modifications.
    expect(pickModel({ preset: gemini, model: "gemini-flash-lite-latest" }, "Corrige l'équation", { auto: true, files: 0 })).toBe("gemini-flash-latest");
    expect(pickModel({ preset: gemini, model: "gemini-2.5-pro" }, "C'est quoi #set ?", { auto: true, files: 0 })).toBe("gemini-2.5-pro");
    const groq = presetById("groq"); // pas de modèle léger connu : rien ne change
    expect(pickModel({ preset: groq, model: groq.model }, "C'est quoi #set ?", { auto: true, files: 0 })).toBe(groq.model);
  });

  it("les vieux blocs de modification sont résumés en une ligne avec leur état ; les derniers messages partent en entier", () => {
    const block = (f: string) => `<<<<<<< ${f}\nancien texte très long\n=======\nnouveau texte très long\n>>>>>>>`;
    const old = { role: "assistant" as const, content: `Pourquoi : plus clair.\n${block("a.typ")}\n\n${block("b.typ")}\nVoilà.`, edits: ["ok", "no"] as ("ok" | "no")[] };
    expect(shortReply(old)).toBe("Pourquoi : plus clair.\n[Modification proposée de « a.typ » : acceptée]\n\n[Modification proposée de « b.typ » : refusée]\nVoilà.");
    const msgs = [{ role: "user" as const, content: "q1" }, old, { role: "user" as const, content: "q2" }, { ...old }];
    const sent = toSend(msgs);
    expect(FULL_MSGS).toBe(2);
    expect(sent[1]!.content).toContain("[Modification proposée de « a.typ » : acceptée]");
    expect(sent[3]!.content).toBe(old.content); // la dernière réponse reste entière
  });

  it("une pièce jointe n'est envoyée qu'avec sa question ; ensuite, seulement son nom", () => {
    const msgs = [
      { role: "user" as const, content: "Résume", files: ["C:\\Docs\\cours.pdf"] },
      { role: "assistant" as const, content: "Notes sur cours.pdf : …" },
      { role: "user" as const, content: "Et la page 2 ?", files: ["C:/Docs/capture.png"] },
    ];
    const sent = toSend(msgs);
    expect(sent[0]).toEqual({ role: "user", content: "Résume\n[Pièce(s) jointe(s) à cette question : cours.pdf]" });
    expect(sent[2]).toEqual({ role: "user", content: "Et la page 2 ?", files: ["C:/Docs/capture.png"] });
  });
});

describe("messages des pièces jointes traduits", () => {
  it("les erreurs (avec le nom du fichier) arrivent traduites", async () => {
    const { translate } = await import("../i18n");
    expect(translate("« cours.docx » : seuls les PDF et les images (PNG, JPG, WebP, GIF) peuvent être joints.", "en")).toBe("“cours.docx”: only PDFs and images (PNG, JPG, WebP, GIF) can be attached.");
    expect(translate("5 pièces jointes au plus par question.", "de")).toBe("Höchstens 5 Anhänge pro Frage.");
    expect(translate("« gros.pdf » est trop gros pour être envoyé à l'IA (15 Mo au plus).", "en")).toBe("“gros.pdf” is too big to send to the AI (15 MB at most).");
  });
});

import { isHello, isQuickText, needsTools, seconds, SELECTION_ACTIONS, selectionQuestion } from "./ai";
import { EN } from "../i18n/en";
import { DE } from "../i18n/de";
import { fixQuestion } from "./ai-edits";
describe("demande courte sur un texte (une seule réponse)", () => {
  const quick = (s: string, o = {}) => isQuickText(s, { files: 0, ...o });
  it("corriger, relire, reformuler, traduire : oui, en trois langues", () => {
    for (const s of ["relis ce texte et corrige la syntaxe", "corrige l'orthographe", "Y a-t-il des fautes ?", "reformule ce paragraphe", "traduis l'introduction en anglais", "Fix the spelling", "rephrase this", "Korrigiere die Rechtschreibung", "corrige conclusion-tableaux.typ"]) expect(quick(s), s).toBe(true);
  });
  it("mise en page, erreurs, tout le projet, création : non, il faut les outils", () => {
    for (const s of ["corrige l'erreur de compilation", "corrige le tableau", "corrige tout le projet", "traduis tous les fichiers", "ajoute un paragraphe et corrige les fautes", "corrige la mise en page", "corrige l'équation", "bonjour", "c'est quoi #set ?", "corrige " + "x".repeat(300)]) expect(quick(s), s).toBe(false);
    expect([quick("corrige", { files: 1 }), quick("corrige", { debug: true })]).toEqual([false, false]);
  });
  it("« erreurs d'orthographe » : des fautes de langue, donc une demande courte", () => {
    for (const s of ["corrige les erreurs d'orthographe", "corrige les erreurs de grammaire et d'orthographe", "corrige les erreurs d’accord", "corrige les erreurs de français", "fix the spelling errors", "fix the spelling and grammar errors", "korrigiere die Rechtschreibfehler", "korrigiere die Tippfehler"]) expect(quick(s), s).toBe(true);
    for (const s of ["corrige les erreurs d'orthographe et l'erreur de compilation", "corrige les erreurs", "korrigiere die Fehler", "fix the errors"]) expect(quick(s), s).toBe(false);
  });
  it("tout le document, dans un projet de plusieurs fichiers : pas seulement le fichier ouvert", () => {
    for (const s of ["traduis le rapport en anglais", "corrige les fautes du document", "corrige l'orthographe de mon mémoire", "traduis la thèse", "corrige les fautes partout", "translate the report into French", "proofread my thesis", "übersetze das Dokument ins Englische", "korrigiere die Rechtschreibung im ganzen Bericht"]) {
      expect(quick(s, { several: true }), s).toBe(false);
      if (!/ganze/.test(s)) expect(quick(s), s).toBe(true); // un seul fichier, ou l'IA n'a droit qu'au fichier ouvert : une réponse suffit
    }
    for (const s of ["corrige l'orthographe", "relis ce texte", "traduis l'introduction du rapport", "raccourcis la conclusion du mémoire", "reformule ce paragraphe", "traduis ce fichier en anglais", "corrige les fautes de la page de garde".replace("page de garde", "légende")]) expect(quick(s, { several: true }), s).toBe(true);
    // Clic droit sur un passage qui parle « du rapport » : toujours une demande courte.
    expect(quick("Traduis en anglais ce passage de « a.typ » (lignes 1–2) :\n```typst\nLe but du rapport.\n```", { several: true })).toBe(true);
  });
  it("clic droit sur un passage : rapide quel que soit son contenu, dans les trois langues", () => {
    const s = { file: "chap/tableaux.typ", text: "#table[erreur]\n" + "long ".repeat(500), line1: 1, line2: 9 };
    for (const dict of [{}, EN, DE] as Record<string, string>[]) {
      const tr = (k: string, v: Record<string, string | number> = {}) => Object.entries(v).reduce((a, [n, x]) => a.replaceAll(`{${n}}`, String(x)), dict[k] ?? k);
      for (const [a] of SELECTION_ACTIONS) expect(quick(selectionQuestion(a, s, tr)), `${a} ${dict === EN ? "en" : dict === DE ? "de" : "fr"}`).toBe(a !== "other");
      // Modifications ratées à refaire : il faut relire les fichiers, donc les outils.
      expect(quick(fixQuestion([{ file: "a.typ", search: "x", state: "missing" }], tr))).toBe(false);
    }
  });
  it("OUTILS seul : l'IA n'a pas le texte ; le mot dans une phrase ne compte pas", () => {
    expect([needsTools(" OUTILS. "), needsTools("**OUTILS**"), needsTools("Les OUTILS sont là"), needsTools("")]).toEqual([true, true, false, false]);
  });
  it("bonjour, essai : reconnus ; « continue », « oui », « essaie de… » gardent les outils", () => {
    for (const s of ["essai", "Test !", "bonjour", "Merci beaucoup", "ça marche ?", "comment vas tu", "Comment vas-tu ?", "ça va ?", "How are you?", "hello", "Hallo"]) expect(isHello(s), s).toBe(true);
    for (const s of ["continue", "oui", "essaie de corriger", "bonjour, corrige le titre", "test le document", ""]) expect(isHello(s), s).toBe(false);
  });
  it("durées lisibles", () => {
    expect([0, 8400, 59600, 65000, 3600000].map(seconds)).toEqual(["0 s", "8 s", "1 min 00 s", "1 min 05 s", "60 min 00 s"]);
  });
});
