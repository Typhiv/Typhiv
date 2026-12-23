// Guide complet : lisible dans l'application et téléchargeable, dans la langue de l'interface.
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const calls: [string, Record<string, unknown>][] = [];
let picked: string[] | null = ["C:/Users/Public/guide.pdf"];
let refuse = false;
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: Record<string, unknown> = {}) => {
    calls.push([cmd, args]);
    if (cmd === "file_dialog") return Promise.resolve(picked);
    if (cmd === "guide_save" && refuse) return Promise.reject("accès refusé");
    return Promise.resolve(null);
  },
}));
import { saveGuide } from "../actions";
import { UI_LANGS } from "../i18n";
import { HelpModal } from "../components/HelpModal";
import { useStore } from "../store";
import { GUIDES, VIDEO_URL } from "./guide";

const saves = () => calls.filter(([c]) => c === "guide_save").map(([, a]) => a);
beforeEach(() => { calls.length = 0; refuse = false; picked = ["C:/Users/Public/guide.pdf"]; useStore.setState({ toasts: [], modal: null }); });

it("chaque langue proposée a son vrai PDF, inclus dans le programme", () => {
  const rust = readFileSync("src-tauri/src/cmd_app.rs", "utf8");
  for (const g of GUIDES) {
    expect(existsSync(`docs/guide/${g.file}`), g.file).toBe(true);
    expect(readFileSync(`docs/guide/${g.file}`).subarray(0, 5).toString()).toBe("%PDF-");
    expect(rust).toContain(`"${g.lang}" => Ok(include_bytes!("../../docs/guide/${g.file}"))`);
  }
  expect(new Set(GUIDES.map((g) => readFileSync(`docs/guide/${g.file}`).toString("base64"))).size, "aucun n'est la copie d'un autre").toBe(3);
});

it("un guide pour chaque langue de l'interface", () => {
  expect(GUIDES.map((g) => g.lang).sort()).toEqual(UI_LANGS.map(([l]) => l).sort());
});

it("télécharger : la langue et l'endroit choisis ; annulé ou refusé, pas de faux message", async () => {
  await saveGuide("en");
  expect(calls.find(([c]) => c === "file_dialog")![1]).toMatchObject({ ask: { mode: "save", defaultPath: "typhiv-guide-en.pdf" } });
  expect(saves()).toEqual([{ lang: "en", path: "C:/Users/Public/guide.pdf" }]);
  expect(useStore.getState().toasts.at(-1)).toMatchObject({ kind: "success" });
  picked = null;
  useStore.setState({ toasts: [] });
  await saveGuide("fr");
  expect(saves()).toHaveLength(1);
  expect(useStore.getState().toasts).toEqual([]);
  picked = ["C:/x.pdf"];
  refuse = true;
  await saveGuide("fr");
  expect(useStore.getState().toasts.map((x) => x.kind)).toEqual(["error"]);
});

it("l'aide (F1) propose le guide et la vidéo, sur le dépôt officiel", () => {
  const html = renderToStaticMarkup(createElement(HelpModal, { onClose: () => {} }));
  expect(html).toContain("Ouvrir le guide");
  expect(html).toContain("Voir la vidéo");
  expect(VIDEO_URL).toMatch(/^https:\/\/github\.com\/Typhiv\/Typhiv\/releases\/download\/v[\d.]+\/[\w-]+\.mp4$/);
});
