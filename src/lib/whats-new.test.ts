// "What's new": which news to show (lib/whats-new.ts), when (showNewsIfUpdated) and the window itself.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { showNews, showNewsIfUpdated } from "../actions";
import { WhatsNewModal } from "../components/WhatsNew";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { useStore } from "../store";
import { installFakeApi, type FakeDisk } from "./fake-api";
import { compareVersions, NEWS, newsToShow, SEEN_PREF, type News } from "./whats-new";

const list: News[] = [
  { version: "0.4.0", items: ["quatre"] },
  { version: "0.3.10", items: ["trois-dix"] },
  { version: "0.3.7", items: ["trois-sept"] },
];
const versions = (n: News[]) => n.map((x) => x.version);

describe("numéros de version et choix des nouveautés", () => {
  it("compare les numéros partie par partie (0.3.10 vient après 0.3.9)", () => {
    expect(compareVersions("0.3.10", "0.3.9")).toBe(1);
    expect(compareVersions("0.3.7", "0.3.7")).toBe(0);
    expect(compareVersions("0.3", "0.3.0")).toBe(0);
    expect(compareVersions("1.0.0", "0.99.99")).toBe(1);
    expect(compareVersions("0.2.9", "0.3.0")).toBe(-1);
  });

  it("après une mise à jour : toutes les versions manquées, jusqu'à la version installée comprise", () => {
    expect(versions(newsToShow("0.3.6", "0.4.0", true, list))).toEqual(["0.4.0", "0.3.10", "0.3.7"]);
    expect(versions(newsToShow("0.3.7", "0.3.10", true, list))).toEqual(["0.3.10"]);
    expect(newsToShow("0.4.0", "0.4.0", true, list)).toEqual([]);
    expect(newsToShow("0.4.0", "0.3.7", true, list)).toEqual([]); // back to an older version: nothing
  });

  it("toute première installation : rien ; ancien utilisateur qui découvre la fenêtre : seulement la version installée", () => {
    expect(newsToShow(null, "0.4.0", false, list)).toEqual([]);
    expect(versions(newsToShow(null, "0.3.10", true, list))).toEqual(["0.3.10"]);
    expect(newsToShow(null, "0.1.0", true, list)).toEqual([]); // version compiled on the computer (0.1.0): nothing
  });

  it("les nouveautés sont rangées de la plus récente à la plus ancienne, et chaque phrase est traduite", () => {
    for (let i = 1; i < NEWS.length; i++) expect(compareVersions(NEWS[i - 1].version, NEWS[i].version)).toBe(1);
    for (const n of NEWS) {
      expect(n.items.length).toBeGreaterThan(0);
      for (const item of n.items) { expect(EN[item], item).toBeTruthy(); expect(DE[item], item).toBeTruthy(); }
    }
  });
});

describe("au démarrage", () => {
  const initial = useStore.getState().settings;
  let disk: FakeDisk;
  const settings = (prefs: Record<string, unknown>, recent: string[] = []) => useStore.setState({ settings: { ...initial, prefs, recent_projects: recent }, modal: null, user: null });
  const seen = () => useStore.getState().settings.prefs[SEEN_PREF];
  const modal = () => useStore.getState().modal as { type: string; news?: News[] } | null;
  beforeEach(() => { disk = installFakeApi({}); });
  afterEach(() => useStore.setState({ settings: initial, modal: null }));

  it("un utilisateur qui reçoit la mise à jour voit la fenêtre une seule fois", async () => {
    const v = NEWS[0].version;
    settings({ theme: "dark" }, ["C:/Projets/these"]);
    await showNewsIfUpdated(v);
    expect(modal()?.type).toBe("whats-new");
    expect(versions(modal()!.news!)).toEqual([v]);
    expect(seen()).toBe(v);
    expect(disk.calls).toContain("saveSettings"); // remembered for the next starts

    useStore.setState({ modal: null });
    await showNewsIfUpdated(v);
    expect(modal()).toBeNull();
  });

  it("toute première installation : le mot de bienvenue seul, une fois, et la version est retenue pour la prochaine mise à jour", async () => {
    settings({ uiLang: "fr" });
    await showNewsIfUpdated(NEWS[0].version);
    expect(modal()).toEqual({ type: "whats-new", news: [] });
    expect(seen()).toBe(NEWS[0].version);
    useStore.setState({ modal: null });
    await showNewsIfUpdated(NEWS[0].version);
    expect(modal()).toBeNull();
    const html = renderToStaticMarkup(createElement(WhatsNewModal, { news: [] }));
    expect(html).toContain("Bienvenue dans Typhiv");
    expect(html).toContain("thank you for trusting my app");
  });

  it("une autre fenêtre est déjà ouverte : on ne la cache pas, les nouveautés attendront le prochain démarrage", async () => {
    settings({ [SEEN_PREF]: "0.3.6" });
    useStore.setState({ modal: { type: "settings" } });
    await showNewsIfUpdated(NEWS[0].version);
    expect(modal()?.type).toBe("settings");
    expect(seen()).toBe("0.3.6");
  });

  it("la palette de commandes permet de les revoir", () => {
    showNews();
    expect(modal()?.type).toBe("whats-new");
    expect(modal()!.news![0]).toBe(NEWS[0]);
  });
});

describe("fenêtre « Quoi de neuf »", () => {
  it("montre le numéro de chaque version et ses nouveautés, avec un bouton « Compris »", () => {
    const html = renderToStaticMarkup(createElement(WhatsNewModal, { news: NEWS.slice(0, 1) }));
    expect(html).toContain("Quoi de neuf dans Typhiv");
    expect(html).toContain(`Version ${NEWS[0].version}`);
    for (const item of NEWS[0].items) expect(html).toContain(item.replace(/'/g, "&#x27;"));
    expect(html).toContain("thank you for trusting my app");
    expect(html).toContain("Compris");
  });
});
