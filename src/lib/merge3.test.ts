import { describe, expect, it } from "vitest";
import { changesBetween, merge3 } from "./merge3";

const apply = (s: string, l: { from: number; to: number; insert: string }[]) => [...l].reverse().reduce((r, c) => r.slice(0, c.from) + c.insert + r.slice(c.to), s);

describe("réunir la frappe et le travail d'un collègue", () => {
  const base = "= Titre\n\nUn début.\n\nUne fin.\n";
  it("des endroits différents : les deux y sont", () => {
    expect(merge3(base, base.replace("fin.", "fin. Et moi"), base.replace("Titre", "Autre titre"))).toBe("= Autre titre\n\nUn début.\n\nUne fin. Et moi\n");
    expect(merge3("un deux trois", "un deux trois quatre", "UN deux trois")).toBe("UN deux trois quatre"); // même ligne
    expect(merge3("a\r\nb\r\n", "a\nb moi\n", "A\r\nb\r\n")).toBe("A\nb moi\n");
  });
  it("deux ajouts au même endroit : l'un après l'autre", () => {
    expect(merge3("a\n", "a\nmoi\n", "a\nlui\n")).toBe("a\nlui\nmoi\n");
    expect(merge3("a", "a moi", "a lui")).toBe("a lui moi");
  });
  it("le même passage changé des deux côtés : jamais deviné", () => {
    expect(merge3("le chat dort", "le chien dort", "le loup dort")).toBeNull();
    expect(merge3("a\nb\nc\n", "a\nc\n", "a\nb changé\nc\n")).toBeNull();
    expect(merge3("abc", "", "abXc")).toBeNull();
  });
  it("un seul des deux a changé, ou le même changement : rien en double", () => {
    expect(merge3("a", "a", "b")).toBe("b");
    expect(merge3("a", "b", "a")).toBe("b");
    expect(merge3("a\nz\nc", "a\nb\nc", "a\nb\nc")).toBe("a\nb\nc");
  });
  it("3000 textes au hasard : les morceaux redonnent toujours le texte exact, et deux zones séparées se réunissent toujours", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    const text = (n: number) => Array.from({ length: n }, () => ["a", "b", "", "mot long", "é"][rnd(5)]).join("\n") + (rnd(2) ? "\n" : "");
    const edit = (s: string) => { for (let k = rnd(4); k >= 0; k--) { const p = rnd(s.length + 1); s = s.slice(0, p) + ["x", "\n", "ligne\n", ""][rnd(4)] + s.slice(p + rnd(6)); } return s; };
    for (let n = 0; n < 3000; n++) {
      const a = text(rnd(14)), b = n % 5 ? edit(a) : text(rnd(14));
      const l = changesBetween(a, b);
      expect(apply(a, l)).toBe(b);
      l.forEach((c, i) => expect(i === 0 || c.from >= l[i - 1]!.to).toBe(true));
      const top = text(5), low = text(5), wall = "\n#mur-1\n#mur-2\n#mur-3\n", t2 = edit(top), l2 = edit(low);
      expect(merge3(top + wall + low, top + wall + l2, t2 + wall + low)).toBe(t2 + wall + l2);
    }
  });
  it("gros document : rapide, même si le début et la fin changent", () => {
    const big = Array.from({ length: 40000 }, (_, i) => `Ligne ${i} du document`).join("\n");
    const t0 = performance.now();
    const l = changesBetween(big, "Début\n" + big + "\nFin");
    expect(l.length).toBe(2);
    expect(merge3(big, big + " moi", "Début\n" + big)).toBe("Début\n" + big + " moi");
    expect(changesBetween(big, big.replace(/Ligne/g, "Autre")).length).toBe(1); // trop différent : un seul morceau
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
