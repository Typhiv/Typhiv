// Choix du compte GitHub utilisé (accueil et page « Équipes ») : les comptes déjà connectés, ou en ajouter un autre.
import { useState } from "react";
import { switchAccount } from "../actions";
import { useStore } from "../store";

export function AccountSelect({ className = "" }: { className?: string }) {
  const user = useStore((s) => s.user);
  const accounts = useStore((s) => s.accounts);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const pick = (v: string) => {
    if (v === "__add") { useStore.setState({ modal: { type: "login" } }); return; }
    setBusy(true);
    void switchAccount(v).finally(() => setBusy(false));
  };
  // Le compte connecté est toujours dans la liste, même si celle-ci n'est pas encore relue.
  const list = accounts.some((a) => a.login === user.login) ? accounts : [user, ...accounts];
  return (
    <select value={user.login} disabled={busy} onChange={(e) => pick(e.target.value)} className={`max-w-[200px] px-1 py-1 text-[12px] ${className}`} aria-label="Changer de compte GitHub" title="Changer de compte GitHub">
      {list.map((a) => <option key={a.login} value={a.login} data-no-i18n>{a.name !== a.login ? `${a.name} (@${a.login})` : `@${a.login}`}</option>)}
      <option value="__add">Ajouter un autre compte…</option>
    </select>
  );
}
