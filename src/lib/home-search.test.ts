import { describe, expect, it } from "vitest";
import type { SubTeam, Team, TeamRepo } from "../api";
import { homeProjects } from "./covers";
import { findInTeams, findProjects } from "./home-search";

const repo = (name: string, local_path: string | null = null, more: Partial<TeamRepo> = {}) => ({ name, full_name: `troupe/${name}`, local_path, description: null, ...more }) as TeamRepo;
const sub = (name: string, access: SubTeam["access"] = "member") => ({ slug: name.toLowerCase(), name, access, repos: [] as string[] }) as SubTeam;
const team = { login: "troupe", repos: [repo("carnet", "C:\\Doc\\carnet"), repo("Été-camp"), repo("jeté", null, { trashed: "2026-12-24" }), repo("budget", null, { description: "comptes du camp" })], subteams: [sub("Cuisine"), sub("Secrète", "none")] } as Team;
const mine = homeProjects(["C:/Doc/carnet", "C:/Doc/labo"], []);
const names = (q: string, shown: string[] = []) => findInTeams([team], shown, q).map((h) => (h.kind === "repo" ? h.repo.name : h.kind === "sub" ? h.sub.name : h.team.login));

describe("recherche de l'accueil", () => {
  it("sans recherche : tous mes projets, rien des équipes", () => {
    expect(findProjects(mine, [team], " ")).toHaveLength(2);
    expect(names("  ")).toEqual([]);
  });
  it("le nom de l'équipe retrouve son projet déjà sur l'ordinateur", () => {
    expect(findProjects(mine, [team], "troupe").map((p) => p.label)).toEqual(["carnet"]);
    expect(findProjects(mine, null, "troupe")).toEqual([]);
    expect(findProjects(mine, null, "labo")).toHaveLength(1);
  });
  it("projets pas encore téléchargés, sans accents ni majuscules, et par leur description", () => {
    expect(names("ete")).toEqual(["Été-camp"]);
    expect(names("camp")).toEqual(["Été-camp", "budget"]);
  });
  it("jamais deux fois le même projet, ni la corbeille, ni une sous-équipe fermée", () => {
    expect(names("carnet", ["c:/doc/carnet"])).toEqual([]);
    expect(names("carnet")).toEqual(["carnet"]);
    expect(names("jete")).toEqual([]);
    expect(names("secrete")).toEqual([]);
    expect(names("cuisine")).toEqual(["Cuisine"]);
  });
});
