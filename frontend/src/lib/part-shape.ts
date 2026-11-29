/**
 * A cut part's outline on the face its miters are cut on, from what the cut list stores: long point,
 * short point, the face's width and each end's miter. The long edge is on top (y = 0), the short
 * one below (y = w); each end's cut either shortens the lower edge or lengthens it, whichever way
 * makes the short point come out.
 */

import { sectionOf } from "@/lib/frame/parts";
import type { CatalogItem, Part, ProjectContent } from "@/lib/api/client";
import { beamSize } from "@/lib/sketch/beams";

export type PartShape = {
  /** Top-left, top-right, bottom-right, bottom-left (mm). */
  outline: [number, number][];
  lp: number;
  sp: number;
  w: number;
  /** Where the lower edge starts and ends. */
  x0: number;
  x1: number;
  /** Whether the drawn lower edge is the short point (it isn't for a compound cut, whose short point is on a corner edge). */
  spDrawn: boolean;
};

const rad = (d: number) => (d * Math.PI) / 180;

export function partShape(lp: number, sp: number | null, w: number, miters: [number, number]): PartShape {
  const [d0, d1] = miters.map((m) => w * Math.tan(rad(Math.min(m, 89))));
  const short = sp ?? lp;
  // Each end shortens (+1) or lengthens (−1) the lower edge; at most one end can lengthen it.
  const ways: [number, number][] = [[1, 1], [1, -1], [-1, 1]];
  const [s0, s1] = ways.reduce((best, s) => (Math.abs(lp - s[0] * d0 - s[1] * d1 - short) < Math.abs(lp - best[0] * d0 - best[1] * d1 - short) ? s : best));
  const x0 = s0 * d0, x1 = lp - s1 * d1;
  return { outline: [[0, 0], [lp, 0], [x1, w], [x0, w]], lp, sp: short, w, x0, x1, spDrawn: Math.abs(x1 - x0 - short) < 0.5 };
}

/**
 * The width of the face a part's miters are cut on: a sketch beam's face as drawn, a frame bar's face
 * up on the saw, a board's wide face, a sheet part's width. Null when it isn't known.
 */
export function faceWidth(part: Part, item: CatalogItem | undefined, content: Pick<ProjectContent, "sketches">): number | null {
  if (!item) return null;
  if (item.kind === "sheet") return part.width_mm ?? null;
  const sec = sectionOf(item);
  if (!sec) return null;
  const line = part.sketch ? content.sketches.find((s) => s.id === part.sketch!.sketch_id)?.shapes.find((s) => s.id === part.sketch!.shape_id) : undefined;
  if (line?.kind === "line" && line.beam) return beamSize(item, line.beam.face)?.[0] ?? null;
  if (part.members.length) return part.face_up === "side" ? sec.h : sec.w;
  return Math.max(sec.w, sec.h);
}
