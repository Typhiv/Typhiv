// "Slide too full": a discreet reminder in the status bar and in the "Formatting" panel; it opens the slide sorter.
import { useMemo } from "react";
import { t } from "../i18n";
import { fullSlides } from "../lib/deck";
import { editors } from "../lib/bridge";
import { gatherSteps } from "../lib/steps";
import { useStore } from "../store";
import { cx } from "./ui";

export function SlideAlert({ root, className }: { root: string; className?: string }) {
  const pages = useStore((s) => s.projects[root]?.compile.pages);
  const on = useStore((s) => s.settings.prefs["slideAlerts"] !== false);
  const steps = on && !!pages?.some((p) => p.group != null && p.group < 1_000_000);
  const text = useStore((s) => { const p = s.projects[root]; return steps && p?.active ? p.buffers[p.active] : undefined; });
  const apart = useMemo(() => (text ? gatherSteps(text).left[0] : undefined), [text]);
  const n = on && pages ? fullSlides(pages).length : 0;
  if (apart !== undefined) return (
    <button className={cx("whitespace-nowrap text-warn hover:underline", className)} data-testid="steps-alert" title={t("Un réglage ou une étiquette empêche Typhiv de déplacer ce texte : mettez-le vous-même entre les crochets de #pas-a-pas[…]. Cliquez pour voir l'endroit.")}
      onClick={() => editors[root]?.goToOffset(apart)}>⚠ {t("Un texte n'est pas affiché à toutes les étapes")}</button>
  );
  if (!n) return null;
  return (
    <button className={cx("whitespace-nowrap text-warn hover:underline", className)} data-testid="slide-alert" title={t("Un texte déborde sur une deuxième page, ou est trop petit pour être lu depuis le fond de la salle. Cliquez pour voir et corriger.")}
      onClick={() => useStore.setState({ modal: { type: "slide-sorter", root } })}>⚠ {n > 1 ? t("{n} diapositives à revoir", { n }) : t("1 diapositive à revoir")}</button>
  );
}
