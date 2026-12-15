// Fenêtres « Ouvrir » et « Enregistrer » du système. Elles passent par notre commande `file_dialog`, pas directement par le
// module de Tauri : quand la fenêtre ne s'ouvre pas, celui-ci plante sans jamais répondre, et le bouton semble ne rien faire
// (vu sous Windows en décembre 2026, juste avant que Typhive se fige).
import { api, errMsg } from "../api";
import { toast } from "../store";

export interface DialogFilter { name: string; extensions: string[] }
interface Options { title?: string; defaultPath?: string; filters?: DialogFilter[] }

async function ask(mode: "open" | "folder" | "save", multiple: boolean, o: Options): Promise<string[] | null> {
  try {
    return await api.fileDialog({ mode, multiple, title: o.title ?? null, defaultPath: o.defaultPath ?? null, filters: o.filters ?? [] });
  } catch (e) {
    // Toujours dit : un bouton qui ne fait rien laisse croire que Typhive est bloqué.
    toast("error", errMsg(e));
    return null;
  }
}

export function open(o: Options & { multiple: true; directory?: false }): Promise<string[] | null>;
export function open(o: Options & { multiple?: false; directory?: boolean }): Promise<string | null>;
export async function open(o: Options & { multiple?: boolean; directory?: boolean }): Promise<string[] | string | null> {
  const r = await ask(o.directory ? "folder" : "open", !!o.multiple, o);
  return o.multiple ? r : r?.[0] ?? null;
}

export const save = async (o: Options): Promise<string | null> => (await ask("save", false, o))?.[0] ?? null;
