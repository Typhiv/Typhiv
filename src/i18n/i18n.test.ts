import { describe, expect, it } from "vitest";
import { translate } from "./index";
import { DE } from "./de";
import { EN } from "./en";
import { TOPICS } from "../components/HelpModal";
import { ACTIONS } from "../lib/keymap";
import { SYMBOL_GROUPS } from "../lib/symbols";

describe("i18n", () => {
  it("traduit un texte exact", () => {
    expect(translate("Enregistrer", "en")).toBe("Save");
    expect(translate("Enregistrer", "de")).toBe("Speichern");
    expect(translate("Enregistrer", "fr")).toBe("Enregistrer");
  });
  it("garde les espaces autour et ignore les espaces multiples", () => {
    expect(translate("  Annuler \n", "en")).toBe("  Cancel \n");
    expect(translate("Aucun  \n projet ouvert.", "en")).toBe("No project open.");
  });
  it("traduit les textes avec variables", () => {
    expect(translate("3 remplacement(s) dans 2 fichier(s)", "en")).toBe("3 replacement(s) in 2 file(s)");
    expect(translate("✓ Enregistré", "de")).toBe("✓ Gespeichert");
    expect(translate("« a.typ » existe déjà", "en")).toBe("“a.typ” already exists");
  });
  it("laisse un texte inconnu en français", () => {
    expect(translate("Un texte jamais vu", "en")).toBe("Un texte jamais vu");
  });
  it("les deux dictionnaires ont les mêmes clés et n'inventent aucune variable", () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(DE).sort());
    for (const k of Object.keys(EN)) {
      const vars = (s: string) => new Set(s.match(/\{\d+\}/g) ?? []);
      const known = vars(k);
      for (const v of vars(EN[k]!)) expect(known.has(v), `EN « ${k} » : ${v}`).toBe(true);
      for (const v of vars(DE[k]!)) expect(known.has(v), `DE « ${k} » : ${v}`).toBe(true);
    }
  });
  it("tous les textes de l'aide et tous les raccourcis sont traduits en anglais et en allemand", () => {
    const keys = [
      ...TOPICS.flatMap((t) => [t.title, ...t.body.flatMap((b) => (typeof b === "string" ? [b] : b.steps))]),
      ...ACTIONS.map((a) => a.label),
      "Raccourcis", "Voici les raccourcis actuels. Pour en changer : Réglages → Raccourcis. Les snippets peuvent aussi avoir le leur (panneau Snippets).",
    ];
    for (const k of keys) {
      expect(EN[k], `EN manquant : ${k.slice(0, 60)}`).toBeTruthy();
      expect(DE[k], `DE manquant : ${k.slice(0, 60)}`).toBeTruthy();
      expect(translate(k, "en")).not.toBe(k);
    }
  });
  it("traduit les messages d'erreur Git en français renvoyés par le moteur", () => {
    expect(translate("GitHub a refusé l'envoi : le dépôt en ligne contient des versions que vous n'avez pas encore. Cliquez sur « Récupérer », puis renvoyez.", "en")).toContain("GitHub refused the upload");
    expect(translate("En clair : impossible de lire l'identifiant. Texte d'origine : Cannot prompt", "de")).toBe("Auf Deutsch: impossible de lire l'identifiant. Originaltext: Cannot prompt");
  });
  it("la palette de symboles, la carte GitHub d'accueil et les nouveaux messages sont traduits", () => {
    const keys = [
      ...SYMBOL_GROUPS.map((g) => g.title),
      "Compte GitHub", "· Connecté à GitHub", "Se connecter à GitHub",
      "Connectez-vous une fois : vous restez connecté d'un lancement à l'autre, jusqu'à ce que vous vous déconnectiez.",
      "GitHub ne reconnaît plus cette connexion (jeton révoqué ou expiré) : reconnectez-vous une fois, elle sera ensuite conservée.",
      "Texte trop long pour une vérification.", "Trop de demandes au correcteur : réessayez dans une minute.",
      "Dépôt de modèles trop volumineux une fois décompressé.",
      "Document très long : la grammaire n'est vérifiée que sur les 180 000 premiers caractères.",
    ];
    for (const k of keys) {
      if (k !== "Relations") expect(translate(k, "en"), `EN : ${k}`).not.toBe(k);
      expect(translate(k, "de"), `DE : ${k}`).not.toBe(k);
    }
    expect(translate("Seuls vos propres dépôts peuvent être supprimés depuis Typhiv : « a/b » appartient à un autre compte.", "en")).toContain("belongs to another account");
    expect(translate("Cette sauvegarde est illisible, le projet n'a pas été modifié (zip).", "de")).toContain("nicht lesbar");
  });
});

// Les zones de texte (<textarea>) ne sont jamais traduites automatiquement (on ne touche pas au texte de l'utilisateur) :
// leur texte d'aide doit passer par t(), sinon il reste en français (vu en anglais : « Description (facultative) »).
describe("textes d'aide des zones de texte", () => {
  it("aucun texte traduisible écrit en dur dans un <textarea>", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith(".tsx")) files.push(p);
      }
    };
    walk("src");
    expect(files.length).toBeGreaterThan(20);
    const fixed: string[] = [];
    for (const f of files) {
      for (const tag of readFileSync(f, "utf8").match(/<textarea\b[\s\S]*?\/>/g) ?? []) {
        const m = /\splaceholder="([^"]+)"/.exec(tag);
        if (!m) continue;
        if (m[1] in EN) fixed.push(`${f} : ${m[1]}`);
      }
    }
    expect(fixed).toEqual([]);
  });
  it("les deux textes corrigés sont bien traduits", () => {
    expect(translate("Description (facultative)", "en")).toBe("Description (optional)");
    expect(translate("Code Typst", "de")).not.toBe("Code Typst");
  });
});

// Vu dans la vidéo de présentation : « Ne pas enregistrer » resté en français dans une fenêtre anglaise.
describe("boutons, titres et questions", () => {
  it("chaque phrase écrite dans un label, un titre ou un message est traduite", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "i18n" ? [] : walk(join(d, e.name))) : /\.tsx?$/.test(e.name) && !/test|fake-api|ai-tools/.test(e.name) ? [join(d, e.name)] : []));
    const names = new Set(["PDF, images", "Enter", "Deutsch", "English", "Français", "Label", "Cerebras", "Claude (Anthropic)", "DeepSeek", "Google Gemini", "Grok (xAI)", "Groq", "LM Studio", "Mistral", "NVIDIA (Nemotron)", "Ollama", "OpenAI (ChatGPT)"]);
    const missing = new Set<string>();
    let seen = 0;
    for (const f of walk("src")) {
      const code = readFileSync(f, "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
      for (const m of code.matchAll(/(?:label|title|message|confirm|placeholder)\s*[:=]\s*\{?([^\n]*)/g)) for (const q of m[1]!.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        const v = q[1]!;
        if (!/^[A-ZÀ-Ý«+✕✎▶][\p{L}' ’«»….,:()!?-]{3,}$/u.test(v) || !/[a-zà-ÿ]/.test(v) || names.has(v)) continue;
        seen++;
        if (!(v in EN)) missing.add(v);
      }
    }
    expect(seen).toBeGreaterThan(300);
    expect([...missing]).toEqual([]);
  });
});
