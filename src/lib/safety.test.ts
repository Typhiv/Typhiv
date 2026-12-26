// Safety nets: a crashing window is closed cleanly, a crashing panel can be tried again.
import { describe, expect, it } from "vitest";
import { LocalBoundary } from "../components/ErrorBoundary";
import { askChoice, askConfirm, askText, dismissModal, useStore } from "../store";

describe("fermer une fenêtre après un plantage", () => {
  it("une question en attente reçoit « annuler » : l'action qui attend n'est jamais bloquée", async () => {
    const c = askConfirm({ title: "T", message: "M" });
    expect(useStore.getState().modal?.type).toBe("confirm");
    dismissModal();
    expect(useStore.getState().modal).toBeNull();
    await expect(c).resolves.toBe(false);

    const ch = askChoice({ title: "T", message: "M", options: [{ id: "a", label: "A" }] });
    dismissModal();
    await expect(ch).resolves.toBeNull();

    const p = askText({ title: "T", label: "L" });
    dismissModal();
    await expect(p).resolves.toBeNull();

    dismissModal(); // nothing open: no effect
    expect(useStore.getState().modal).toBeNull();
  });
});

describe("panneau qui plante", () => {
  it("l'erreur est retenue, puis oubliée quand on change de panneau", () => {
    const err = new Error("boum");
    expect(LocalBoundary.getDerivedStateFromError(err)).toEqual({ error: err });
    // Same panel: the error stays displayed.
    expect(LocalBoundary.getDerivedStateFromProps({ resetKey: "git" }, { error: err, key: "git" })).toBeNull();
    // Other panel: we try again.
    expect(LocalBoundary.getDerivedStateFromProps({ resetKey: "files" }, { error: err, key: "git" })).toEqual({ error: null, key: "files" });
  });
});
