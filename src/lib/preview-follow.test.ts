// "⇢ Preview": the preview follows the cursor by default; a click turns it off (look elsewhere while writing), another
// turns it on again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { followsPref, previewFollows, toggleFollow } from "../actions";
import { useStore } from "../store";
import { installFakeApi, sleep } from "./fake-api";

const initialSettings = useStore.getState().settings;

describe("l'aperçu suit le curseur", () => {
  it("activé par défaut, coupé seulement par un « non » enregistré", () => {
    expect(followsPref({})).toBe(true);
    expect(followsPref({ previewFollow: true })).toBe(true);
    expect(followsPref({ previewFollow: false })).toBe(false);
  });

  describe("bouton « ⇢ Aperçu »", () => {
    beforeEach(() => {
      installFakeApi({ "main.typ": "= Thèse\n" });
      useStore.setState({ panes: [], projects: {}, toasts: [], settings: { ...initialSettings, prefs: { autre: 1 } } });
    });
    afterEach(async () => {
      await sleep(20);
      vi.restoreAllMocks();
      useStore.setState({ panes: [], projects: {}, toasts: [], settings: initialSettings });
    });

    it("un clic coupe le suivi (gardé dans les réglages), un second le remet", async () => {
      expect(previewFollows()).toBe(true);
      await toggleFollow("C:/projets/these");
      expect(previewFollows()).toBe(false);
      expect(vi.mocked(api.saveSettings).mock.calls.at(-1)![0].prefs["previewFollow"]).toBe(false);
      expect(useStore.getState().settings.prefs["autre"]).toBe(1);
      await toggleFollow("C:/projets/these");
      expect(previewFollows()).toBe(true);
    });
  });
});
