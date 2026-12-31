// Requested on 31 Dec 2026: a spelling mistake underlined like an error made believe that the document did not compile.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const rule = (name: string) => new RegExp(`^\\.${name} \\{([^}]*)\\}`, "m").exec(readFileSync("src/index.css", "utf8"))?.[1] ?? "";

it("orthographe et grammaire ne ressemblent jamais à une erreur de compilation", () => {
  expect(rule("cm-lintRange-error")).toContain("wavy var(--bad)");
  for (const r of ["cm-spell", "cm-grammar"]) {
    expect(rule(r)).toContain("underline dotted");
    expect(rule(r)).not.toMatch(/wavy|--bad|--warn|#e5484d/);
  }
});
