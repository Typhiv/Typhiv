import { describe, expect, it } from "vitest";
import { around, fit, PageLoader } from "./page-loader";

function setup() {
  const open = new Map<string, (v: string | null) => void>();
  const asked: string[] = [], freed: string[] = [];
  let ready = 0;
  const l = new PageLoader<string>((k) => new Promise((r) => { asked.push(k); open.set(k, r); }), (v) => freed.push(v), () => { ready++; });
  const done = async (k: string, v: string | null = k.toUpperCase()) => { open.get(k)!(v); await new Promise((r) => setTimeout(r, 0)); };
  return { l, asked, freed, done, ready: () => ready };
}

describe("préparation des pages en présentation", () => {
  it("tourner les pages vite ne jette pas une page déjà en préparation", async () => {
    const s = setup();
    s.l.want(["p1", "p2", "p3"]);
    expect(s.asked).toEqual(["p1", "p2"]); // deux à la fois, la page affichée d'abord
    s.l.want(["p2", "p3", "p1"]);          // on tourne avant la fin
    await s.done("p2");
    expect(s.l.get("p2")).toBe("P2");
    expect(s.asked).toEqual(["p1", "p2", "p3"]);
    await s.done("p1");
    s.l.want(["p1", "p2", "p3"]);          // retour en arrière : rien à refaire
    expect(s.asked.filter((x) => x === "p1" || x === "p2")).toEqual(["p1", "p2"]);
    expect(s.l.get("p1")).toBe("P1");
    expect(s.ready()).toBe(2);
  });

  it("libère les pages lointaines, même arrivées trop tard, et tout à la fermeture", async () => {
    const s = setup();
    s.l.want(["p1", "p2"]);
    await s.done("p1");
    s.l.want(["p9"]);
    expect(s.freed).toEqual(["P1"]);
    await s.done("p2"); // en retard
    expect(s.freed).toEqual(["P1", "P2"]);
    await s.done("p9");
    s.l.close();
    expect(s.freed).toEqual(["P1", "P2", "P9"]);
    expect(s.l.get("p9")).toBeUndefined();
  });

  it("une page ratée n'est pas redemandée en boucle, mais l'est quand on y revient", async () => {
    const s = setup();
    s.l.want(["p1", "p2"]);
    await s.done("p1", null);
    expect(s.asked).toEqual(["p1", "p2"]);
    s.l.want(["p1", "p2"]);
    expect(s.asked).toEqual(["p1", "p2", "p1"]);
  });

  it("pages voisines et taille à l'écran", () => {
    expect(around(0, 10)).toEqual([0, 1, 2, 3]);
    expect(around(5, 7)).toEqual([5, 6, 4]);
    expect(around(0, 0)).toEqual([]);
    expect(fit(595, 842, 1920, 1080)).toEqual({ w: 763, h: 1080 });
    expect(fit(1600, 900, 1920, 1080)).toEqual({ w: 1920, h: 1080 });
  });
});
