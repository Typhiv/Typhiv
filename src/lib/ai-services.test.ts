// Simplified assistant: state of the services, starting cards, summary of changes.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
import { ServiceList } from "../components/AiServices";
import { DE as de } from "../i18n/de";
import { EN as en } from "../i18n/en";
import { AI_PRESETS, isQuickText, mentionedFiles, needsSettings, SERVICE_STATES, serviceState, shortList, starterQuestion, STATE_REASONS } from "./ai";
import { api } from "../api";
import { checkKey, forgetKeyCheck } from "./key-checks";
import { editStat } from "./ai-edits";

const by = (id: string) => AI_PRESETS.find((p) => p.id === id)!;
const fill = (d: Record<string, string> | null) => (k: string, v: Record<string, string | number>) => (d ? d[k]! : k).replace(/\{(\w+)\}/g, (_, x) => String(v[x]));

describe("état d'un service", () => {
  it("ne dit jamais « Prêt » sans preuve", () => {
    expect(serviceState(by("gemini"), true, null)).toBeNull();
    expect(serviceState(by("gemini"), true, false)).toBe("nokey");
    expect(serviceState(by("gemini"), true, true)).toBe("checking");
    expect(serviceState(by("gemini"), true, true, "ok")).toBe("ready");
    expect(serviceState(by("gemini"), true, true, "bad")).toBe("badkey");
    expect(serviceState(by("gemini"), true, true, "unknown")).toBe("unsure");
    expect(serviceState(by("gemini"), true, false, "ok")).toBe("nokey");
    expect(serviceState(by("gemini"), false, true)).toBe("offline");
    expect(serviceState(by("gemini"), false, false)).toBe("nokey");
    expect(serviceState(by("ollama"), false, null)).toBe("local");
    expect(serviceState(by("web"), true, null)).toBe("free");
    // "Settings" for everything that needs something from the person.
    for (const st of ["nokey", "badkey", "unsure", "local"] as const) { expect(SERVICE_STATES[st]).toBe("Paramètres"); expect(needsSettings(st)).toBe(true); expect(STATE_REASONS[st]).toBeTruthy(); }
    for (const st of ["ready", "free", "checking", "offline", null] as const) expect(needsSettings(st)).toBe(false);
  });
  it("la clé est demandée au service une fois par jour, et de nouveau si elle change", async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    const ask = vi.spyOn(api, "aiKeyCheck").mockResolvedValue("ok");
    const g = by("groq");
    expect(await Promise.all([checkKey(g, "u"), checkKey(g, "u")])).toEqual(["ok", "ok"]);
    expect(await checkKey(g, "u")).toBe("ok");
    expect(ask).toHaveBeenCalledTimes(1);
    expect([...kept.values()].join()).not.toMatch(/sk-|key/);
    await checkKey(g, "autre adresse");
    expect(ask).toHaveBeenCalledTimes(2);
    forgetKeyCheck("groq");
    ask.mockResolvedValue("bad");
    expect(await checkKey(g, "u")).toBe("bad");
    ask.mockResolvedValue("ok");
    expect(await checkKey(g, "u")).toBe("ok"); // a refusal is asked again
    vi.setSystemTime(Date.now() + 2 * 86_400_000);
    ask.mockRejectedValue(new Error("surcharge"));
    expect(await checkKey(g, "u")).toBe("ok"); // what it said before stays true
    vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  });
  it("tous les services sont dans la liste, un seul choisi", () => {
    const html = renderToStaticMarkup(createElement(ServiceList, { value: "groq", onPick: () => {} }));
    expect(html.match(/data-service=/g)).toHaveLength(AI_PRESETS.length);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).not.toContain('data-state="ready"><'); // keys not read yet
    // The chosen service is at the top, never hidden in "Other services"; the closed part says it has not been tried.
    expect(html.indexOf('data-service="groq"')).toBeLessThan(html.indexOf("data-others"));
    expect(html).not.toContain("<details open");
    expect(html.slice(html.indexOf("data-others"))).toContain("Pas encore essayés en vrai");
  });
  it("liste courte : les conseillés, le choisi, ceux qui ont une clé ; aucun service perdu ni en double", () => {
    const ids = (l: { id: string }[]) => l.map((p) => p.id);
    expect(ids(shortList("gemini", null).first)).toEqual(["gemini", "web", "nvidia"]);
    expect(ids(shortList("ollama", null).first)).toEqual(["gemini", "web", "nvidia", "ollama"]);
    expect(ids(shortList("gemini", { claude: true, groq: false }).first)).toEqual(["gemini", "web", "nvidia", "claude"]);
    for (const p of AI_PRESETS) {
      const { first, others } = shortList(p.id, { mistral: true });
      expect(ids([...first, ...others]).sort()).toEqual(ids(AI_PRESETS).sort());
      expect(ids(first)).toContain(p.id);
    }
  });
  it("les nouvelles phrases sont traduites", () => {
    for (const k of ["Autres services ({n})", "Pas encore essayés en vrai avec Typhiv : ils devraient marcher, mais ce n'est pas vérifié."]) for (const d of [en, de]) expect((d as Record<string, string>)[k], k).toBeTruthy();
  });
});

describe("cartes de démarrage", () => {
  const sel = { text: "Un mot.", line1: 3, line2: 3 };
  it.each([["fr", null], ["en", en], ["de", de]] as const)("%s : le fichier est cité, et la demande prend le chemin rapide", (_, dict) => {
    for (const k of ["fix", "improve"] as const) {
      const q = starterQuestion(k, "chap/intro.typ", null, fill(dict as Record<string, string> | null));
      expect(mentionedFiles(q, ["chap/intro.typ", "main.typ"])).toEqual(["chap/intro.typ"]);
      expect(isQuickText(q, { files: 0, several: true }), q).toBe(true);
      const s = starterQuestion(k, "chap/intro.typ", sel, fill(dict as Record<string, string> | null));
      expect(s).toContain("```typst\nUn mot.\n```");
      expect(isQuickText(s, { files: 0, several: true }), s).toBe(true);
    }
  });
  it("une sélection vide ne compte pas", () => {
    expect(starterQuestion("fix", "a.typ", { ...sel, text: "  " }, fill(null))).not.toContain("```");
  });
});

describe("résumé des changements", () => {
  it("compte les vraies lignes changées, et chaque fichier une fois", () => {
    expect(editStat([
      { file: "a.typ", search: "x\nvieux\ny", replace: "x\nneuf\nneuf 2\ny" },
      { file: "a.typ", search: "fin", replace: "" },
      { file: "b.typ", search: "", replace: "un\ndeux" },
    ])).toEqual({ files: 2, add: 4, del: 2 });
    expect(editStat([])).toEqual({ files: 0, add: 0, del: 0 });
  });
});
