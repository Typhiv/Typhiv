// Assistant épuré : état des services, cartes de démarrage, résumé des changements.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
import { ServiceList } from "../components/AiServices";
import { DE as de } from "../i18n/de";
import { EN as en } from "../i18n/en";
import { AI_PRESETS, isQuickText, mentionedFiles, serviceState, starterQuestion } from "./ai";
import { editStat } from "./ai-edits";

const by = (id: string) => AI_PRESETS.find((p) => p.id === id)!;
const fill = (d: Record<string, string> | null) => (k: string, v: Record<string, string | number>) => (d ? d[k]! : k).replace(/\{(\w+)\}/g, (_, x) => String(v[x]));

describe("état d'un service", () => {
  it("ne dit jamais « Prêt » sans preuve", () => {
    expect(serviceState(by("gemini"), true, null)).toBeNull();
    expect(serviceState(by("gemini"), true, false)).toBe("nokey");
    expect(serviceState(by("gemini"), true, true)).toBe("ready");
    expect(serviceState(by("gemini"), false, true)).toBe("offline");
    expect(serviceState(by("gemini"), false, false)).toBe("nokey");
    expect(serviceState(by("ollama"), false, null)).toBe("local");
    expect(serviceState(by("web"), true, null)).toBe("ready");
  });
  it("tous les services sont dans la liste, un seul choisi", () => {
    const html = renderToStaticMarkup(createElement(ServiceList, { value: "groq", onPick: () => {} }));
    expect(html.match(/data-service=/g)).toHaveLength(AI_PRESETS.length);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).not.toContain('data-state="ready"><'); // clés pas encore lues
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
