// Ctrl+B / Ctrl+I. Chaque résultat est aussi compilé par Typst : crates/typhive-core/tests/marks.rs.
import { describe, expect, it } from "vitest";
import cases from "./marks.cases.json";
import { applyMark, toggleMark, type Mark } from "./marks";

/** « | » : curseur ; « [ » et « ] » les plus à l'intérieur : sélection. */
function read(s: string): { text: string; from: number; to: number } {
  if (s.includes("|")) { const i = s.indexOf("|"); return { text: s.replace("|", ""), from: i, to: i }; }
  const a = s.lastIndexOf("["), b = s.indexOf("]", a);
  return { text: s.slice(0, a) + s.slice(a + 1, b) + s.slice(b + 1), from: a, to: b - 1 };
}
const show = (text: string, a: number, b: number) => (a === b ? text.slice(0, a) + "|" + text.slice(a) : text.slice(0, a) + "[" + text.slice(a, b) + "]" + text.slice(b));

describe("gras et italique au clavier", () => {
  for (const c of cases) {
    it(c.why, () => {
      const { text, from, to } = read(c.before);
      const e = toggleMark(text, from, to, c.mark as Mark);
      expect(show(applyMark(text, e), e.anchor, e.head)).toBe(c.after);
    });
  }
  it("rien d'écrit : le curseur se place entre les deux signes, un second appui les enlève", () => {
    const e = toggleMark("a  b", 2, 2, "bold");
    expect(show(applyMark("a  b", e), e.anchor, e.head)).toBe("a *|* b");
    const back = toggleMark("a ** b", 3, 3, "bold");
    expect(show(applyMark("a ** b", back), back.anchor, back.head)).toBe("a | b");
  });
});
