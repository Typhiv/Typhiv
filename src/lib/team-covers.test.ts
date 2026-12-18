// Page Équipes : les projets en couvertures, comme à l'accueil (ou en liste si on le préfère).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
(globalThis as { window?: unknown }).window ??= new EventTarget();
const { Projects } = await import("../components/TeamSection");
const { useStore } = await import("../store");

const repo = (name: string, extra: Record<string, unknown> = {}) => ({
  name, full_name: `equipe/${name}`, private: true, html_url: "", clone_url: "", description: null, pushed_at: "2026-12-17T10:00:00Z",
  can_write: true, can_admin: true, local_path: null, ...extra,
});
const team = { login: "equipe", avatar_url: "", repos: [], reminders: [], reminders_error: null, topics: [], topics_error: null, subteams: [], all_subteams: true, owner: true, everyone_sees_all: true };
const space = (repos: ReturnType<typeof repo>[]) => ({ org: "equipe", sub: null, name: "equipe", reminders: [], reminders_error: null, topics_error: null, repos });

describe("projets d'une équipe", { timeout: 30_000 }, () => {
  const draw = (prefs: Record<string, unknown>) => {
    useStore.setState({ settings: { ...useStore.getState().settings, prefs } });
    // Le rendu « serveur » lit l'état initial du magasin.
    Object.assign(useStore.getInitialState(), { settings: useStore.getState().settings });
    return renderToStaticMarkup(createElement(Projects, { team: team as never, space: space([repo("Astori-test", { local_path: "C:/p/Astori-test" }), repo("essai_2", { can_write: false })]) as never }));
  };
  it("en couvertures par défaut : un livre par projet, à télécharger ou à ouvrir, actions au survol", () => {
    const html = draw({});
    expect(html).toContain('data-testid="team-covers"');
    expect(html.match(/class="cover"/g)).toHaveLength(2);
    expect(html).toContain("☁ à télécharger");
    expect(html).toContain("lecture seule");
    expect(html).toContain('aria-label="Déplacer"');
    expect(html.match(/aria-label="Renommer"/g)).toHaveLength(2);
  });
  it("en liste si on l'a choisi à l'accueil", () => {
    const html = draw({ homeView: "list" });
    expect(html).not.toContain('data-testid="team-covers"');
    expect(html).toContain("Télécharger");
  });
});
