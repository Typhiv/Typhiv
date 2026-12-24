// Travailler à plusieurs : rappel confié, avancement par chapitre, relecture demandée, fichiers communs. Faux moteur
// (fake-api.ts) ; les fichiers et l'envoi vers GitHub sont testés dans crates/typhive-core (progress.rs, commons.rs, tests/commons.rs, tests/team.rs).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type LinkedCommon, type ProgressStep, type Reminder, type SubTeam, type Team } from "../api";
import { addTeamCommons, askReview, checkCommons, followChapters, notSentYet, openProjectAt, openReview, saveSeen, setProgress, updateCommons } from "../actions";
import { dismissNotice, pollNotifications } from "../notifications";
import { getProject, updateProject, useStore } from "../store";
import { answerModal, installFakeApi, sleep, until } from "./fake-api";
import { setLocked } from "./readonly";
import { chapters, progressCount } from "./progress";
import { addDays, doneForMe, dueReminders, givenToMe, spaceFor, teamProject, todayIso } from "./team";

const initial = useStore.getState().settings;
const ROOT = "C:/Projets/these";
const user = (login: string) => ({ login, id: 1, name: login, avatar_url: "", noreply_email: "" });
const rem = (id: string, x: Partial<Reminder> = {}): Reminder => ({ id, text: `Rappel ${id}`, due: null, project: null, author: "paul", created: "2026-12-20T08:00:00Z", done_by: null, done_at: null, ...x });
const sub = (slug: string, x: Partial<SubTeam> = {}) => ({ slug, name: slug, parent: null, access: "member", repos: [], reminders: [], topics: [], ...x }) as unknown as SubTeam;
const team = (reminders: Reminder[], subteams: SubTeam[] = []): Team => ({
  login: "labo", avatar_url: "", owner: false, reminders, reminders_error: null, topics: [], topics_error: null, all_subteams: true, everyone_sees_all: true, subteams,
  repos: [{ name: "these", full_name: "Labo/These", local_path: "c:\\Projets\\these", can_write: true, private: true, html_url: "", clone_url: "", description: null, pushed_at: null, can_admin: false }],
});
const step = (path: string, state: ProgressStep["state"], who = ""): ProgressStep => ({ path, state, who, by: "paul", at: "2026-12-24T10:00:00Z" });
const link = (name: string, state: LinkedCommon["state"]): LinkedCommon => ({ org: "labo", sub: null, name, path: `communs/${name}`, state });
const setTeams = (t: Team[]) => {
  const out = { teams: t, fetched_at: null, error: null };
  useStore.setState({ teams: out });
  vi.mocked(api.teamList).mockResolvedValue(out);
};
const people = { everyone: ["paul", "Emma", "nora"].map((login) => ({ login, avatar_url: "" })), subteams: { redaction: [{ login: "emma", avatar_url: "" }] }, admins: [], invited: [] };
const texts = () => useStore.getState().toasts.map((x) => x.text).join("\n");

beforeEach(() => {
  installFakeApi({ "main.typ": "x", "chap/un.typ": "a", "chap/deux.typ": "b", "schemas.typ": "s", "communs/couleurs.typ": "c" });
  saveSeen([]);
  useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], notices: [], online: true, user: user("Emma"), outbox: [], teams: null, teamPeople: { labo: people }, readOnly: {}, progress: {}, commons: {}, teamCommons: {}, settings: { ...initial, prefs: {} } });
  vi.mocked(api.githubReceivedInvitations).mockResolvedValue([]);
  vi.mocked(api.githubOrgInvitations).mockResolvedValue([]);
  vi.mocked(api.teamPeople).mockResolvedValue(people);
});
afterEach(async () => { await sleep(10); setLocked(ROOT, false); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], notices: [], user: null, teams: null, teamPeople: {}, outbox: [], progress: {}, commons: {}, settings: initial }); });

