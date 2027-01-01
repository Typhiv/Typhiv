// "What's new" window: news of the version (shown once after an update, then from the palette).
import { useEffect } from "react";
import { useStore } from "../store";
import { t } from "../i18n";
import { WelcomeNote } from "./WelcomeNote";
import type { News } from "../lib/whats-new";
import { closeModal, Dialog } from "./Dialog";
import { Btn } from "./ui";

/** Without news: very first installation, only the welcome note; the guided tour follows. */
export function WhatsNewModal({ news }: { news: News[] }) {
  const first = !news.length;
  // However the window is closed, the tour it delayed comes next.
  useEffect(() => () => { if (first && useStore.getState().settings.prefs["tourDone"] !== true) useStore.setState({ tour: 0 }); }, [first]);
  return (
    <Dialog title={first ? "Bienvenue dans Typhiv" : "Quoi de neuf dans Typhiv"}>
      {news.map((n) => (
        <section key={n.version} className="mb-3" data-version={n.version}>
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-dim">{t("Version {0}", { 0: n.version })}</h3>
          <ul className="list-disc space-y-1.5 pl-5">
            {n.items.map((i) => <li key={i}>{t(i)}</li>)}
          </ul>
        </section>
      ))}
      <WelcomeNote />
      <div className="mt-4 flex justify-end">
        <Btn kind="primary" autoFocus onClick={closeModal}>Compris</Btn>
      </div>
    </Dialog>
  );
}
