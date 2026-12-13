// Fenêtre « Quoi de neuf » : nouveautés de la version (montrée une fois après une mise à jour, puis depuis la palette).
import { t } from "../i18n";
import type { News } from "../lib/whats-new";
import { closeModal, Dialog } from "./Dialog";
import { Btn } from "./ui";

export function WhatsNewModal({ news }: { news: News[] }) {
  return (
    <Dialog title="Quoi de neuf dans Typhive">
      {news.map((n) => (
        <section key={n.version} className="mb-3" data-version={n.version}>
          <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-dim">{t("Version {0}", { 0: n.version })}</h3>
          <ul className="list-disc space-y-1.5 pl-5">
            {n.items.map((i) => <li key={i}>{t(i)}</li>)}
          </ul>
        </section>
      ))}
      <div className="mt-4 flex justify-end">
        <Btn kind="primary" autoFocus onClick={closeModal}>Compris</Btn>
      </div>
    </Dialog>
  );
}
