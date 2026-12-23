// « Aller voir » depuis la fenêtre des modifications d'un fichier : la bonne ligne, même si le texte a bougé.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiffParts, goToChange } from "../components/DiffModal";
import { emptyProject, useStore } from "../store";
import { editors, type EditorHandle } from "./bridge";
import { lineInText, parseDiff } from "./diff-view";
import { installFakeApi, sleep } from "./fake-api";

const HEAD = "diff --git a/r.typ b/r.typ\nindex fe5fa02..a1cb13a 100644\n--- a/r.typ\n+++ b/r.typ\n";
const DIFF = `${HEAD}@@ -28,4 +28,5 @@ #let titre = 1\n haut\n bas\n+neuf 1\n+neuf 2\n-vieux\n fin\n@@ -90,2 +91,1 @@\n avant\n---- tiret\n\\ No newline at end of file\n`;

describe("lecture des modifications", () => {
  it("un passage par endroit, avec les lignes du fichier actuel ; rien de technique", () => {
    const v = parseDiff(DIFF)!;
    expect(v.deleted).toBe(false);
    expect(v.parts.map((p) => p.line)).toEqual([30, 92]);
    expect(v.parts[0]!.lines.map((l) => [l.line, l.kind, l.text])).toEqual([[28, "same", "haut"], [29, "same", "bas"], [30, "add", "neuf 1"], [31, "add", "neuf 2"], [32, "del", "vieux"], [32, "same", "fin"]]);
    expect(v.parts[1]!.lines).toEqual([{ text: "avant", kind: "same", line: 91 }, { text: "--- tiret", kind: "del", line: 92 }]);
  });
  it("fichier nouveau, fichier supprimé, rien à découper", () => {
    expect(parseDiff("@@ nouveau fichier @@\n+a\n+b\n")!.parts).toEqual([{ line: 1, lines: [{ text: "a", kind: "add", line: 1 }, { text: "b", kind: "add", line: 2 }] }]);
    expect(parseDiff("diff --git a/x b/x\ndeleted file mode 100644\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n")).toMatchObject({ deleted: true, parts: [{ line: 1 }] });
    expect(parseDiff("")).toBeNull();
    expect(parseDiff("Binary files a/i.png and b/i.png differ\n")).toBeNull();
  });
  it("texte retouché depuis : la ligne la plus proche qui a le même texte, jamais après la fin", () => {
    const at = { text: "neuf", kind: "add" as const, line: 3 };
    expect(lineInText("a\nb\nneuf\nc", at)).toBe(3);
    expect(lineInText("neuf\nb\nc\nneuf\r\nc", at)).toBe(4); // deux fois : la plus proche
    expect(lineInText("a\nb", at)).toBe(2);
    expect(lineInText("a\nb\nc\nd", { ...at, kind: "del", line: 9 })).toBe(4);
  });
});

describe("aller voir", () => {
  const html = (go: boolean) => renderToStaticMarkup(createElement(DiffParts, { view: parseDiff(DIFF)!, onGo: go ? () => {} : undefined }));
  it("un bouton par passage ; aucun pour un fichier qui n'existe plus", () => {
    expect(html(true).match(/Aller voir/g)).toHaveLength(2);
    expect(html(true)).not.toMatch(/diff --git|index fe5/);
    expect(html(false)).not.toMatch(/Aller voir|cursor-pointer/);
  });

  const goTo = vi.fn();
  beforeEach(() => {
    installFakeApi({ "main.typ": "x", "r.typ": "a\nb\nneuf\nc" });
    editors["C:/p"] = { goTo } as unknown as EditorHandle;
    useStore.setState({ panes: ["C:/p"], projects: { "C:/p": { ...emptyProject("C:/p"), main: "main.typ", tree: [{ path: "r.typ", is_dir: false, kind: "typst", size: 9 }] } }, modal: { type: "diff", root: "C:/p", path: "r.typ", staged: false } });
  });
  afterEach(async () => { await sleep(10); goTo.mockClear(); delete editors["C:/p"]; vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null }); });
  it("ferme la fenêtre, ouvre le fichier et va à la ligne", async () => {
    await goToChange("C:/p", "r.typ", { text: "neuf", kind: "add", line: 2 });
    await sleep(60);
    expect(useStore.getState().modal).toBeNull();
    expect(useStore.getState().projects["C:/p"]!.active).toBe("r.typ");
    expect(goTo.mock.calls).toEqual([[3, 1]]);
  });
});
