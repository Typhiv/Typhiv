import { expect, it } from "vitest";
import { LOUPE_FACTOR, LOUPE_SIZE, loupeView } from "./loupe";

it("le point sous la souris est au centre de la loupe, où que soit la page", () => {
  const page = { left: 120, top: -300, width: 600, height: 850 };
  for (const [x, y] of [[120, -300], [420, 125], [719, 549]] as const) {
    const v = loupeView(page, x, y, "u");
    // Position of the same point of the page, once enlarged.
    expect(v.left + ((x - page.left) / page.width) * v.w).toBeCloseTo(LOUPE_SIZE / 2);
    expect(v.top + ((y - page.top) / page.height) * v.h).toBeCloseTo(LOUPE_SIZE / 2);
    expect(v.w).toBe(600 * LOUPE_FACTOR);
  }
});