describe("rappel confié à quelqu'un", () => {
  const today = "2026-12-24";
  it("échéance : seule la personne est prévenue ; celle qui l'a confié, seulement s'il est en retard", () => {
    const l = [team([rem("a", { assignee: "emma", due: today }), rem("b", { assignee: "emma", due: addDays(today, -1) }), rem("c", { due: today }), rem("d", { assignee: "emma", due: addDays(today, 9) })])];
    const ids = (me: string | null) => dueReminders(l, today, me).map((x) => x.reminder.id);
    expect(ids("Emma")).toEqual(["a", "b", "c"]);
    expect(ids("paul")).toEqual(["b", "c"]);
    expect(ids("nora")).toEqual(["c"]);
    expect(ids(null)).toEqual(["c"]);
  });
  it("on ne m'annonce ni ce que je me donne, ni ce qui est fait, ni une sous-équipe étrangère", () => {
    const l = [team([rem("a", { assignee: "emma" }), rem("moi", { assignee: "emma", author: "Emma" }), rem("fait", { assignee: "emma", done_by: "emma" })], [sub("redaction", { reminders: [rem("s", { assignee: "EMMA" })] }), sub("autre", { access: "none", reminders: [rem("z", { assignee: "emma" })] })])];
    expect(givenToMe(l, "emma").map((x) => [x.reminder.id, x.sub])).toEqual([["a", null], ["s", "redaction"]]);
  });
  it("fait par un autre : la personne qui l'a confié le sait, pendant une semaine", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    const done = (id: string, x: Partial<Reminder>) => rem(id, { assignee: "emma", done_by: "emma", done_at: "2026-12-24T10:00:00Z", ...x });
    const l = [team([done("a", {}), done("vieux", { done_at: "2026-12-01T10:00:00Z" }), done("moi", { done_by: "paul" }), done("tous", { assignee: null }), done("sans date", { done_at: null })])];
    expect(doneForMe(l, "paul", now).map((x) => x.reminder.id)).toEqual(["a"]);
    expect(doneForMe(l, "emma", now)).toEqual([]);
  });
  it("annoncé une seule fois dans la cloche, même sans échéance et après un redémarrage", async () => {
    setTeams([team([rem("a", { assignee: "emma", text: "Relire l'intro" })])]);
    expect(await pollNotifications()).toBe(1);
    expect(useStore.getState().notices.map((n) => n.title)).toEqual(["📌 @paul vous confie : Relire l'intro"]);
    expect(await pollNotifications()).toBe(0);
    dismissNotice(useStore.getState().notices[0]!.id);
    expect(await pollNotifications()).toBe(0);
    expect(useStore.getState().notices).toEqual([]);
  });
  it("la date dans une phrase ne finit pas par deux points", async () => {
    setTeams([team([rem("a", { assignee: "emma", due: "2090-12-26" })])]);
    await pollNotifications();
    expect(useStore.getState().notices[0]!.detail).toMatch(/À faire pour le .*26 déc\.(?!\.)/);
  });
  it("jamais deux annonces du même rappel ; en retard, la seconde remplace la première", async () => {
    setTeams([team([rem("a", { assignee: "emma", due: todayIso() })])]);
    await pollNotifications();
    expect(useStore.getState().notices).toHaveLength(1);
    setTeams([team([rem("a", { assignee: "emma", due: addDays(todayIso(), -1) })])]);
    await pollNotifications();
    expect(useStore.getState().notices.map((n) => n.id)).toEqual([`rem:labo::a:${addDays(todayIso(), -1)}`]);
  });
  it("le collègue l'a fait : annoncé à la personne qui l'avait confié", async () => {
    useStore.setState({ user: user("paul") });
    setTeams([team([rem("a", { assignee: "emma", done_by: "emma", done_at: new Date().toISOString(), review: true, project: "these", file: "chap/un.typ" })])]);
    await pollNotifications();
    expect(useStore.getState().notices[0]).toMatchObject({ kind: "task-done", title: "✓ @emma a fini la relecture", review: { project: "these", file: "chap/un.typ" } });
  });
});

describe("avancement", () => {
  it("les fichiers de Typhiv et les fichiers communs ne sont pas des chapitres", async () => {
    await openProjectAt(ROOT);
    expect(chapters(getProject(ROOT)!.tree)).toEqual(["chap/deux.typ", "chap/un.typ", "main.typ"]);
    expect(progressCount([step("a", "done"), step("b", "todo")])).toEqual({ done: 1, total: 2 });
  });
  it("mon nom GitHub signe le choix ; ne plus suivre enlève aussi le responsable", async () => {
    vi.mocked(api.progressSet).mockResolvedValue([step("chap/un.typ", "doing", "nora")]);
    expect(await setProgress(ROOT, "chap/un.typ", "doing", "nora")).toBe(true);
    await setProgress(ROOT, "chap/un.typ", null, "nora");
    expect(vi.mocked(api.progressSet).mock.calls).toEqual([[ROOT, "chap/un.typ", "doing", "nora", "Emma"], [ROOT, "chap/un.typ", "", "", "Emma"]]);
    expect(useStore.getState().progress[ROOT]).toHaveLength(1);
  });
  it("« Suivre tous les chapitres » ne remet pas à zéro ceux déjà suivis, et s'arrête à la première erreur", async () => {
    useStore.setState({ progress: { [ROOT]: [step("a.typ", "done")] } });
    vi.mocked(api.progressSet).mockResolvedValue([step("a.typ", "done"), step("b.typ", "todo")]);
    await followChapters(ROOT, ["a.typ", "b.typ"]);
    expect(vi.mocked(api.progressSet).mock.calls.map((c) => c[1])).toEqual(["b.typ"]);
    vi.mocked(api.progressSet).mockReset().mockRejectedValue("disque plein");
    await followChapters(ROOT, ["c.typ", "d.typ"]);
    expect(api.progressSet).toHaveBeenCalledTimes(1);
    expect(texts()).toContain("disque plein");
  });
  it("lecture seule : rien n'est écrit", async () => {
    setLocked(ROOT, true);
    expect(await setProgress(ROOT, "main.typ", "done", "")).toBe(false);
    expect(api.progressSet).not.toHaveBeenCalled();
  });
});

