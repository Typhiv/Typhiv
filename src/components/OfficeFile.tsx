// A Word, Excel or PowerPoint document of the project, in a tab: opens it in its own program, or converts it.
import { importDocument } from "../actions";
import { api, errMsg } from "../api";
import { t } from "../i18n";
import { isImportable } from "../lib/convert";
import { officeApp } from "../lib/office-files";
import { basename } from "../lib/tree";
import { toast, useStore } from "../store";
import { Btn } from "./ui";

export function OfficeFile({ root, path }: { root: string; path: string }) {
  const readOnly = useStore((s) => s.readOnly[root]);
  const app = officeApp(path) ?? "";
  return (
    <div className="grid h-full place-items-center p-6" data-testid="office-file">
      <div className="max-w-md space-y-3 text-center text-[13px]">
        <p className="text-[15px] font-semibold" data-no-i18n>{basename(path)}</p>
        <p>{t("Ce document se lit et se modifie dans {app}, ou dans le programme que votre ordinateur utilise pour ces fichiers.", { app })}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Btn kind="primary" data-testid="office-open" onClick={() => void api.openInSystem(root, path).catch((e) => toast("error", errMsg(e)))}>{t("Ouvrir dans {app}", { app })}</Btn>
          {isImportable(path) && <Btn title="Crée un nouveau projet Typst à partir de ce document ; le document ne change pas" onClick={() => void importDocument(`${root}/${path}`)}>Convertir en Typst…</Btn>}
        </div>
        {!readOnly && <p className="text-dim">{t("Enregistrez dans {app} : c'est le fichier du projet qui change, rien à réimporter.", { app })}</p>}
      </div>
    </div>
  );
}
