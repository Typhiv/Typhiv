// Sign between two slides when a transition is chosen (requested by the user): seen only in Typhiv, never while presenting
// nor in the exports.
import { t } from "../i18n";
import { EFFECTS, type Effect } from "../lib/transitions";
import { cx } from "./ui";

/** `onPick`: the sign is also a list, to give the slide that follows its own effect ("" = that of the whole presentation). */
export function TransitionSign({ effect, className, style, own, onPick }: { effect: Effect; className?: string; style?: React.CSSProperties; own?: string | null; onPick?: (v: string) => void }) {
  const label = `${t("Transition")} : ${t(EFFECTS.find(([k]) => k === effect)![1])}`;
  return (
    <span className={cx("grid h-4 w-7 shrink-0 place-items-center rounded-full border bg-pane", effect === "none" ? "border-line text-dim" : "border-acc text-acc", onPick && "hover:bg-raise focus-within:outline focus-within:outline-2 focus-within:outline-acc", className)} style={style} title={label} role={onPick ? undefined : "img"} aria-label={onPick ? undefined : label} data-testid="transition-sign">
      <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden><rect x="0.75" y="0.75" width="9" height="8.5" rx="1.5" fill="currentColor" opacity="0.45" /><rect x="6.25" y="0.75" width="9" height="8.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      {onPick && <EffectSelect value={own ?? null} onChange={onPick} label={label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />}
    </span>
  );
}

/** Effect of one slide: that of the whole presentation, or its own. */
export function EffectSelect({ value, onChange, label, className, testId }: { value: string | null; onChange: (v: string) => void; label: string; className?: string; testId?: string }) {
  return (
    <select className={className} value={value ?? ""} aria-label={label} data-testid={testId ?? "effect-select"} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t("Comme toute la présentation")}</option>
      {EFFECTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
    </select>
  );
}
