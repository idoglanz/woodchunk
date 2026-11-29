import { describe, expect, it } from "vitest";
import { partShape } from "./part-shape";

const near = (a: number, b: number, tol = 0.05) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("a part's outline", () => {
  it("is a rectangle with square ends", () => {
    expect(partShape(800, null, 45, [0, 0]).outline).toEqual([[0, 0], [800, 0], [800, 45], [0, 45]]);
  });

  it("narrows to the short point when both ends cut the same way (a trapezoid)", () => {
    const s = partShape(1000, 910, 45, [45, 45]);
    near(s.x0, 45);
    near(s.x1, 955);
    near(s.x1 - s.x0, 910);
  });

  it("leans when the ends are parallel (a parallelogram)", () => {
    // The trapezoid's side: 469 both edges, 14° at both ends.
    const s = partShape(469, 469, 45, [14, 14]);
    near(s.x0, 11.2);
    near(s.x1, 480.2);
  });

  it("works out which end leans out from the short point", () => {
    // 14° and 38° ends, short point 422.6: both shorten the lower edge.
    const s = partShape(469, 422.6, 45, [14, 38]);
    near(s.x1 - s.x0, 422.6, 0.5);
    expect(s.x0).toBeGreaterThan(0);
    expect(s.x1).toBeLessThan(469);
  });

  it("says when the short point isn't on the drawn face (a compound cut's corner edge)", () => {
    expect(partShape(469, 422.6, 45, [14, 38]).spDrawn).toBe(true);
    expect(partShape(469, 400, 45, [14, 14]).spDrawn).toBe(false);
  });
});
