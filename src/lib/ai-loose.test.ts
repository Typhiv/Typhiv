// Corrections bien pensées mais mal écrites par l'IA : vrai cas NVIDIA du 16.12.2026 (rapport annoté).
import { expect, it } from "vitest";
import { runAgent, textCalls, type AgentStep, type AgentTool } from "./ai-agent";
import { readChanges, readProposal } from "./ai-loose";

const BROKEN = `[
    {
      "file": "2_vide.typ",
      "old": "il passe de 0.86 à 51 V à seulement 0.11 à 380 V.",
      "new": "il passe de 0.86 à 51 V à seulement 0.12 à 380 V.",
      "why": "Harmonisation (annotation PDF [6])."
    },
    {
      "file": "2_vide.typ",
      "old": "$ P_"fr" approx 92 space "W" $",
      "new": "$ P_"fr" approx 86 space "W" $",
      "why": "Facteur 3 (annotation PDF [4])."
    },
    {
      "file": "3_charge.typ",
      "old": "$ I = P_"fournie" / (sqrt(3) dot U_"ph" dot cos(phi)) $",
      "new": "$ I = P_"fournie" / (sqrt(3) dot U dot cos(phi)) $",
      "why": "Uph devient U."
    }
  ]`;

it("guillemets du Typst non protégés : les modifications sont relues telles quelles", () => {
  const l = readChanges(BROKEN);
  expect(l).toHaveLength(3);
  expect(l[1]).toEqual({ file: "2_vide.typ", old: '$ P_"fr" approx 92 space "W" $', new: '$ P_"fr" approx 86 space "W" $', why: "Facteur 3 (annotation PDF [4])." });
  expect(l[2]!["old"]).toBe('$ I = P_"fournie" / (sqrt(3) dot U_"ph" dot cos(phi)) $');
});

it("les formes correctes restent lues exactement", () => {
  const ok = [{ file: "a.typ", old: 'x "y" \\ z\nfin', new: "", why: "w" }];
  for (const v of [ok, JSON.stringify(ok), ok[0], JSON.stringify(ok[0])]) expect(readChanges(v)).toEqual(ok);
  // À moitié protégé : les deux sortes de guillemets dans la même liste.
  expect(readChanges('[{"file":"a.typ","old":"P_\\"fr\\"\\nfin","new":"P_"el"","why":"w"}]')).toEqual([{ file: "a.typ", old: 'P_"fr"\nfin', new: 'P_"el"', why: "w" }]);
});

it("liste coupée ou incomplète : rien, jamais une partie seulement", () => {
  expect(readChanges(BROKEN.slice(0, -120))).toEqual([]);
  expect(readChanges('[{"file":"a.typ","old":"P_"x""}]')).toEqual([]);
  for (const v of ["", "bonjour", null, undefined, 3, "[]"]) expect(readChanges(v)).toEqual([]);
  expect(readProposal('Voici un exemple : {"changement": 1}')).toBeNull();
});

const step = (x: Partial<AgentStep>): AgentStep => ({ text: "", calls: [], cut: false, raw: null, tokens: 0, ...x });
it("dans la boucle : arguments illisibles, ou écrits dans la réponse, l'outil reçoit les 3 modifications du premier coup", async () => {
  const raw = `{"changes": ${BROKEN}, "message": "J'ai corrigé."}`;
  for (const first of [step({ calls: [{ id: "a", name: "propose_changes", args: raw, bad: "arguments JSON illisibles" }] }), step({ text: `Voici :\n\`\`\`json\n${raw}\n\`\`\`` })]) {
    const got: unknown[] = [];
    const tool: AgentTool = { name: "propose_changes", description: "", parameters: {}, label: () => "", run: async (a) => { got.push(a["changes"], a["message"]); return { text: "prêt", done: "Voilà." }; } };
    expect(await runAgent({ messages: [{ role: "user", content: "corrige" }], tools: [tool], call: async () => first })).toMatchObject({ text: "Voilà.", steps: 1, end: "done" });
    expect(got[0]).toHaveLength(3);
    expect(got[1]).toBe("J'ai corrigé.");
  }
  expect(textCalls(`Voici :\n${raw}`).text).toBe("Voici :");
});
