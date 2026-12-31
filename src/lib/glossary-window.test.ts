import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Explanation } from "../components/GlossaryModal";

// Asked by the user on 31 Dec 2026: a long explanation was cut and could not be read in full.
it("a long explanation unfolds, a short one has no button", () => {
  const long = "Deux forces égales et opposées qui font tourner un arbre. ".repeat(4).trim();
  const html = (text: string, open = false) => renderToStaticMarkup(createElement(Explanation, { text, open }));
  expect(html("Court.")).not.toContain("<button");
  expect(html(long)).toContain("line-clamp-2");
  expect(html(long)).toContain(long);
  expect(html(long)).toContain("Tout lire");
  expect(html(long, true)).not.toContain("line-clamp-2");
  expect(html(long, true)).toContain("Réduire");
});
