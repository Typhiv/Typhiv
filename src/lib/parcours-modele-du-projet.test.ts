// « Ce projet est un modèle » dans le projet d'une équipe : il va dans les modèles de l'équipe. Faux moteur (fake-api.ts) ;
// l'envoi vers GitHub est testé dans crates/typhive-core/tests/team_templates.rs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type SubTeam, type Team, type TemplateInfo } from "../api";
import { makeTemplate, templateNotShared, templateSpaces, toggleTemplateFlag, updateTemplate } from "../actions";
import { useStore } from "../store";
import { answerModal, installFakeApi, sleep } from "./fake-api";

const initial = useStore.getState().settings;
const ROOT = "C:/Projets/rapport";
const me = { login: "Moi", id: 1, name: "Moi", avatar_url: "", noreply_email: "" };
const tpl = (name: string): TemplateInfo => ({ id: `team:labo/typhive-equipe:${name}`, name, description: "déjà décrit", source: "labo", preview: null, author: "lea" });
const sub = (slug: string, repos: string[]) => ({ slug, name: slug.toUpperCase(), repos, access: "member" }) as unknown as SubTeam;
const team = (owner: boolean) => ({ login: "labo", owner, subteams: [sub("redaction", ["Labo/Rapport"]), sub("autre", ["labo/x"])], repos: [{ full_name: "labo/rapport", local_path: "C:\\Projets\\rapport" }] }) as unknown as Team;
const setup = (owner: boolean, flag: string | null = null) => useStore.setState({ teams: { teams: [team(owner)], fetched_at: null, error: null }, templateOf: { [ROOT]: flag } });
const saved = () => vi.mocked(api.teamTemplateSave).mock.calls;
const all = { org: "labo", sub: null, label: "labo" };

beforeEach(() => {
  installFakeApi({ "main.typ": "x" });
  useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], online: true, user: me, teamTemplates: {}, readOnly: {}, settings: { ...initial, prefs: {} } });
  vi.mocked(api.teamTemplates).mockResolvedValue([]);
  vi.mocked(api.teamTemplateSave).mockResolvedValue([tpl("Rapport")]);
  vi.mocked(api.teamTemplatesManager).mockResolvedValue(false);
});
afterEach(async () => { await sleep(10); vi.restoreAllMocks(); useStore.setState({ modal: null, toasts: [], user: null, teams: null, templateOf: {}, teamTemplates: {}, settings: initial }); });

describe("« Ce projet est un modèle » dans une équipe", () => {
  it("la fenêtre s'ouvre ; un administrateur a toute l'équipe en premier, puis la sous-équipe du projet seulement", async () => {
    setup(true);
    await toggleTemplateFlag(ROOT);
    expect(useStore.getState().modal).toEqual({ type: "save-template", root: ROOT, mark: true });
    expect(await templateSpaces(ROOT)).toEqual({ org: "labo", spaces: [all, { org: "labo", sub: "redaction", label: "REDACTION" }] });
  });
  it("simple membre : aucun endroit ; responsable d'une sous-équipe : la sienne ; projet personnel : pas d'équipe", async () => {
    setup(false);
    expect(await templateSpaces(ROOT)).toEqual({ org: "labo", spaces: [] });
    vi.mocked(api.teamTemplatesManager).mockResolvedValue(true);
    expect((await templateSpaces(ROOT)).spaces.map((s) => s.sub)).toEqual(["redaction"]);
    expect(await templateSpaces("C:/Projets/perso")).toEqual({ org: null, spaces: [] });
  });
  it("partagé avec l'équipe, puis le dossier est marqué ; rien dans « Mes modèles »", async () => {
    setup(true);
    expect(await makeTemplate(ROOT, all, "Rapport", "", true)).toBe(true);
    expect(saved()).toEqual([["labo", null, null, "Rapport", "", ROOT]]);
    expect(vi.mocked(api.projectTemplateSet).mock.calls).toEqual([[ROOT, "Rapport"]]);
    expect(api.templateSave).not.toHaveBeenCalled();
  });
  it("GitHub refuse, ou hors ligne : le dossier n'est pas marqué", async () => {
    setup(true);
    vi.mocked(api.teamTemplateSave).mockRejectedValueOnce("refusé");
    expect(await makeTemplate(ROOT, all, "Rapport", "", true)).toBe(false);
    useStore.setState({ online: false });
    expect(await makeTemplate(ROOT, all, "Rapport", "", true)).toBe(false);
    expect(saved()).toHaveLength(1);
    expect(api.projectTemplateSet).not.toHaveBeenCalled();
  });
  it("un modèle du même nom : demandé avant de le remplacer, jamais en double", async () => {
    setup(true);
    vi.mocked(api.teamTemplates).mockResolvedValue([tpl("Rapport")]);
    let run = makeTemplate(ROOT, all, "rapport", "", true); await answerModal(false);
    expect(await run).toBe(false);
    expect(saved()).toEqual([]);
    run = makeTemplate(ROOT, all, "rapport", "", true); await answerModal(true);
    expect(await run).toBe(true);
    expect(saved()).toEqual([["labo", null, tpl("Rapport").id, "Rapport", "déjà décrit", ROOT]]);
  });
  it("« Mettre à jour le modèle » change celui de l'équipe ; s'il n'y est plus, on redemande", async () => {
    setup(true, "Rapport");
    vi.mocked(api.teamTemplates).mockResolvedValue([tpl("Rapport")]);
    await updateTemplate(ROOT);
    expect(saved()).toEqual([["labo", null, tpl("Rapport").id, "Rapport", "déjà décrit", ROOT]]);
    vi.mocked(api.teamTemplates).mockResolvedValue([]);
    await updateTemplate(ROOT);
    expect(saved()).toHaveLength(1);
    expect(useStore.getState().modal).toMatchObject({ type: "save-template", mark: true });
  });
  it("marqué mais absent des modèles de l'équipe : signalé ; présent, hors ligne ou personnel : rien", async () => {
    setup(false, "Rapport");
    expect(await templateNotShared(ROOT, "Rapport")).toBe(true);
    expect(await templateNotShared("C:/Projets/perso", "Rapport")).toBe(false);
    vi.mocked(api.teamTemplates).mockImplementation(async (_o, s) => (s === "autre" ? [tpl("rapport ")] : []));
    expect(await templateNotShared(ROOT, "Rapport")).toBe(false);
    vi.mocked(api.teamTemplates).mockRejectedValue("panne");
    expect(await templateNotShared(ROOT, "Rapport")).toBe(false);
    useStore.setState({ online: false });
    expect(await templateNotShared(ROOT, "Rapport")).toBe(false);
  });
  it("projet personnel : comme avant, dans « Mes modèles »", async () => {
    useStore.setState({ teams: { teams: [], fetched_at: null, error: null }, templateOf: { [ROOT]: "Rapport" } });
    await updateTemplate(ROOT);
    expect(await makeTemplate(ROOT, null, "Rapport", "d", true)).toBe(true);
    expect(vi.mocked(api.templateSave).mock.calls).toEqual([[ROOT, "Rapport", ""], [ROOT, "Rapport", "d"]]);
    expect(saved()).toEqual([]);
  });
});
