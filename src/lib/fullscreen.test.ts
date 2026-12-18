import { describe, expect, it } from "vitest";
import { windowFullscreen } from "./fullscreen";

describe("plein écran de la présentation", () => {
  it("Linux : par la fenêtre (le plein écran de la page faisait planter Typhiv) ; ailleurs : par la page", () => {
    expect(windowFullscreen("Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15")).toBe(true);
    expect(windowFullscreen("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131")).toBe(false);
    expect(windowFullscreen("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15")).toBe(false);
    expect(windowFullscreen("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36")).toBe(false);
  });
});
