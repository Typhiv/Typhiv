import { describe, expect, it } from "vitest";
import type { Commit } from "../api";
import { daysAgo, passages, takeBack, versionsOf } from "./file-history";
import { sideBySide } from "./linediff";

const put = (text: string, c: { from: number; to: number; insert: string }) => text.slice(0, c.from) + c.insert + text.slice(c.to);

describe("reprendre un ancien passage", () => {
  const OLD = "un\ndeux\ntrois\nquatre\ncinq\n", NOW = "un\nDEUX\ntrois\ncinq\nsix\n";
  it("un seul passage est remis, le reste ne bouge pas", () => {
    const ps = passages(sideBySide(OLD, NOW));
    expect(ps).toHaveLength(3);
    expect(put(NOW, takeBack(NOW, ps[0]!))).toBe("un\ndeux\ntrois\ncinq\nsix\n");
    expect(put(NOW, takeBack(NOW, ps[1]!))).toBe("un\nDEUX\ntrois\nquatre\ncinq\nsix\n");
    expect(put(NOW, takeBack(NOW, ps[2]!))).toBe("un\nDEUX\ntrois\ncinq\n");
  });
  it("tous les passages repris : exactement l'ancien texte (2 000 textes tirés au hasard)", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const some = () => Array.from({ length: rnd(9) }, () => ["a", "b", "", "c d", "é"][rnd(5)]!).join("\n");
    for (let i = 0; i < 2000; i++) {
      const old = some(), now = some();
      let text = now;
      // Comme dans la fenêtre : la comparaison est refaite après chaque passage repris, pris au hasard.
      for (let k = 0; k < 20; k++) {
        const ps = passages(sideBySide(old, text));
        if (!ps.length) break;
        text = put(text, takeBack(text, ps[rnd(ps.length)]!));
      }
      // Un fichier vide et un fichier d'une ligne vide ne se distinguent pas à l'écran.
      expect(text, JSON.stringify([old, now])).toBe(old);
    }
  });
});

describe("liste des versions", () => {
  it("Git et sauvegardes mélangées, la plus récente d'abord", () => {
    const c = { hash: "h", short: "h", subject: "Chapitre 2", body: "", author: "Léa", email: "", date: "2026-12-20T10:00:00Z", tags: [], unpushed: false } as unknown as Commit;
    const v = versionsOf([c], [{ id: "z", time: Date.parse("2026-12-21T10:00:00Z") / 1000, text: "x" }]);
    expect(v.map((x) => [x.source, x.title, x.time])).toEqual([["backup", "", Date.parse("2026-12-21T10:00:00Z")], ["git", "Chapitre 2", Date.parse("2026-12-20T10:00:00Z")]]);
  });
  it("aujourd'hui et hier se comptent sur le calendrier, pas en heures", () => {
    const now = new Date(2026, 11, 24, 0, 30).getTime();
    expect([daysAgo(new Date(2026, 11, 24, 0, 5).getTime(), now), daysAgo(new Date(2026, 11, 23, 23, 50).getTime(), now), daysAgo(new Date(2026, 11, 1).getTime(), now)]).toEqual([0, 1, 23]);
  });
});
