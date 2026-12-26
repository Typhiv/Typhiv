import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

/** React error #185 (rendering loop): a zustand selector that makes a new array/object at each call. */
describe("sélecteurs du store", () => {
  it("ne renvoient jamais une valeur neuve à chaque appel", () => {
    const bad: string[] = [];
    for (const f of walk("src")) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/useStore\(\s*\(?\w*\)?\s*=>[^\n]*/g)) {
        // what follows the bracket closing useStore(...) is not the selector
        const line = m[0].split(/\)\)\s*(\?\?|\.)/)[0]!;
        if (/\?\?\s*(\[\]|\{\})|\.(filter|map|slice|sort)\(|\[\.\.\.|\{\s*\.\.\./.test(line) && !/useShallow/.test(line)) bad.push(`${f}: ${line.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
