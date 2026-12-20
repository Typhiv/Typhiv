// Panneau Git : caches reconnus, .gitignore complété sans rien abîmer.
import { describe, expect, it } from "vitest";
import { cacheDir, cacheGroups, withIgnored } from "./git-cache";

describe("dossiers de cache dans les fichiers modifiés", () => {
  it("reconnaît le cache de Typwriter, vu chez l'utilisateur, et les autres caches", () => {
    expect(cacheDir(".typwriter/cache/previews/p3-ab12.png")).toBe(".typwriter/cache/");
    expect(cacheDir("outils/__pycache__/x.pyc")).toBe("outils/__pycache__/");
    expect(cacheDir("a\\.cache\\b.bin")).toBe("a/.cache/");
  });
  it("un fichier de travail n'est jamais pris pour un cache", () => {
    for (const p of ["main.typ", "cache.typ", "chapitres/cache-memoire.typ", "assets/cache"]) expect(cacheDir(p), p).toBeNull();
  });
  it("regroupe et compte, le plus gros d'abord", () => {
    const paths = [...Array.from({ length: 490 }, (_, i) => `.typwriter/cache/previews/p${i}.png`), "x/.cache/a", "main.typ"];
    expect(cacheGroups(paths)).toEqual([{ dir: ".typwriter/cache/", count: 490 }, { dir: "x/.cache/", count: 1 }]);
    expect(cacheGroups(["main.typ"])).toEqual([]);
  });
});

describe(".gitignore complété", () => {
  it("ajoute à la fin, une seule fois, en gardant le reste et les fins de ligne", () => {
    expect(withIgnored("build/\n.typhive/cache/\n", [".typwriter/cache/"])).toBe("build/\n.typhive/cache/\n.typwriter/cache/\n");
    expect(withIgnored("build/", [".typwriter/cache/"])).toBe("build/\n.typwriter/cache/\n");
    expect(withIgnored("build/\r\n", ["a/cache/"])).toBe("build/\r\na/cache/\r\n");
    expect(withIgnored("", ["a/cache/"])).toBe("a/cache/\n");
  });
  it("déjà là (avec ou sans « / ») : rien ne change", () => {
    expect(withIgnored("/.typwriter/cache/\n", [".typwriter/cache/"])).toBe("/.typwriter/cache/\n");
    expect(withIgnored(".typwriter/cache\n", [".typwriter/cache/"])).toBe(".typwriter/cache\n");
  });
});

describe("panneau Git, mode Avancé, avec 490 fichiers de cache", { timeout: 30_000 }, () => {
  it("la liste est repliée, le bouton « Enregistrer » reste visible, les caches sont signalés", async () => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { GitPanel } = await import("../panels/GitPanel");
    const files = [...Array.from({ length: 490 }, (_, i) => ({ path: `.typwriter/cache/previews/p${i}.png`, index: "?", worktree: "?", conflicted: false })),
      { path: "main.typ", index: " ", worktree: "M", conflicted: false }];
    const git = { is_repo: true, branch: "main", upstream: null, ahead: 0, behind: 0, files, has_remote: false, in_merge: false, identity_missing: false };
    const draw = (list: typeof files) => renderToStaticMarkup(createElement(GitPanel, { project: { root: "C:/p", log: [], tree: [], git: { ...git, files: list } } as never }));
    const html = draw(files);
    expect(html).toContain('data-testid="git-caches"');
    expect(html).toContain("490 fichier(s) de cache (.typwriter/cache/)");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Inclure main.typ");
    expect(html).toContain("Enregistrer la version (491)");
    // Peu de fichiers : la liste est ouverte, rien n'est signalé.
    const few = draw(files.slice(490));
    expect(few).toContain("Inclure main.typ");
    expect(few).not.toContain('data-testid="git-caches"');
    // Choix gardé, et mode Simple : la liste y est aussi, repliée au départ, sans cases à cocher.
    const { useStore } = await import("../store");
    const init = useStore.getInitialState(), before = init.settings;
    const withPrefs = (prefs: Record<string, unknown>, list: typeof files) => { init.settings = { ...before, prefs }; const h = draw(list); init.settings = before; return h; };
    expect(withPrefs({ gitFilesOpen: false }, files.slice(490))).not.toContain("Inclure main.typ");
    expect(withPrefs({ gitFilesOpen: true }, files)).toContain("Inclure main.typ");
    const simple = withPrefs({ gitSimple: true }, files.slice(490));
    expect(simple).toContain("1 fichier(s) modifié(s)");
    expect(simple).not.toContain(">main.typ<");
    const review = [...files.slice(490), { path: ".typhive/relecture/a-1.json", index: "?", worktree: "?", conflicted: false }];
    const opened = withPrefs({ gitSimple: true, gitFilesOpen: true }, review);
    expect(opened).toContain(">main.typ<");
    expect(opened).not.toContain("Inclure ");
    expect(opened).toContain(">✎ Correction proposée (relecture)<");
  });
});
