// Accueil et équipes : récents sans projets supprimés, noms d'équipes seulement, changement de compte, point rouge.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Team, type TeamsOut } from "../api";
import { loadTeams, openProjectAt, recentChanges, refreshRecent, saveSettingsPatch } from "../actions";
import { AccountSelect } from "../components/AccountSelect";
import { TeamSections } from "../components/TeamSection";
import { TeamsPage } from "../components/TeamsPage";
import { FilesPanel } from "../panels/FilesPanel";
import { emptyProject, useStore } from "../store";
import { installFakeApi, sleep } from "./fake-api";

const initial = useStore.getState().settings;
const who = (login: string) => ({ login, id: 1, name: login, avatar_url: "", noreply_email: "" });
const team = (login: string): Team => ({
  login, avatar_url: "", reminders: [], reminders_error: null, topics: [], topics_error: null, subteams: [], all_subteams: true, owner: false, everyone_sees_all: true,
  repos: [{ name: "these-secrete", full_name: login + "/these-secrete", html_url: "", clone_url: "", private: true, can_write: true, local_path: null, updated_at: null } as unknown as Team["repos"][number]],
});
const out = (...l: string[]): TeamsOut => ({ teams: l.map(team), fetched_at: null, error: null });
const init = useStore.getInitialState() as unknown as Record<string, unknown>;
function html<P extends object>(c: ComponentType<P>, props: P) {
  const saved = { ...init };
  Object.assign(init, useStore.getState());
  try { return renderToStaticMarkup(createElement(c, props)); } finally { Object.assign(init, saved); }
}
const recent = () => useStore.getState().settings.recent_projects;

beforeEach(() => {
  installFakeApi({ "main.typ": "x", "chap/un.typ": "y" });
  useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], online: true, user: who("lea"), accounts: [who("lea"), who("malik")] as never, teams: null, settings: { ...initial, prefs: {}, recent_projects: ["C:/a", "C:/b", "C:/c"] } });
});
afterEach(async () => { await sleep(10); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], user: null, accounts: [], teams: null, settings: initial }); });

describe("projets récents", () => {
  it("un projet supprimé quitte la liste ; une panne ne l'efface pas", async () => {
    vi.spyOn(api, "recentList").mockResolvedValueOnce(["C:/a", "C:/c"]);
    await refreshRecent();
    expect(recent()).toEqual(["C:/a", "C:/c"]);
    vi.spyOn(api, "recentList").mockRejectedValueOnce(new Error("panne"));
    await refreshRecent();
    expect(recent()).toEqual(["C:/a", "C:/c"]);
  });
  it("cliquer sur un projet disparu : le message, puis la liste est relue", async () => {
    vi.mocked(api.openProject).mockRejectedValueOnce("Le dossier « C:/b » n'existe plus");
    const list = vi.spyOn(api, "recentList").mockResolvedValue(["C:/a", "C:/c"]);
    await openProjectAt("C:/b");
    await sleep(5);
    expect(list).toHaveBeenCalledOnce();
    expect(recent()).toEqual(["C:/a", "C:/c"]);
  });
  it("retirer, tout effacer, déplacer : le moteur est prévenu (avant, la liste revenait)", async () => {
    const change = vi.spyOn(api, "recentChange").mockResolvedValue([]);
    await saveSettingsPatch({ recent_projects: ["C:/a", "C:/c"] });
    await saveSettingsPatch({ recent_projects: ["C:/a", "D:/c"] });
    await saveSettingsPatch({ recent_projects: [] });
    await saveSettingsPatch({ autosave: true });
    expect(change.mock.calls.map((c) => c[0])).toEqual([[["C:/b", null]], [["C:/c", "D:/c"]], [["C:/a", null], ["D:/c", null]]]);
    expect(recentChanges(["a", "b"], ["b", "a"])).toEqual([]);
  });
});

describe("équipes", () => {
  it("accueil : seulement le nom des équipes, pas leurs projets", () => {
    useStore.setState({ teams: out("labo", "club") });
    const h = html(TeamSections, {});
    expect(h).toMatch(/labo[^]*club/);
    expect(h).not.toMatch(/these-secrete|Télécharger/);
  });
  it("la page Équipes permet de changer de compte, ou d'en ajouter un", () => {
    useStore.setState({ teams: out("labo") });
    const h = html(TeamsPage, {});
    expect(h).toContain("Changer de compte GitHub");
    expect(h).toMatch(/@lea[^]*@malik[^]*Ajouter un autre compte/);
    useStore.setState({ accounts: [] });
    expect(html(AccountSelect, {})).toContain("@lea");
    useStore.setState({ user: null });
    expect(html(AccountSelect, {})).toBe("");
  });
  it("compte changé pendant la lecture : les équipes du nouveau compte sont lues, jamais celles de l'ancien", async () => {
    let first!: (v: TeamsOut) => void;
    const list = vi.mocked(api.teamList).mockImplementation(async (refresh) => {
      const me = useStore.getState().user!.login;
      if (!refresh) return out();
      return me === "lea" ? new Promise<TeamsOut>((r) => { first = r; }) : out("equipe-de-malik");
    });
    const a = loadTeams(true);
    await sleep(5);
    useStore.setState({ user: who("malik") });
    const b = loadTeams(true);
    first(out("equipe-de-lea"));
    await Promise.all([a, b]);
    expect(useStore.getState().teams?.teams.map((x) => x.login)).toEqual(["equipe-de-malik"]);
    expect(list).toHaveBeenCalled();
  });
});

describe("point rouge des fichiers pas enregistrés", () => {
  it("sur le fichier, et sur son dossier quand il est fermé ; plus rien une fois enregistré", async () => {
    const R = "C:/p";
    const tree = await api.listTree(R);
    const p = (saved: string, collapsed: string[]) => ({ ...emptyProject(R), main: "main.typ", tree, collapsed, buffers: { "chap/un.typ": "modifié" }, saved: { "chap/un.typ": saved } });
    const dots = (x: ReturnType<typeof p>) => { useStore.setState({ projects: { [R]: x } }); return html(FilesPanel, { project: x } as never).split("data-unsaved").length - 1; };
    expect(dots(p("y", []))).toBe(1);
    expect(dots(p("y", ["chap"]))).toBe(1);
    expect(dots(p("modifié", []))).toBe(0);
  });
});
