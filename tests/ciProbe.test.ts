// CI failure probe (Vercel CI pilot): a deliberate failing test. Never merge.
import { expect, test } from "vitest";

test("ci failure probe", () => {
	expect(1 + 1).toBe(3);
});
