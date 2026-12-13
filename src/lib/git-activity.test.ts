// Fenêtre « Git travaille… » : suivi des opérations Git longues (lib/git-activity.ts), branchement dans api.ts
// et affichage (GitActivity dans components/Shell.tsx).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { api } from "../api";
import { GitActivity } from "../components/Shell";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { activityTitle, GIT_LABELS, gitJobs, SHOW_AFTER_MS, SLOW_MS, trackGit, visibleGitJobs, WORK_LABELS } from "./git-activity";

/** Promesse qu'on termine soi-même, pour regarder la fenêtre pendant que « Git tourne ». */
function pending<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const labels = () => gitJobs().map((j) => j.label);
const show = (at: number) => renderToStaticMarkup(createElement(GitActivity, { at }));

beforeEach(() => invoke.mockReset());

describe("suivi des opérations Git", () => {
  it("une opération longue est suivie pendant qu'elle tourne, puis retirée, qu'elle réussisse ou échoue", async () => {
    const ok = pending<string>();
    const a = trackGit("git_push", () => ok.promise);
    expect(labels()).toEqual(["Envoi de vos changements sur GitHub…"]);
    ok.resolve("envoyé");
    expect(await a).toBe("envoyé");
    expect(gitJobs()).toEqual([]);

    const ko = pending<string>();
    const b = trackGit("git_pull", () => ko.promise);
    expect(gitJobs()).toHaveLength(1);
    ko.reject(new Error("réseau coupé"));
    await expect(b).rejects.toThrow("réseau coupé");
    expect(gitJobs()).toEqual([]);

    // une erreur levée avant même la promesse ne laisse pas non plus la fenêtre ouverte pour toujours
    await expect(trackGit("git_commit", () => { throw new Error("verrou"); })).rejects.toThrow("verrou");
    expect(gitJobs()).toEqual([]);
  });

  it("les commandes rapides (lecture d'un fichier, état Git…) ne sont pas suivies", async () => {
    const p = pending<string>();
    const a = trackGit("read_text", () => p.promise);
    const b = trackGit("git_status", () => p.promise);
    expect(gitJobs()).toEqual([]);
    p.resolve("x");
    await Promise.all([a, b]);
  });

  it("rien ne s'affiche pendant les premières 800 ms ; deux opérations de même nature ne font qu'une ligne", () => {
    const t0 = 1_000_000;
    const list = [
      { id: 1, label: "A", since: t0, git: true },
      { id: 2, label: "A", since: t0 + 3000, git: true },
      { id: 3, label: "B", since: t0 + 4500, git: false },
    ];
    expect(visibleGitJobs(list, t0 + SHOW_AFTER_MS - 1)).toEqual([]);
    expect(visibleGitJobs(list, t0 + 5000)).toEqual([{ label: "A", seconds: 5, git: true }]);
    expect(visibleGitJobs(list, t0 + 5300)).toEqual([{ label: "A", seconds: 5, git: true }, { label: "B", seconds: 0, git: false }]);
    expect(activityTitle(visibleGitJobs(list, t0 + 5000))).toBe("Git travaille…");
    expect(activityTitle(visibleGitJobs(list, t0 + 5300))).toBe("Typhive travaille…");
  });

  it("branché sur les vraies commandes : un téléchargement ou un envoi passe par la fenêtre, une lecture non", async () => {
    const clone = pending<string>();
    invoke.mockImplementation((cmd: string) => (cmd === "github_clone" ? clone.promise : Promise.resolve("texte")));
    const c = api.githubClone("https://github.com/labo/these.git", "C:/Projets");
    expect(invoke).toHaveBeenCalledWith("github_clone", { cloneUrl: "https://github.com/labo/these.git", parent: "C:/Projets" });
    expect(labels()).toEqual(["Téléchargement du projet depuis GitHub…"]);
    await api.readText("C:/Projets/these", "main.typ");
    expect(labels()).toEqual(["Téléchargement du projet depuis GitHub…"]);
    clone.resolve("C:/Projets/these");
    expect(await c).toBe("C:/Projets/these");
    expect(gitJobs()).toEqual([]);
  });

  it("chaque commande suivie existe vraiment dans api.ts, et chaque phrase est traduite", () => {
    const src = readFileSync(new URL("../api.ts", import.meta.url), "utf8");
    expect(Object.keys(GIT_LABELS).filter((k) => k in WORK_LABELS)).toEqual([]);
    for (const [cmd, label] of Object.entries({ ...GIT_LABELS, ...WORK_LABELS })) {
      expect(src, cmd).toContain(`"${cmd}"`);
      expect(EN[label], label).toBeTruthy();
      expect(DE[label], label).toBeTruthy();
    }
  });
});

describe("fenêtre « Git travaille… »", () => {
  it("export PDF ou modèle (pas Git) : la fenêtre s'intitule « Typhive travaille… »", async () => {
    const p = pending<number>();
    invoke.mockImplementation(() => p.promise);
    const run = api.exportPdf({ root: "C:/p", main: "main.typ", overlay: {} }, "C:/p/these.pdf");
    const since = gitJobs()[0].since;
    const html = show(since + 3000);
    expect(html).toContain("Typhive travaille…");
    expect(html).toContain("Export du document en PDF…");
    expect(html).not.toContain("Git travaille");
    p.resolve(12);
    expect(await run).toBe(12);
    expect(gitJobs()).toEqual([]);
  });

  it("apparaît après un court délai avec ce que fait Git et le temps écoulé ; rassure si cela dure ; disparaît à la fin", async () => {
    const p = pending<void>();
    const run = trackGit("github_publish", () => p.promise);
    const since = gitJobs()[0].since;

    expect(show(since + 200)).toBe(""); // opération rapide : aucune fenêtre qui clignote
    const html = show(since + 2500);
    expect(html).toContain("Git travaille…");
    expect(html).toContain("Publication du projet sur GitHub…");
    expect(html).toContain("2 s");
    expect(html).toContain("Vous pouvez continuer à écrire pendant ce temps.");
    expect(html).not.toContain("lente");
    expect(html).toContain('role="status"'); // annoncée aux lecteurs d'écran, sans voler le clavier
    expect(html).toContain("pointer-events-none"); // ne bloque aucun clic

    expect(show(since + SLOW_MS + 500)).toContain("La connexion semble lente. Votre travail est en sécurité");

    p.resolve();
    await run;
    expect(show(since + 60_000)).toBe("");
  });
});
