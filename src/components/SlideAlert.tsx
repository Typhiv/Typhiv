// "Slide too full": a discreet reminder in the status bar and in the "Formatting" panel; it opens the slide sorter.
import { t } from "../i18n";
import { fullSlides } from "../lib/deck";
import { useStore } from "../store";
import { cx } from "./ui";

export function SlideAlert({ root, className }: { root: string; className?: string }) {
  const pages = useStore((s) => s.projects[root]?.compile.pages);
  const on = useStore((s) => s.settings.prefs["slideAlerts"] !== false);
  const n = on && pages ? fullSlides(pages).length : 0;
  if (!n) return null;
  return (
    <button className={cx("whitespace-nowrap text-warn hover:underline", className)} data-testid="slide-alert" title={t("Un texte déborde sur une deuxième page, ou est trop petit pour être lu depuis le fond de la salle. Cliquez pour voir et corriger.")}
      onClick={() => useStore.setState({ modal: { type: "slide-sorter", root } })}>⚠ {n > 1 ? t("{n} diapositives à revoir", { n }) : t("1 diapositive à revoir")}</button>
  );
}
