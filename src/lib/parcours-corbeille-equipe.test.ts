// Corbeille d'une équipe (projets et sous-équipes, administrateurs seulement) et retour à l'équipe quand on ferme son projet.
// Les échanges avec GitHub sont testés dans crates/typhive-core/tests/team_trash.rs.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type SubTeam, type Team, type TeamRepo } from "../api";
import { closeFolder, openProjectAt, purgeTeamTrash, restoreSubteam, restoreTeamProject, sweepTeamTrash, trashTeamProject } from "../actions";
import { TeamsPage } from "../components/TeamsPage";
import { TrashPage } from "../components/Trash";
import { useStore } from "../store";
import { answerModal, installFakeApi, sleep } from "./fake-api";
import { trashDaysLeft } from "./team-trash";

const initial = useStore.getState().settings;
const ROOT = "C:/projets/these";
const repo = (name: string, extra: Partial<TeamRepo> = {}): TeamRepo => ({ name, full_name: `labo/${name}`, private: true, html_url: "", clone_url: "", description: null, pushed_at: null, can_write: true, can_admin: true, local_path: null, ...extra });
const sub = (slug: string, repos: string[]): SubTeam => ({ slug, name: slug, description: null, parent: null, parent_slug: null, access: "member", secret: false, html_url: null, repos, reminders: [], reminders_error: null, topics: [], topics_error: null });
const team = (extra: Partial<Team> = {}): Team => ({ login: "labo", avatar_url: "", repos: [repo("these", { local_path: ROOT })], reminders: [], reminders_error: null, topics: [], topics_error: null, subteams: [sub("redac", ["labo/these"]), sub("figures", [])], all_subteams: true, owner: true, everyone_sees_all: null,
  trash: [repo("vieux", { trashed: "2026-12-20" })], trash_teams: [{ repo: "typhive-equipe-ancien-202612200900-relecture", name: "Relecture", trashed: "2026-12-20" }], ...extra });
const ops = () => vi.mocked(api.teamAdmin).mock.calls.map((c) => c[1]);
const toasts = () => useStore.getState().toasts.map((x) => x.text).join("\n");
// Rendu « serveur » : React lit l'état de départ du store, on y met donc l'état du moment.
const init = useStore.getInitialState() as unknown as Record<string, unknown>;
const html = (C: () => unknown) => {
  const keys = ["user", "teams", "panes", "teamPeople", "teamsPage", "online", "settings"];
  const saved = Object.fromEntries(keys.map((k) => [k, init[k]]));
  const now = useStore.getState() as unknown as Record<string, unknown>;
  for (const k of keys) init[k] = now[k];
  try { return renderToStaticMarkup(createElement(C as never)); } finally { Object.assign(init, saved); }
};
const put = (tm: Team) => { const out = { teams: [tm], fetched_at: "x", error: null }; vi.mocked(api.teamList).mockResolvedValue(out as never); useStore.setState({ teams: out as never }); };

beforeEach(() => {
  installFakeApi({ "main.typ": "x" });
  vi.mocked(api.teamAdmin).mockResolvedValue({ pending: false, sub: null });
  vi.mocked(api.teamCanManage).mockResolvedValue(true);
  const me = { login: "moi", id: 1, name: "moi", avatar_url: "", noreply_email: "" };
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], online: true, user: me, accounts: [me], teamPeople: {}, outbox: [], teamsPage: { open: false, org: null, sub: null }, settings: { ...initial, prefs: {} } });
  put(team());
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], user: null, accounts: [], teams: null, trashOpen: false, teamsPage: { open: false, org: null, sub: null }, settings: initial }); });

describe("« Fermer ce dossier »", () => {
  const close = async (sub: string | null, root = ROOT) => {
    await openProjectAt(root, 0, { remember: false });
    useStore.setState({ teamsPage: { open: false, org: "labo", sub } });
    await closeFolder(0);
    return useStore.getState().teamsPage;
  };
  it("projet d'une équipe : retour à la sous-équipe d'où l'on vient, sinon à l'équipe", async () => {
    expect(await close("redac")).toEqual({ open: true, org: "labo", sub: "redac" });
    expect(await close("figures")).toEqual({ open: true, org: "labo", sub: null });
  });
  it("projet personnel : retour à l'accueil", async () => {
    expect((await close("redac", "C:/projets/perso")).open).toBe(false);
  });
});