describe("demander une relecture", () => {
  const ask = { file: "chap/un.typ", login: "nora", note: "", due: null, send: false };
  beforeEach(() => { vi.mocked(api.teamReminder).mockResolvedValue([]); });

  it("le projet de l'équipe est reconnu, et la demande va dans la sous-équipe commune", () => {
    const t1 = team([], [sub("redaction", { repos: ["labo/these"] }), sub("autre", { repos: ["labo/x"] })]);
    const p = teamProject([t1], ROOT)!;
    expect(p.subs.map((s) => s.slug)).toEqual(["redaction"]);
    expect([spaceFor(p, people, "Emma"), spaceFor(p, people, "nora"), spaceFor(p, undefined, "Emma")]).toEqual(["redaction", null, null]);
    expect(teamProject([t1], "C:/Projets/perso")).toBeNull();
  });
  it("un rappel confié, avec le fichier ; le chapitre passe « à relire » et garde son responsable", async () => {
    setTeams([team([])]);
    useStore.setState({ progress: { [ROOT]: [step("chap/un.typ", "doing", "paul")] } });
    vi.mocked(api.progressSet).mockResolvedValue([step("chap/un.typ", "review", "paul")]);
    expect(await askReview(ROOT, { ...ask, due: "2027-01-05" })).toBe(true);
    expect(api.teamReminder).toHaveBeenCalledWith("labo", null, { kind: "add", text: "Relire « un.typ »", due: "2027-01-05", project: "these", assignee: "nora", file: "chap/un.typ", review: true });
    expect(vi.mocked(api.progressSet).mock.calls[0]!.slice(1, 4)).toEqual(["chap/un.typ", "review", "paul"]);
  });
  it("projet sans suivi d'avancement : on ne l'impose pas", async () => {
    setTeams([team([])]);
    expect(await askReview(ROOT, { ...ask, note: " surtout la fin " })).toBe(true);
    expect(api.progressSet).not.toHaveBeenCalled();
    expect(vi.mocked(api.teamReminder).mock.calls[0]![2]).toMatchObject({ text: "surtout la fin" });
  });
  it("mes modifications n'ont pas pu partir : la demande n'est pas faite", async () => {
    setTeams([team([])]);
    await openProjectAt(ROOT);
    vi.mocked(api.gitStatus).mockRejectedValue("réseau coupé");
    expect(await askReview(ROOT, { ...ask, send: true })).toBe(false);
    expect(api.teamReminder).not.toHaveBeenCalled();
  });
  it("hors ligne : gardée pour plus tard, avec la personne et le fichier", async () => {
    setTeams([team([])]);
    useStore.setState({ online: false });
    expect(await askReview(ROOT, ask)).toBe(true);
    expect(useStore.getState().outbox[0]!.op).toMatchObject({ kind: "reminder", op: { assignee: "nora", file: "chap/un.typ", review: true } });
  });
  it("projet personnel : expliqué, rien n'est envoyé", async () => {
    setTeams([]);
    expect(await askReview(ROOT, ask)).toBe(false);
    expect(texts()).toContain("n'est pas dans une équipe");
  });
  it("sait dire que quelque chose n'est pas encore envoyé", async () => {
    await openProjectAt(ROOT);
    expect(notSentYet(ROOT)).toBe(false);
    updateProject(ROOT, (p) => ({ buffers: { ...p.buffers, "main.typ": "changé" } }));
    expect(notSentYet(ROOT)).toBe(true);
  });
  it("« Ouvrir le texte » : projet à jour, bon fichier, panneau des corrections", async () => {
    setTeams([team([])]);
    useStore.setState({ panel: "files" });
    await openReview("Labo", "These", "chap/un.typ");
    const root = useStore.getState().panes[0]!;
    expect(getProject(root)?.active).toBe("chap/un.typ");
    expect(api.gitPull).toHaveBeenCalled();
    expect(useStore.getState()).toMatchObject({ panel: "comments", sidebarOpen: true });
    await openReview("labo", "these", "chap/absent.typ");
    expect(texts()).toContain("n'est pas encore arrivé");
    await openReview("labo", "inconnu", null);
    expect(texts()).toContain("n'est plus dans l'équipe");
  });
});

