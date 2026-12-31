// Writes docs/CODE-MAP.md: one line per source file, taken from the comment at the top of each file.
// `npm run map` after adding, renaming or deleting a file; src/lib/code-map.test.ts reports a map that is out of date.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../..");
const PLACES = [
  ["src", "Interface: entry points and state"],
  ["src/actions", "Interface: what the buttons do"],
  ["src/components", "Interface: what is displayed"],
  ["src/panels", "Interface: panels on the left"],
  ["src/lib", "Interface: pure logic and editor extensions"],
  ["src/i18n", "Interface: translations"],
  ["src-tauri/src", "Tauri shell: commands offered to the interface"],
  ["crates/typhive-core/src", "Engine (Rust)"],
  ["crates/typhive-core/src/convert", "Engine: conversions"],
  ["crates/typhive-core/examples", "Engine: small programs run by hand"],
  ["scripts", "Scripts"],
];

/** First sentence (240 letters at most) of the comment at the top of a file; "" if there is none. */
export function purpose(source) {
  const top = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/^#!.*\n/, "");
  const block = /^\s*\/\*\*?([\s\S]*?)\*\//.exec(top)?.[1].replace(/^[ \t]*\*[ \t]?/gm, "");
  const lines = /^\s*((?:\/\/[^\n]*(?:\n|$))+)/.exec(top)?.[1].replace(/^\/\/[/!]?[ \t]?/gm, "");
  const text = (block ?? lines ?? "").trim().split(/\n\s*\n/)[0].replace(/\s+/g, " ");
  const end = /[.!?](?= [A-Z(`«])/.exec(text);
  let first = end ? text.slice(0, end.index + 1) : text;
  if (first.length > 240) first = first.slice(0, 240).replace(/\s\S*$/, "") + "…";
  return first.replace(/\|/g, "\\|").replace(/</g, "&lt;");
}

export function sources() {
  return PLACES.map(([dir, title]) => ({
    dir, title,
    files: readdirSync(join(ROOT, dir)).filter((f) => /\.(ts|tsx|rs|mjs)$/.test(f) && !/\.test\.tsx?$/.test(f)).sort()
      .map((name) => ({ name, what: purpose(readFileSync(join(ROOT, dir, name), "utf8")) })),
  }));
}

export function codeMap() {
  const out = [
    "# Map of the code", "",
    "> Written by `npm run map` from the comment at the top of each file: do not edit by hand, correct that comment instead.",
    "> How the pieces work together: [ARCHITECTURE.md](ARCHITECTURE.md). Tests sit next to the interface files (`*.test.ts`) and in `crates/typhive-core/tests/`.",
  ];
  for (const { dir, title, files } of sources())
    out.push("", `## ${title} (\`${dir}/\`)`, "", "| File | What it is for |", "|---|---|", ...files.map((f) => `| [${f.name}](../${dir}/${f.name}) | ${f.what} |`));
  return out.join("\n") + "\n";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(join(ROOT, "docs/CODE-MAP.md"), codeMap());
  console.log("docs/CODE-MAP.md");
}
