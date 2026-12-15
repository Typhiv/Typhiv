import { describe, expect, it } from "vitest";
import type { TemplateInfo } from "../api";
import { splitTeamTemplates, templateSpace } from "./team-templates";

const tpl = (id: string): TemplateInfo => ({ id, name: id, description: "", source: "", preview: null, author: null });
const ids = (l: TemplateInfo[]) => l.map((x) => x.id);

describe("nouveau projet dans une équipe : ses modèles d'abord", () => {
  const all = ["team:Labo/typhive-equipe:lettre", "team:Labo/typhive-equipe-redaction:article", "team:autre/typhive-equipe:x", "mine:a", "bundled:rapport"].map(tpl);
  it("sait de quelle équipe ou sous-équipe vient un modèle", () => {
    expect(templateSpace("team:Labo/typhive-equipe:lettre")).toEqual({ org: "labo", sub: null });
    expect(templateSpace("team:Labo/typhive-equipe-redaction-web:a")).toEqual({ org: "labo", sub: "redaction-web" });
    expect([templateSpace("mine:a"), templateSpace("team:labo/autre:a")]).toEqual([null, null]);
  });
  it("sous-équipe choisie : le sien, puis celui de toute l'équipe ; jamais ceux d'une autre sous-équipe en premier", () => {
    const r = splitTeamTemplates(all, "labo", "redaction");
    expect(ids(r.team)).toEqual(["team:Labo/typhive-equipe-redaction:article", "team:Labo/typhive-equipe:lettre"]);
    expect(ids(r.others)).toEqual(["team:autre/typhive-equipe:x", "mine:a", "bundled:rapport"]);
    expect(ids(splitTeamTemplates(all, "LABO", "").team)).toEqual(["team:Labo/typhive-equipe:lettre"]);
    expect(splitTeamTemplates(all, "", "").others).toEqual(all);
  });
});
