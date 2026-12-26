// Choice of the GitHub account in use (home page and "Teams" page): the accounts already signed in, or add another.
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
  // The signed-in account is always in the list, even if the list was not read again yet.
  const list = accounts.some((a) => a.login === user.login) ? accounts : [user, ...accounts];
  return (
    <select value={user.login} disabled={busy} onChange={(e) => pick(e.target.value)} className={`max-w-[200px] px-1 py-1 text-[12px] ${className}`} aria-label="Changer de compte GitHub" title="Changer de compte GitHub">
      {list.map((a) => <option key={a.login} value={a.login} data-no-i18n>{a.name !== a.login ? `${a.name} (@${a.login})` : `@${a.login}`}</option>)}
      <option value="__add">Ajouter un autre compte…</option>
    </select>
  );
}
