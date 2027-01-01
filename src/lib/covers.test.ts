// Home page as covers: colours, order, search, dates, then the page itself.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: [string, Record<string, unknown>][] = [];
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: Record<string, unknown> = {}) => { calls.push([cmd, args]); return Promise.resolve(null); },
}));
import { forgetProject, setPref } from "../actions";
import { PROJECTS_OPEN, Welcome } from "../components/Home";
import { useStore } from "../store";
import { colorOf, COLORS_PREF, contrast, COVER_COLORS, paint, homeProjects, searchProjects, whenLabel, withColor } from "./covers";
import { ColorPicker } from "../components/Cover";
import { PINNED_PREF } from "./pinned";
import { movedValue } from "./relocate";

const A = "C:\\Cours\\Thèse", B = "C:\\Cours\\Rapport", C = "D:\\Vieux\\Rapport";

describe("couleur d'une couverture", () => {
  it("toujours la même pour un projet, où qu'il soit ; le choix l'emporte, quelle que soit l'écriture du chemin", () => {
    expect(colorOf({}, B)).toBe(colorOf({}, C));
    const other = ((colorOf({}, A) as number) + 1) % COVER_COLORS.length;
    const prefs = { [COLORS_PREF]: withColor({}, A, other) };
    expect(colorOf(prefs, A)).toBe(other);
    expect(colorOf(prefs, "c:/cours/thèse/")).toBe(other);
    expect(colorOf(prefs, B)).toBe(colorOf({}, B));
  });
  it("changer de couleur remplace l'ancienne ; un réglage abîmé ne casse rien", () => {
    const once = { [COLORS_PREF]: withColor({}, A, 1) };
    expect(withColor(once, "c:/cours/thèse", 2)).toEqual({ "c:/cours/thèse": 2 });
    for (const bad of ["x", null, [1], { [A]: 99 }, { [A]: "2" }, { [A]: -1 }, { [A]: "#12" }, { [A]: "red;}" }, { [A]: 1.5 }]) expect(colorOf({ [COLORS_PREF]: bad }, A)).toBe(colorOf({}, A));
  });
  it("plusieurs couleurs servent vraiment", () => {
    const used = new Set(Array.from({ length: 40 }, (_, i) => colorOf({}, `C:/p/projet ${i}`)));
    expect(used.size).toBe(COVER_COLORS.length);
  });
  it("le texte se lit sur chaque couleur (contraste d'au moins 4,5)", () => {
    const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i]!, 0);
    for (const c of COVER_COLORS) expect((lum(c.bg) + 0.05) / (lum(c.fg) + 0.05), c.name).toBeGreaterThan(4.5);
  });
  it("n'importe quelle couleur : gardée, et le nom reste lisible dessus", () => {
    const prefs = { [COLORS_PREF]: withColor({ [COLORS_PREF]: { [B]: 2 } }, A, "#12ab9F") };
    expect(prefs[COLORS_PREF]).toEqual({ [B]: 2, [A]: "#12ab9F" });
    expect(colorOf(prefs, "c:/cours/thèse/")).toBe("#12ab9F");
    expect(paint(3)).toBe(COVER_COLORS[3]);
    expect(paint("n'importe quoi")).toBe(COVER_COLORS[0]);
    const hex = (n: number) => n.toString(16).padStart(2, "0"), nums = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
      const bg = "#" + hex(r) + hex(g) + hex(b), p = paint(bg);
      expect(p.bg).toBe(bg);
      if (contrast(nums(bg), nums(p.fg)) < 4.5) throw new Error(`illisible : ${bg} / ${p.fg}`);
    }
  });
  it("suit le projet quand son dossier est renommé ou déplacé", () => {
    expect(movedValue({ [A]: 3, [B]: 1 }, A, "D:\\Neuf")).toEqual({ "D:\\Neuf": 3, [B]: 1 });
  });
});

describe("choix de la couleur", () => {
  const draw = (value: number | string) => renderToStaticMarkup(createElement(ColorPicker, { value, onChange: () => {} }));
  it("cinq couleurs d'un clic, puis « Autre » pour n'importe laquelle", () => {
    const html = draw(1);
    expect(html.match(/role="radio"/g)).toHaveLength(5);
    expect(html).toContain('type="color"');
    expect(html).toContain("<span>Autre</span>");
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });
  it("une couleur libre, ou l'ancienne sixième couleur, s'affiche dans « Autre »", () => {
    expect(draw("#123456")).toContain("background:#123456");
    expect(draw(5)).toContain("background:" + COVER_COLORS[5].bg);
    expect(draw(5)).not.toContain('aria-checked="true"');
  });
});

describe("ordre et recherche", () => {
  it("épinglés d'abord, puis récents, chacun une fois ; deux projets du même nom se distinguent", () => {
    const l = homeProjects([B, A, C], ["c:/cours/thèse"]);
    expect(l.map((p) => p.root)).toEqual(["c:/cours/thèse", B, C]);
    expect(l.map((p) => p.pinned)).toEqual([true, false, false]);
    expect(new Set(l.map((p) => p.label)).size).toBe(3);
  });
  it("sans accents ni majuscules, dans le nom et l'emplacement, tous les mots", () => {
    const l = homeProjects([A, B, C], []);
    const find = (q: string) => searchProjects(l, q).map((p) => p.root);
    expect(find("these")).toEqual([A]);
    expect(find("RAPPORT vieux")).toEqual([C]);
    expect(find("  ")).toHaveLength(3);
    expect(find("absent")).toEqual([]);
  });
  it("dates : par jour de calendrier, pas par 24 heures", () => {
    const now = new Date(2026, 11, 17, 9, 0);
    const at = (...d: [number, number, number, number]) => whenLabel(new Date(...d).getTime() / 1000, now);
    expect(whenLabel(0, now)).toBe("");
    expect(at(2026, 11, 17, 1)).toBe("aujourd'hui");
    expect(at(2026, 11, 16, 23)).toBe("hier");
    expect(at(2026, 11, 12, 9)).toBe("il y a 5 jours");
    expect(at(2026, 10, 3, 9)).toBe("3 novembre");
    expect(at(2025, 2, 3, 9)).toBe("3 mars 2025");
    expect(at(2026, 11, 18, 9)).toBe("aujourd'hui"); // clock ahead
  });
});

