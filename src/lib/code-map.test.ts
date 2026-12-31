// The map of the code (docs/CODE-MAP.md) and the notes for whoever takes over must stay true.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

interface Place { dir: string; files: { name: string; what: string }[] }
const load = async () => (await import(/* @vite-ignore */ new URL("../../scripts/code-map.mjs", import.meta.url).href)) as
  { codeMap: () => string; sources: () => Place[]; purpose: (s: string) => string };

describe("map of the code", () => {
  it("every source file says at its top what it is for", async () => {
    const mute = (await load()).sources().flatMap((p) => p.files.filter((f) => f.what.length < 10).map((f) => `${p.dir}/${f.name}`));
    expect(mute).toEqual([]);
  });

  it("is up to date (otherwise: npm run map)", async () => {
    expect(readFileSync("docs/CODE-MAP.md", "utf8").replace(/\r\n/g, "\n")).toBe((await load()).codeMap());
  });

  it("reads the first sentence of each kind of comment", async () => {
    const { purpose } = await load();
    expect(purpose("//! Reads a file. More.\n\nuse x;")).toBe("Reads a file.");
    expect(purpose("/**\r\n * Two\r\n * lines.\r\n */\r\nexport {}")).toBe("Two lines.");
    expect(purpose('import x from "x"; // no')).toBe("");
  });

  it("links of the notes lead to existing files", () => {
    const dead = ["AGENTS.md", "DEVELOPPEMENT.md", "README.md", "README.fr.md", "README.de.md", "docs/ARCHITECTURE.md"].flatMap((note) =>
      [...readFileSync(note, "utf8").matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)].map((m) => m[1]).filter((to) => !existsSync(join(dirname(note), to))).map((to) => `${note} → ${to}`));
    expect(dead).toEqual([]);
  });
});
