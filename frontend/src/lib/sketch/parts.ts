/**
 * Sketch lines as parts: a part can be cut to a line of a sketch (`Part.sketch`), and its length
 * follows the line whenever the sketch changes. Deleting the line (or the sketch) keeps the part
 * at its last length and drops the link.
 *
 * A part cut to a beam is the board itself: its length is the board's long point, with its short
 * point, end cuts and material (lib/sketch/beams.ts). Working those out needs the catalog, so only
 * the sketch editor brings beam parts up to date; elsewhere they keep their last values.
 */

import type { Assembly, Part, ProjectContent } from "@/lib/api/client";
import type { BeamShape } from "./beams";
import { measure } from "./solve";
import { connected } from "./model";
import type { Sketch } from "./types";

/** The longest part the server takes (100 m). */
const MAX_PART = 100_000;

/** A line's length as a part is cut: to a tenth of a millimetre. */
export function lineLength(sk: Sketch, lineId: string): number | null {
  const s = sk.shapes.find((x) => x.id === lineId);
  if (s?.kind !== "line") return null;
  return Math.round(measure(sk, { id: "", kind: "distance", refs: [lineId], value: null, driving: true, side: null }) * 10) / 10;
}

/** Parts cut to this sketch's lines, everywhere in the project. */
export function linkedParts(content: Pick<ProjectContent, "assemblies">, sketchId: string): { a: Assembly; p: Part }[] {
  return content.assemblies.flatMap((a) => a.parts.filter((p) => p.sketch?.sketch_id === sketchId).map((p) => ({ a, p })));
}

/** A board as a part is cut: long point, short point, both end cuts and its material. */
export function beamCut(b: BeamShape): Pick<Part, "length_mm" | "short_mm" | "cuts" | "item_id"> {
  return {
    length_mm: Math.min(Math.max(b.lp, 0), MAX_PART), short_mm: Math.min(Math.max(b.sp, 0), MAX_PART),
    cuts: b.ends.map((e) => ({ miter: e.miter, bevel: e.bevel })), item_id: b.item_id,
  };
}

/**
 * Bring the parts cut to `sketchId` up to date: lengths from their lines, or the boards of their
 * beams when `boards` can work them out (drop links to lines that are gone, or made helpers).
 */
export function syncParts(content: ProjectContent, sketchId: string, boards?: (sk: Sketch) => Map<string, BeamShape>) {
  const sk = content.sketches.find((x) => x.id === sketchId);
  let shapes: Map<string, BeamShape> | undefined;
  for (const { p } of linkedParts(content, sketchId)) {
    const line = sk?.shapes.find((s) => s.id === p.sketch!.shape_id);
    const len = sk && line && !line.construction ? lineLength(sk, line.id) : null;
    if (len === null) { p.sketch = null; continue; }
    if (line?.kind === "line" && line.beam) {
      // A board: only with its profile known; otherwise as it was.
      const b = boards ? (shapes ??= boards(sk!)).get(line.id) : undefined;
      if (b) assign(p, beamCut(b));
      continue;
    }
    // A plain line: square ends at its length (a beam turned back into a line loses its angles).
    assign(p, { length_mm: Math.min(len, MAX_PART), short_mm: null, cuts: [] });
  }
}

/** Set only what changed (an unchanged part stays the same object for the editor's merges). */
function assign(p: Part, next: Partial<Part>) {
  for (const [k, v] of Object.entries(next) as [keyof Part, unknown][]) {
    if (JSON.stringify(p[k]) !== JSON.stringify(v)) (p as Record<string, unknown>)[k] = v;
  }
}

/** Which part (if any) each line of a sketch is cut as: line id → its assembly letter and number ("B3"). */
export function partLabels(content: Pick<ProjectContent, "assemblies">, sketchId: string): Map<string, { label: string; letter: string; name: string }> {
  const out = new Map<string, { label: string; letter: string; name: string }>();
  for (const a of content.assemblies) {
    a.parts.forEach((p, i) => {
      if (p.sketch?.sketch_id === sketchId) out.set(p.sketch.shape_id, { label: `${a.letter}${i + 1}`, letter: a.letter, name: p.name });
    });
  }
  return out;
}

/**
 * The lines to make parts of, from a selection: a whole rectangle (or any closed loop of four
 * lines, all selected) is one piece, cut to its longest side; other lines are a part each.
 * Helper (construction) lines aren't parts. Beams are boards of their own: a loop of them is four.
 */
export function partLines(sk: Sketch, ids: string[]): string[] {
  const picked = new Set(ids.filter((id) => { const s = sk.shapes.find((x) => x.id === id); return s?.kind === "line" && !s.construction; }));
  const out: string[] = [];
  const done = new Set<string>();
  for (const id of picked) {
    if (done.has(id)) continue;
    const loop = connected(sk, id);
    // Closed: four lines, four corners, each corner shared by exactly two of them.
    const ends = loop.flatMap((l) => { const s = sk.shapes.find((x) => x.id === l); return s?.kind === "line" ? [s.a, s.b] : []; });
    const uses = new Map<string, number>();
    ends.forEach((p) => uses.set(p, (uses.get(p) ?? 0) + 1));
    const beams = loop.some((l) => { const s = sk.shapes.find((x) => x.id === l); return s?.kind === "line" && !!s.beam; });
    const closed = !beams && loop.length === 4 && ends.length === 8 && uses.size === 4 && [...uses.values()].every((n) => n === 2) && loop.every((l) => picked.has(l));
    if (closed) {
      loop.forEach((l) => done.add(l));
      out.push(loop.reduce((best, l) => ((lineLength(sk, l) ?? 0) > (lineLength(sk, best) ?? 0) ? l : best)));
    } else {
      done.add(id);
      out.push(id);
    }
  }
  return out;
}

/** The sketches an assembly is drawn in: attached to it, or that its parts are cut from. */
export function sketchesOf(content: Pick<ProjectContent, "assemblies" | "sketches">, assemblyId: string): { sketch: Sketch; attached: boolean }[] {
  const a = content.assemblies.find((x) => x.id === assemblyId);
  const cutFrom = new Set((a?.parts ?? []).map((p) => p.sketch?.sketch_id).filter(Boolean));
  return content.sketches
    .filter((s) => s.assembly_id === assemblyId || cutFrom.has(s.id))
    .map((s) => ({ sketch: s, attached: s.assembly_id === assemblyId }));
}