describe("la page d'accueil", { timeout: 30_000 }, () => {
  const init = useStore.getInitialState();
  const saved = { ...init };
  const base = useStore.getState().settings;
  beforeEach(() => { calls.length = 0; });
  afterEach(() => { Object.assign(init, saved); useStore.setState({ settings: base }); });
  const page = (recent: string[], prefs: Record<string, unknown> = {}) => {
    useStore.setState({ settings: { ...base, recent_projects: recent, prefs } });
    Object.assign(init, { settings: useStore.getState().settings });
    return renderToStaticMarkup(createElement(Welcome));
  };
  it("les projets sont là dès le premier affichage, en couvertures, avec leur nom", () => {
    const html = page([A, B], { [PINNED_PREF]: [B], [COLORS_PREF]: { [A]: 4 } });
    expect(html).toContain('data-testid="home-covers"');
    expect(html.match(/class="cover"/g)).toHaveLength(3); // two projects, and the pinned one in its own section
    expect(html).toContain('data-cover="4"');
    expect(html.indexOf("Rapport")).toBeLessThan(html.indexOf("Thèse"));
    expect(html.match(/title="Épinglé"/g)).toHaveLength(1);
  });
  it("sous chaque couverture, au survol : épingler, renommer, déplacer, retirer de l'accueil", () => {
    const html = page([A, B], { [PINNED_PREF]: [B] });
    expect(html.match(/data-testid="quick-actions"/g)).toHaveLength(2);
    for (const l of ["Désépingler", "Épingler en premier", "Renommer…", "Déplacer le dossier…", "Retirer de l&#x27;accueil"]) expect(html, l).toContain(`aria-label="${l}"`);
  });
  it("« Mes projets » se replie, et le choix est gardé", () => {
    expect(page([A, B], { [PROJECTS_OPEN]: false })).not.toContain('data-testid="home-covers"');
    expect(page([A, B], { [PROJECTS_OPEN]: false })).toContain('aria-expanded="false"');
    expect(page([A, B])).toContain('data-testid="home-covers"');
  });
  it("« Mes projets » a le même cadre que « Épinglés » et les modèles", () => {
    const html = page([A, B], { [PINNED_PREF]: [B] });
    const frame = (title: string) => new RegExp(`<section class="([^"]*)" aria-label="${title}"`).exec(html)?.[1];
    expect(frame("Mes projets")).toBeTruthy();
    expect(frame("Mes projets")).toBe(frame("Épinglés"));
    expect(frame("Mes projets")).toBe(frame("Modèles officiels"));
    // open: the "Covers" / "List" buttons are in the frame's bar
    expect(html).toContain('aria-label="Couvertures"');
    expect(page([A, B], { [PROJECTS_OPEN]: false })).not.toContain('aria-label="Couvertures"');
  });
  it("Nouveau projet, Ouvrir un dossier, Cloner et Gérer sont sur la même ligne", () => {
    const line = page([A], { [COLORS_PREF]: { [A]: "#123456" } }).split('data-testid="home-actions"')[1]!.split("</div>")[0]!;
    for (const b of ["Nouveau projet", "Ouvrir un dossier…", "Cloner depuis GitHub…", "Gérer Git et GitHub…"]) expect(line).toContain(b);
    expect(page([A], { [COLORS_PREF]: { [A]: "#123456" } })).toContain("--cover:#123456");
  });
  it("le compte GitHub est en haut à droite : une pastille, la fenêtre s'ouvre au clic", () => {
    const html = page([A]);
    expect(html).toContain('aria-label="Compte GitHub"');
    expect(html).not.toContain('data-testid="account-card"');
    expect(html.indexOf('data-testid="welcome-github"')).toBeLessThan(html.indexOf("Mes projets"));
  });
  it("en liste si on le préfère ; douze projets, puis « Tout afficher »", () => {
    const many = Array.from({ length: 15 }, (_, i) => `C:/p/projet ${i}`);
    expect(page(many, { homeView: "list" })).toContain('data-testid="home-list"');
    const html = page(many);
    expect(html.match(/class="cover"/g)).toHaveLength(12);
    expect(html).toContain("Tout afficher (15)");
    expect(page(many.slice(0, 12))).not.toContain("Tout afficher");
  });
  it("aucun projet : une invitation à commencer", () => {
    expect(page([])).toContain('data-testid="home-empty"');
  });
  it("« Retirer de l'accueil » l'enlève des épinglés et des récents, sans perdre les autres réglages", async () => {
    page([A, B], { [PINNED_PREF]: ["c:/cours/thèse"], autre: 1 });
    await forgetProject(A);
    const s = useStore.getState().settings;
    expect(s.recent_projects).toEqual([B]);
    expect(s.prefs).toMatchObject({ [PINNED_PREF]: [], autre: 1 });
    expect(calls.find(([c]) => c === "recent_change")).toBeTruthy();
    expect(calls.some(([c]) => /delete|trash/.test(c))).toBe(false);
    await setPref(COLORS_PREF, withColor(s.prefs, B, 2));
    expect(useStore.getState().settings.recent_projects).toEqual([B]);
  });
});
