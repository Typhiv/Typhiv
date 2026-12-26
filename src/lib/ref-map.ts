// Reference map: what is shown, and what deserves to be reported. No side effects, tested alone.
import type { RefMap, RefTarget } from "../api";

export const KIND_ICON: Record<RefTarget["kind"], string> = { image: "▣", table: "▦", chart: "▥", code: "{ }", equation: "∑", heading: "§", other: "¶" };

export interface MapView {
  /** Numbers of the parts and items shown, in document order. */
  parts: number[];
  targets: number[];
  /** Label placed, but no reference. */
  unused: number[];
  /** Figure or table without a label: impossible to refer to it. */
  unlabeled: number[];
}

export function mapView(m: RefMap): MapView {
  const linked = new Set(m.links.map((l) => l.target)), from = new Set(m.links.map((l) => l.part));
  const all = m.targets.map((_, i) => i);
  // A heading, formula or text nobody mentions is not something forgotten: no need to display it.
  const shown = (i: number) => linked.has(i) || !["heading", "equation", "other"].includes(m.targets[i]!.kind);
  return {
    parts: m.parts.map((_, i) => i).filter((i) => from.has(i)),
    targets: all.filter(shown),
    unused: all.filter((i) => shown(i) && !linked.has(i) && m.targets[i]!.label),
    unlabeled: all.filter((i) => shown(i) && !m.targets[i]!.label),
  };
}