describe("supprimer et remettre", () => {
  it("rien ne part sans confirmation, et la question dit ce qui se passe", async () => {
    const run = trashTeamProject(repo("these"));
    const q = (await answerModal(false)) as { message?: string; typed?: string };
    await run;
    expect(q.typed).toBe("these");
    expect(q.message).toContain("30 jours");
    expect(ops()).toEqual([]);
  });
  it("mettre à la corbeille, puis remettre", async () => {
    const run = trashTeamProject(repo("these")); await answerModal(true); await run;
    await restoreTeamProject(repo("these"));
    expect(ops()).toEqual([{ kind: "trash_project", repo: "these" }, { kind: "restore_project", repo: "these" }]);
    expect(api.teamCanManage).not.toHaveBeenCalled(); // pas besoin de l'autorisation de gérer l'équipe
  });
  it("sous-équipe remise en partie : ce qui manque est dit", async () => {
    vi.mocked(api.teamAdmin).mockResolvedValue({ pending: false, sub: "redac", problems: ["malik n'est plus dans l'équipe."] });
    await restoreSubteam("labo", "depot", "Relecture");
    expect(toasts()).toContain("malik n'est plus dans l'équipe.");
  });
  it("effacer pour toujours sans l'autorisation de GitHub : demandée, rien n'est effacé", async () => {
    vi.mocked(api.githubCanDelete).mockResolvedValue(false);
    const run = purgeTeamTrash("labo", "vieux"); await answerModal(true); await run;
    expect(useStore.getState().modal).toEqual({ type: "login", extra: "delete_repo", back: true });
    expect(ops()).toEqual([]);
  });
});

describe("après 30 jours", () => {
  const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
  it("les jours restants", () => {
    expect(trashDaysLeft("2026-12-20", day("2026-12-20"))).toBe(30);
    expect(trashDaysLeft("2026-12-20", day("2027-01-18"))).toBe(1);
    expect(trashDaysLeft("2026-12-20", day("2027-01-19"))).toBe(0);
    expect(trashDaysLeft("n'importe quoi", day("2030-01-01"))).toBe(30);
  });
  it("le ménage : jamais trop tôt, jamais par un simple membre, jamais sans l'autorisation", async () => {
    vi.mocked(api.githubCanDelete).mockResolvedValue(true);
    await sweepTeamTrash([team()], day("2027-01-18"));
    await sweepTeamTrash([team({ owner: false })], day("2027-02-01"));
    vi.mocked(api.githubCanDelete).mockResolvedValue(false);
    await sweepTeamTrash([team()], day("2027-02-01"));
    expect(ops()).toEqual([]);
    vi.mocked(api.githubCanDelete).mockResolvedValue(true);
    await sweepTeamTrash([team()], day("2027-02-01"));
    expect(ops()).toEqual([{ kind: "purge_trash", repo: "vieux", expired: true }, { kind: "purge_trash", repo: "typhive-equipe-ancien-202612200900-relecture", expired: true }]);
  });
});

describe("ce qui est affiché", () => {
  it("la corbeille montre l'équipe à ses administrateurs seulement", () => {
    expect(html(TrashPage)).toContain("vieux");
    expect(html(TrashPage)).toContain("Relecture");
    put(team({ owner: false }));
    expect(html(TrashPage)).not.toContain("vieux");
  });
  it("le bouton Supprimer des projets : administrateurs seulement, en couvertures comme en liste", () => {
    for (const view of [{}, { homeView: "list" }]) {
      useStore.setState({ teamsPage: { open: true, org: "labo", sub: null }, settings: { ...initial, prefs: view } });
      put(team());
      expect(html(TeamsPage)).toMatch(/Supprimer…/);
      put(team({ owner: false }));
      expect(html(TeamsPage)).not.toMatch(/Supprimer…/);
    }
  });
});
