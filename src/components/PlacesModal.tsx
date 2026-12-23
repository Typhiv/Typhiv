// Clic dans l'aperçu sur un texte écrit (ou utilisé) à plusieurs endroits : on montre chaque ligne, l'utilisateur choisit.
import type { JumpChoice } from "../api";
import { t } from "../i18n";
import { Dialog, closeModal } from "./Dialog";
import { Btn } from "./ui";

export function PlacesModal({ places, resolve }: { places: JumpChoice[]; resolve: (p: JumpChoice | null) => void }) {
  const done = (p: JumpChoice | null) => { closeModal(); resolve(p); };
  return (
    <Dialog title="Quel endroit ouvrir ?" onClose={() => done(null)}>
      <p className="mb-2 text-dim">Ce passage vient de plusieurs endroits du projet.</p>
      <div className="max-h-72 overflow-auto rounded border border-line" data-testid="places">
        {places.map((p, i) => (
          <button key={i} type="button" autoFocus={i === 0} onClick={() => done(p)} className="block w-full px-3 py-1.5 text-left hover:bg-raise">
            <span className="text-[11px] text-dim"><span data-no-i18n>{p.file}</span> · {t("Ligne {n}", { n: p.line })}</span>
            <span className="block truncate font-mono text-[12px]" data-no-i18n>{p.text}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-end"><Btn type="button" kind="ghost" onClick={() => done(null)}>Annuler</Btn></div>
    </Dialog>
  );
}
