import { afterEach, describe, expect, it, vi } from "vitest";
import { enterFullscreen, leaveFullscreen, windowFullscreen } from "./fullscreen";

describe("plein écran de la présentation", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("Linux : par la fenêtre (le plein écran de la page faisait planter Typhiv) ; ailleurs : par la page", () => {
    expect(windowFullscreen("Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15")).toBe(true);
    expect(windowFullscreen("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131")).toBe(false);
    expect(windowFullscreen("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15")).toBe(false);
    expect(windowFullscreen("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36")).toBe(false);
  });
  it("Échap est gardé pour la présentation (grille, stylo) au lieu de quitter le plein écran, et rendu à la sortie", async () => {
    const keyboard = { lock: vi.fn(() => Promise.resolve()), unlock: vi.fn() };
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/159", keyboard });
    const exit = vi.fn(() => Promise.resolve());
    vi.stubGlobal("document", { fullscreenElement: {}, exitFullscreen: exit });
    const el = { requestFullscreen: vi.fn(() => Promise.resolve()) } as unknown as HTMLElement;
    await enterFullscreen(el);
    expect(keyboard.lock).toHaveBeenCalledWith(["Escape"]);
    await leaveFullscreen();
    expect(keyboard.unlock).toHaveBeenCalled();
    expect(exit).toHaveBeenCalled();
  });
  it("navigateur sans verrou du clavier : le plein écran marche quand même", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15" });
    const el = { requestFullscreen: vi.fn(() => Promise.resolve()) } as unknown as HTMLElement;
    await expect(enterFullscreen(el)).resolves.toBeUndefined();
    expect(el.requestFullscreen).toHaveBeenCalled();
  });
});
