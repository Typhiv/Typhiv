import { afterEach, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";

afterEach(() => vi.unstubAllGlobals());

it("copie le texte ; un refus ou une absence de presse-papiers donne « false », jamais une erreur", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("refusé"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  expect(await copyText("ABCD-1234")).toBe(true);
  expect(writeText).toHaveBeenCalledWith("ABCD-1234");
  expect(await copyText("x")).toBe(false);
  vi.stubGlobal("navigator", {});
  expect(await copyText("x")).toBe(false);
});
