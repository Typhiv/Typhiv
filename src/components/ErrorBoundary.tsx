// Safety net: a display error shows an explanation instead of a white screen.
import { Component, type ReactNode } from "react";
import { SUPPORT_EMAIL, reportProblem } from "../actions";
import { translate } from "../i18n";

/** Avoids the white screen: on a display error, we explain and offer to report it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    try { void import("../api").then(({ api }) => api.logEvent("ERROR", `Erreur d'affichage : ${error.message}\n${(info.componentStack ?? "").slice(0, 1500)}`)); } catch { /* ignored */ }
  }
  render() {
    if (!this.state.error) return this.props.children;
    const err = this.state.error;
    return (
      <div style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", background: "var(--bg, #12151c)", color: "var(--fg, #dde2ee)", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 520, padding: 24, textAlign: "center" }}>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>{translate("Oups, Typhiv a rencontré un problème")}</h2>
          <p style={{ opacity: 0.7, fontSize: 14 }}>{translate("Vos fichiers sont enregistrés et ne sont pas perdus. Rechargez l'application ; si cela se reproduit, écrivez-moi : le rapport se prépare tout seul.")}</p>
          <pre style={{ margin: "12px 0", padding: 8, fontSize: 11, opacity: 0.6, whiteSpace: "pre-wrap", textAlign: "left", maxHeight: 100, overflow: "auto" }}>{err.message}</pre>
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <button onClick={() => location.reload()} style={{ padding: "8px 14px", borderRadius: 6, background: "#3cc4c4", color: "#0c1117", border: 0 }}>{translate("Recharger")}</button>
            <button onClick={() => void reportProblem(err.message)} style={{ padding: "8px 14px", borderRadius: 6, background: "#222733", color: "#dde2ee", border: "1px solid #2b3140" }}>{translate("Écrire à")} {SUPPORT_EMAIL}</button>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Local safety net: if a panel, an open folder or a window crashes while displaying, only that place shows a message
 * (with "Try again"); the rest of Typhiv keeps working. `resetKey`: a change (other panel…) tries again.
 */
export class LocalBoundary extends Component<{ children: ReactNode; label: string; resetKey?: string; onClose?: () => void }, { error: Error | null; key?: string }> {
  state = { error: null as Error | null, key: this.props.resetKey };
  static getDerivedStateFromError(error: Error) { return { error }; }
  static getDerivedStateFromProps(p: { resetKey?: string }, s: { error: Error | null; key?: string }) {
    return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null;
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    try { void import("../api").then(({ api }) => api.logEvent("ERROR", `Erreur d'affichage (${this.props.label}) : ${error.message}\n${(info.componentStack ?? "").slice(0, 1500)}`)); } catch { /* ignored */ }
  }
  render() {
    if (!this.state.error) return this.props.children;
    const { onClose } = this.props;
    // Window (onClose): floating message in the centre, with "Close"; otherwise message in place of the panel.
    const box: React.CSSProperties = onClose
      ? { position: "fixed", zIndex: 90, left: "50%", top: "30%", transform: "translateX(-50%)", maxWidth: 420, padding: 16, fontSize: 12, borderRadius: 8, background: "var(--pane, #181c25)", color: "var(--fg, #dde2ee)", border: "1px solid var(--line, #2b3140)", boxShadow: "0 10px 40px rgba(0,0,0,.4)" }
      : { padding: 12, fontSize: 12 };
    return (
      <div role="alert" style={box}>
        <p style={{ fontWeight: 600 }}>{translate("Cette partie de Typhiv a rencontré un problème.")}</p>
        <p style={{ opacity: 0.7, margin: "4px 0 8px" }}>{translate("Vos fichiers ne sont pas perdus. Le problème est noté dans le journal d'erreurs.")}</p>
        <button onClick={() => this.setState({ error: null })} style={{ padding: "4px 10px", borderRadius: 4, border: "1px solid var(--line, #2b3140)", background: "var(--raise, #222733)", color: "var(--fg, #dde2ee)" }}>{translate("Réessayer")}</button>
        {onClose && <button onClick={() => { this.setState({ error: null }); onClose(); }} style={{ marginLeft: 8, padding: "4px 10px", borderRadius: 4, border: "1px solid var(--line, #2b3140)", background: "transparent", color: "var(--fg, #dde2ee)" }}>{translate("Fermer")}</button>}
      </div>
    );
  }
}