describe("fichiers communs", () => {
  it("l'équipe a changé un fichier : proposé, jamais remplacé tout seul", async () => {
    await openProjectAt(ROOT);
    await until(() => vi.mocked(api.commonsStatus).mock.calls.length > 0, "vérification de l'ouverture");
    await sleep(5);
    useStore.setState({ toasts: [] });
    vi.mocked(api.commonsStatus).mockImplementation(async (_r, refresh) => [link("logo.png", refresh ? "outdated" : "same"), link("a.bib", "edited")]);
    await checkCommons(ROOT);
    expect(vi.mocked(api.commonsStatus).mock.calls.slice(-2).map((c) => c[1])).toEqual([false, true]);
    expect(texts()).toBe("L'équipe a changé 1 fichier(s) commun(s) de ce projet : logo.png");
    expect(api.commonsUpdate).not.toHaveBeenCalled();
  });
  it("projet sans fichier commun : GitHub n'est pas interrogé", async () => {
    await openProjectAt(ROOT);
    await until(() => vi.mocked(api.commonsStatus).mock.calls.length > 0, "vérification");
    vi.mocked(api.commonsStatus).mockReset().mockResolvedValue([]);
    await checkCommons(ROOT);
    expect(vi.mocked(api.commonsStatus).mock.calls).toEqual([[ROOT, false]]);
  });
  it("copie retouchée : demandé avant de remplacer", async () => {
    await openProjectAt(ROOT);
    const l = link("couleurs.typ", "clash");
    vi.mocked(api.commonsStatus).mockResolvedValue([l]);
    vi.mocked(api.commonsUpdate).mockImplementation(async () => { vi.mocked(api.commonsStatus).mockResolvedValue([link("couleurs.typ", "same")]); return [link("couleurs.typ", "same")]; });
    let run = updateCommons(ROOT, [l]);
    expect((await answerModal(false)).title).toBe("Remplacer vos retouches ?");
    expect(await run).toBe(false);
    expect(api.commonsUpdate).not.toHaveBeenCalled();
    run = updateCommons(ROOT, [l]); await answerModal(true);
    expect(await run).toBe(true);
    expect(api.commonsUpdate).toHaveBeenCalledWith(ROOT, ["communs/couleurs.typ"]);
    expect(useStore.getState().commons[ROOT]![0]!.state).toBe("same");
  });
  it("frappe pas encore enregistrée dans la copie : elle compte comme une retouche", async () => {
    await openProjectAt(ROOT);
    updateProject(ROOT, (p) => ({ tabs: ["communs/couleurs.typ"], buffers: { ...p.buffers, "communs/couleurs.typ": "tapé" }, saved: { ...p.saved, "communs/couleurs.typ": "c" } }));
    vi.mocked(api.commonsStatus).mockImplementation(async () => [link("couleurs.typ", (await api.readText(ROOT, "communs/couleurs.typ")) === "tapé" ? "clash" : "outdated")]);
    const run = updateCommons(ROOT, [link("couleurs.typ", "outdated")]);
    await answerModal(false);
    expect(await run).toBe(false);
  });
  it("même nom qu'un fichier déjà partagé : demandé, sans tenir compte des majuscules", async () => {
    useStore.setState({ teamCommons: { "labo/": [{ name: "Logo.png", size: 3 }] } });
    vi.mocked(api.fileDialog).mockResolvedValue(["C:\\Images\\logo.png"]);
    vi.mocked(api.teamCommonsAdd).mockResolvedValue([{ name: "logo.png", size: 5 }]);
    let run = addTeamCommons("labo", null); await answerModal(false); await run;
    expect(api.teamCommonsAdd).not.toHaveBeenCalled();
    run = addTeamCommons("labo", null); await answerModal(true); await run;
    expect(vi.mocked(api.teamCommonsAdd).mock.calls).toEqual([["labo", null, ["C:\\Images\\logo.png"]]]);
    expect(useStore.getState().teamCommons["labo/"]).toEqual([{ name: "logo.png", size: 5 }]);
  });
});
