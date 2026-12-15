// Un modèle supprimé dans « Gérer… » restait affiché sur la page d'accueil : chaque commande qui change « Mes modèles »
// doit prévenir les listes affichées, une fois finie.
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", async (orig) => ({ ...(await orig<object>()), invoke: (...a: unknown[]) => invoke(...a) }));

import { api } from "../api";
import { onTemplatesChanged } from "./template-watch";

beforeEach(() => invoke.mockReset());
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("listes de modèles", () => {
  it("supprimer, renommer, dupliquer, enregistrer, copier de l'équipe : la liste est relue, après la commande", async () => {
    let done = false;
    const seen: boolean[] = [];
    const stop = onTemplatesChanged(() => seen.push(done));
    invoke.mockImplementation(async () => { await settle(); done = true; return "mine:x"; });
    const all = [() => api.templateDelete("mine:a"), () => api.templateRename("mine:a", "b", ""), () => api.templateDuplicate("mine:a"), () => api.templateSave("C:/p", "a", ""), () => api.teamTemplateCopy("team:a")];
    for (const f of all) { done = false; await f(); await settle(); }
    expect(seen).toEqual(all.map(() => true));
    stop();
    await api.templateDelete("mine:a");
    await settle();
    expect(seen).toHaveLength(all.length); // page fermée : plus rien
  });

  it("une suppression ratée relit aussi la liste et laisse passer l'erreur ; lire la liste ne prévient pas (boucle sans fin)", async () => {
    const f = vi.fn();
    const stop = onTemplatesChanged(f);
    invoke.mockRejectedValueOnce("accès refusé");
    await expect(api.templateDelete("mine:a")).rejects.toBe("accès refusé");
    await settle();
    expect(f).toHaveBeenCalledTimes(1);
    invoke.mockResolvedValue([]);
    await api.templateList();
    await settle();
    expect(f).toHaveBeenCalledTimes(1);
    stop();
  });
});
