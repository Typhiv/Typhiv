// Gesture zoom, whatever the device:
//  - touchpad (two fingers): Chromium / WebView2 sends it as a wheel with Ctrl pressed;
//  - mouse: Ctrl + wheel;
//  - touch screen (two fingers on the screen): two touch "pointers" whose gap is followed.
// The first gesture of each kind is recorded in the log (to know what the computer really sends).
import { pinchFactor, zoomKey } from "./zoom";

export type ZoomFn = (factor: number, clientX: number, clientY: number) => void;

/** Ratio of the gap between two measurements, bounded so that a measurement jump does not make the zoom leap. */
export function spreadFactor(prev: number, next: number): number {
  if (!(prev > 0) || !(next > 0)) return 1;
  return Math.min(1.25, Math.max(0.8, next / prev));
}

const seen = new Set<string>();
/** Records each kind of gesture received only once per session. `log`: writes to the log. */
export function noteGesture(kind: string, detail: string, log: (msg: string) => void) {
  if (seen.has(kind)) return;
  seen.add(kind);
  log(`geste reçu : ${kind} (${detail})`);
}

/**
 * Connects gesture zoom to an element. Returns the function that disconnects it.
 * `log`: writes to the log (optional).
 */
export function attachPinch(el: HTMLElement, onZoom: ZoomFn, log: (msg: string) => void = () => {}): () => void {
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); // otherwise the whole window zooms
    noteGesture("molette avec Ctrl", `deltaY=${Math.round(e.deltaY * 10) / 10}, mode=${e.deltaMode}`, log);
    onZoom(pinchFactor(e.deltaY), e.clientX, e.clientY);
  };
  // Touch screen: two fingers down, we follow their gap.
  const touches = new Map<number, { x: number; y: number }>();
  let spread = 0;
  const dist = () => {
    const [a, b] = [...touches.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { spread = dist(); noteGesture("deux doigts sur l'écran", "écran tactile", log); }
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2) return;
    const d = dist();
    const f = spreadFactor(spread, d);
    spread = d;
    if (f === 1) return;
    const [a, b] = [...touches.values()];
    onZoom(f, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
  };
  const onUp = (e: PointerEvent) => { touches.delete(e.pointerId); if (touches.size < 2) spread = 0; };
  // Safari / some drivers: "gesture" events (scale accumulated since the start of the gesture).
  let lastScale = 1;
  const onGestureStart = (e: Event) => { e.preventDefault(); lastScale = 1; noteGesture("geste (gesturestart)", "pilote particulier", log); };
  const onGestureChange = (e: Event) => {
    e.preventDefault();
    const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
    if (!g.scale) return;
    const f = spreadFactor(lastScale, g.scale);
    lastScale = g.scale;
    const r = el.getBoundingClientRect();
    onZoom(f, g.clientX ?? r.left + r.width / 2, g.clientY ?? r.top + r.height / 2);
  };
  el.addEventListener("wheel", onWheel, { passive: false, capture: true });
  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
  el.addEventListener("gesturestart", onGestureStart);
  el.addEventListener("gesturechange", onGestureChange);
  return () => {
    el.removeEventListener("wheel", onWheel, { capture: true });
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
    el.removeEventListener("gesturestart", onGestureStart);
    el.removeEventListener("gesturechange", onGestureChange);
  };
}

/**
 * The touchpad pinch only reaches Typhiv if WebView2's zoom is enabled (`zoomHotkeysEnabled`
 * in tauri.conf.json: otherwise Tauri cuts the pinch at the same time). In exchange, we prevent here the zoom of
 * the WHOLE window: Ctrl + wheel / pinch and Ctrl + "+" / "-" do nothing elsewhere than on the preview
 * and the code (which handle these gestures themselves first). Ctrl + 0 stays free: it resets the window to 100 %
 * if needed.
 */
export function blockPageZoom(win: Pick<Window, "addEventListener" | "removeEventListener">): () => void {
  const onWheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); };
  const onKey = (e: KeyboardEvent) => {
    const k = zoomKey(e);
    if (k === "in" || k === "out") e.preventDefault();
  };
  win.addEventListener("wheel", onWheel as EventListener, { passive: false });
  win.addEventListener("keydown", onKey as EventListener);
  return () => {
    win.removeEventListener("wheel", onWheel as EventListener);
    win.removeEventListener("keydown", onKey as EventListener);
  };
}
