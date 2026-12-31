import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { BibFileField } from "../panels/RefsPanel";
import { bibFiles, NEW_BIB, newBibName } from "./bib-files";

const entry = (file: string) => ({ file }) as never;

it("the file used by the document comes first, each file once, only .bib", () => {
  expect(bibFiles(null, null)).toEqual([NEW_BIB]);
  expect(bibFiles({ used_bibs: [], entries: [] }, [])).toEqual([NEW_BIB]);
  expect(bibFiles({ used_bibs: ["mots.yml", "settings/refs.bib"], entries: [entry("a.bib"), entry("settings/refs.bib"), entry("b.yml")] }, ["vide.BIB", "a.bib"])).toEqual(["settings/refs.bib", "a.bib", "vide.BIB"]);
});

it("name of a new file", () => {
  for (const [typed, name] of [["mes-sources", "mes-sources.bib"], [" references\\x.bib ", "references/x.bib"], ["/./a/../settings/r", "settings/r.bib"], ["../../x.BIB", "x.BIB"], ["  ", ""], ["..", ""]]) expect(newBibName(typed!)).toBe(name);
});

// Seen on 31 Dec 2026: with one file in the project, the old menu never opened.
it("the menu shows every file, then the field for a new one", () => {
  const html = (own: string | null) => renderToStaticMarkup(createElement(BibFileField, { files: ["settings/refs.bib", "a.bib"], value: "settings/refs.bib", own, used: true, onChange: () => {} }));
  expect(html(null).match(/<option/g)).toHaveLength(3);
  expect(html(null)).toContain("<select");
  expect(html(null)).not.toContain("<input");
  expect(html("")).toContain("<input");
});
