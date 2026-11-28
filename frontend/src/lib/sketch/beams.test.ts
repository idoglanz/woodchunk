import { describe, expect, it } from "vitest";
import type { CatalogItem } from "@/lib/api/client";
import { beamAt, beamSize, nextJoint, pruneJoints, setJoint, solveBeams, type Beam } from "./beams";
import type { Shape, Sketch, SketchPoint } from "./types";

const WOOD = { id: "w", kind: "lumber", width_mm: 50, thickness_mm: 25, profile: null } as unknown as CatalogItem;
const byId = new Map([[WOOD.id, WOOD]]);
const P = (id: string, x: number, y: number): SketchPoint => ({ id, x, y });
const beam = (id: string, a: string, b: string, extra: Partial<Beam> = {}): Shape =>
  ({ id, kind: "line", a, b, construction: false, beam: { item_id: "w", side: "auto", face: "flat", ...extra } });
const sketch = (points: SketchPoint[], shapes: Shape[]): Sketch => ({ id: "s", name: "s", assembly_id: null, points, shapes, constraints: [], joints: [] });
const near = (a: number, b: number, tol = 0.05) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("beams", () => {
  it("shows the narrow side on edge and the wide one flat", () => {
    expect(beamSize(WOOD, "edge")).toEqual([25, 50]);
    expect(beamSize(WOOD, "flat")).toEqual([50, 25]);
  });

  it("draws a lone beam centred on its line, square at both ends", () => {
    const r = solveBeams(sketch([P("a", 0, 0), P("b", 1000, 0)], [beam("l", "a", "b")]), byId);
    const s = r.shapes.get("l")!;
    expect(s.side).toBe("center");
    expect(s.lp).toBe(1000);
    expect(s.sp).toBe(1000);
    const ys = s.outline.map((p) => p[1]).sort((p, q) => p - q);
    near(ys[0], -25);
    near(ys[3], 25);
  });

  it("keeps a closed shape's boards inside its lines, the longer sides running through", () => {
    const pts = [P("a", 0, 0), P("b", 1000, 0), P("c", 1000, 600), P("d", 0, 600)];
    const r = solveBeams(sketch(pts, [beam("ab", "a", "b"), beam("bc", "b", "c"), beam("cd", "c", "d"), beam("da", "d", "a")]), byId);
    for (const s of r.shapes.values()) for (const [x, y] of s.outline) {
      expect(x).toBeGreaterThanOrEqual(-1e-6);
      expect(x).toBeLessThanOrEqual(1000 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(-1e-6);
      expect(y).toBeLessThanOrEqual(600 + 1e-6);
    }
    expect(r.shapes.get("ab")!.lp).toBe(1000);
    expect(r.shapes.get("bc")!.lp).toBe(500); // between the long rails
    expect(r.shapes.get("bc")!.ends.every((e) => e.miter === 0)).toBe(true);
  });

  it("cuts the ends of a trapezoid at its angle", () => {
    // 700 at the bottom, 450 at the top, 500 high: the sides lean 14° from upright.
    const pts = [P("a", 0, 0), P("b", 700, 0), P("c", 575, 500), P("d", 125, 500)];
    const r = solveBeams(sketch(pts, [beam("ab", "a", "b"), beam("bc", "b", "c"), beam("cd", "c", "d"), beam("da", "d", "a")]), byId);
    expect(r.warnings).toEqual([]);
    const side = r.shapes.get("bc")!;
    near(side.ends[0].miter, 14, 0.1); // butts onto the bottom rail
    expect(side.lp).toBe(side.sp); // both ends level: a parallelogram
    // The sides run through at the top (longer than it): cut flush with its top edge, no notch.
    near(side.ends[1].miter, 14, 0.1);
    near(side.outline[1][1], 500);
    near(side.outline[2][1], 500);
    const top = r.shapes.get("cd")!;
    expect(top.ends.every((e) => Math.abs(e.miter - 14) < 0.1)).toBe(true); // between the sides
  });

  it("keeps a gentle bend square rather than a long sliver", () => {
    // Two boards bending 10° at b: the through one isn't cut flush along the other's side.
    const pts = [P("a", 0, 0), P("b", 1000, 0), P("c", 1000 + 985, 174)];
    const r = solveBeams(sketch(pts, [beam("ab", "a", "b", { side: "center" }), beam("bc", "b", "c", { side: "center" })]), byId);
    for (const s of r.shapes.values()) expect(s.lp).toBeLessThan(1100);
  });

  it("puts the board on the side asked for", () => {
    const pts = [P("a", 0, 0), P("b", 1000, 0)];
    const left = solveBeams(sketch(pts, [beam("l", "a", "b", { side: "left" })]), byId).shapes.get("l")!;
    const right = solveBeams(sketch(pts, [beam("l", "a", "b", { side: "right" })]), byId).shapes.get("l")!;
    expect(left.side).toBe("left");
    expect(Math.min(...left.outline.map((p) => p[1]))).toBeGreaterThan(-1e-6);
    expect(right.side).toBe("right");
    expect(Math.max(...right.outline.map((p) => p[1]))).toBeLessThan(1e-6);
  });

  it("butts a beam ending on another's middle into its face", () => {
    const pts = [P("a", 0, 0), P("b", 1000, 0), P("m", 500, 0), P("t", 500, 400)];
    const r = solveBeams(sketch(pts, [beam("rail", "a", "b"), beam("post", "m", "t")]), byId);
    expect(r.shapes.get("post")!.lp).toBe(350); // auto: the rail sits on the post's side of its line (0 to 50)
    expect(beamAt(r.shapes, [500, 200])).toBe("post");
    expect(beamAt(r.shapes, [200, 10])).toBe("rail");
    expect(beamAt(r.shapes, [200, 100])).toBeNull();
  });

  it("leaves a beam of an unknown material as a line", () => {
    const r = solveBeams(sketch([P("a", 0, 0), P("b", 1000, 0)], [beam("l", "a", "b", { item_id: "gone" })]), byId);
    expect(r.shapes.size).toBe(0);
  });

  describe("joints", () => {
    const rect = () => sketch([P("a", 0, 0), P("b", 1000, 0), P("c", 1000, 600), P("d", 0, 600)],
      [beam("ab", "a", "b"), beam("bc", "b", "c"), beam("cd", "c", "d"), beam("da", "d", "a")]);

    it("has a corner at each end where boards meet: butt, the longest through", () => {
      const r = solveBeams(rect(), byId);
      expect(r.joints.map((j) => j.point).sort()).toEqual(["a", "b", "c", "d"]);
      const b = r.joints.find((j) => j.point === "b")!;
      expect(b).toMatchObject({ kind: "butt", through: "ab", longest: "ab", lines: ["ab", "bc"] });
      // Its mark goes into the corner, between the boards.
      expect(b.dir[0]).toBeLessThan(0);
      expect(b.dir[1]).toBeGreaterThan(0);
    });

    it("steps through each board running through, then a miter, then back", () => {
      const sk = rect();
      const at = () => solveBeams(sk, byId).joints.find((j) => j.point === "b")!;
      setJoint(sk, "b", nextJoint(at()));
      expect(at()).toMatchObject({ kind: "butt", through: "bc" });
      expect(solveBeams(sk, byId).shapes.get("bc")!.lp).toBe(550); // through at b only: 600 − 50
      setJoint(sk, "b", nextJoint(at()));
      expect(at()).toMatchObject({ kind: "miter", through: null });
      const r = solveBeams(sk, byId);
      expect(r.shapes.get("ab")!.ends[1].miter).toBe(45);
      expect(r.shapes.get("bc")!.ends[0].miter).toBe(45);
      setJoint(sk, "b", nextJoint(at()));
      expect(sk.joints).toEqual([]);
    });

    it("cuts the chosen through board flush at an angled corner", () => {
      const sk = sketch([P("a", 0, 0), P("b", 700, 0), P("c", 575, 500), P("d", 125, 500)],
        [beam("ab", "a", "b"), beam("bc", "b", "c"), beam("cd", "c", "d"), beam("da", "d", "a")]);
      setJoint(sk, "c", { point: "c", kind: "butt", through: "cd" });
      setJoint(sk, "d", { point: "d", kind: "butt", through: "cd" });
      const top = solveBeams(sk, byId).shapes.get("cd")!;
      // Flush with the sides' outer edges, which lean out going down: longer along its lower edge.
      expect(top.sp).toBe(450);
      expect(top.lp).toBe(475);
      expect(top.ends.every((e) => Math.abs(e.miter - 14) < 0.1)).toBe(true);
    });

    it("drops joints on points or boards that are gone", () => {
      const sk = rect();
      sk.joints = [{ point: "b", kind: "miter", through: null }, { point: "zz", kind: "butt", through: null }, { point: "c", kind: "butt", through: "gone" }];
      pruneJoints(sk);
      expect(sk.joints).toEqual([{ point: "b", kind: "miter", through: null }]);
    });
  });
});
