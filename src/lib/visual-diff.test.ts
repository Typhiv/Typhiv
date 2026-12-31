// "Compare in pictures": which pages are shown, how they are counted, which versions are offered.
import { describe, expect, it } from "vitest";
import type { Backup, Commit, PageRow } from "../api";
import { choices, counts, nextRow, shownRows } from "./visual-diff";

const row = (old: number | null, now: number | null, kind: PageRow["kind"], areas = 0): PageRow => ({ old, new: now, kind, oldAreas: [], newAreas: Array.from({ length: areas }, () => [0, 0, 0.1, 0.1]) });

describe("comparer en images", () => {
  const rows = [row(0, 0, "same"), row(1, 1, "text", 2), row(null, 2, "text"), row(2, 3, "look"), row(3, 4, "look", 1), row(4, null, "text")];
  it("montre d'abord les pages réécrites, pas celles dont le texte a seulement glissé", () => {
    expect(shownRows(rows, false).map((r) => [r.old, r.new])).toEqual([[1, 1], [null, 2], [3, 4], [4, null]]);
    expect(shownRows(rows, true)).toHaveLength(6);
    expect(shownRows([row(0, 0, "same"), row(1, 1, "look")], false).map((r) => r.old)).toEqual([1]);
    expect(shownRows([row(0, 0, "same")], false)).toEqual([]);
  });
  it("compte sans jamais compter deux fois une page", () => {
    const n = counts(rows);
    expect(n).toEqual({ changed: 2, added: 1, removed: 1, moved: 1, same: 1 });
    expect(Object.values(n).reduce((a, b) => a + b)).toBe(rows.length);
  });
  it("mélange versions et sauvegardes, la plus récente d'abord", () => {
    const log = [{ hash: "bbb", subject: "Deux", date: "2026-12-31T10:00:00Z" }, { hash: "aaa", subject: "Une", date: "2026-12-30T10:00:00Z" }] as Commit[];
    const backups: Backup[] = [{ id: "1.zip", time: Date.parse("2026-12-30T18:00:00Z") / 1000, bytes: 1 }];
    expect(choices(log, backups).map((c) => c.key)).toEqual(["git:bbb", "backup:1.zip", "git:aaa"]);
  });
  it("les flèches s'arrêtent aux extrémités", () => {
    expect([nextRow(0, -1, 3), nextRow(0, 1, 3), nextRow(2, 1, 3)]).toEqual([0, 1, 2]);
  });
});
