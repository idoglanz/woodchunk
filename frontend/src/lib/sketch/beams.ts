/**
 * Lines drawn as beams: a board or bar of a catalog profile instead of a hairline (`Line.beam`).
 * Beams joined at their ends, or ending on one another, make a flat frame, solved by the 3D frame
 * kernel (lib/frame/kernel.ts) lying at z = 0. So corners at any angle are cut the way the 3D editor
 * cuts them: butt joints, the longer bar running through. One difference: where two boards meet at
 * an angle that isn't square, the through board is cut flush with the other's outer edge (the
 * kernel ends it square at the corner, which leaves a notch in a drawing).
 *
 * The line is one edge of the board (auto: the outside edge of a closed shape), its centre, or the
 * edge on a chosen side. Dimensions stay on the lines; the board's own width comes from its profile.
 * Where boards end together, `Sketch.joints` can make the corner a miter or pick the board that runs
 * through.
 */

import type { CatalogItem } from "@/lib/api/client";
import { add, dot, Profile, rnd, scale, solve as solveFrame, sub, type EndCut, type MemberResult, type Plane, type Vec } from "@/lib/frame/kernel";
import { enFrame } from "@/lib/frame/i18n";
import { sectionOf } from "@/lib/frame/parts";
import type { Anchor, Frame, FrameJoint, FrameMember } from "@/lib/frame/types";
import type { Translator } from "@/lib/lang";
import { pointAt } from "./model";
import type { V2 } from "./solve";
import { ORIGIN, type Line, type Sketch } from "./types";

export type Beam = NonNullable<Line["beam"]>;

export type BeamShape = {
  line: string;
  item_id: string;
  /** The board as drawn: four corners (mm), along the first long edge and back along the other. */
  outline: [V2, V2, V2, V2];
  /** Across the board in the drawing, and out of it (mm). */
  width: number;
  thickness: number;
  /** Long point and short point, as the cut list measures them. */
  lp: number;
  sp: number;
  ends: [EndCut, EndCut];
  /** Where the board ended up, looking from a to b: an auto beam's choice. */
  side: "left" | "right" | "center";
};

/** A corner where two or more boards end, and how they meet there. */
export type BeamJoint = {
  point: string;
  /** Where it is, and the way into the corner (between the boards), for its mark. */
  at: V2;
  dir: V2;
  /** The beams that end here, in the sketch's order. */
  lines: string[];
  kind: "butt" | "miter";
  /** The board running through (butt). */
  through: string | null;
  /** The one that runs through when nothing is set: the longest. */
  longest: string;
};

export type BeamResult = { shapes: Map<string, BeamShape>; joints: BeamJoint[]; warnings: string[] };
export type SketchJoint = Sketch["joints"][number];

// An end this close to another beam's middle butts into it (the kernel's own tolerance).
const ON_LINE_MM = 0.5;
// The kernel's own: two ends this opposed are a straight run.
const STRAIGHT = 0.999;
// A flush cut only where the other board lies well across this one (corners of about 30° to 150°):
// nearer straight, it would be a long sliver, so the kernel's square end stays.
const FLUSH_ACROSS = 0.5;
const ANCHOR: Record<Beam["side"], Anchor> = { auto: "auto", center: "c", left: "l", right: "r" };

/** A profile's width in the drawing and its thickness out of it: on edge shows the narrow side. */
export function beamSize(item: CatalogItem, face: Beam["face"]): [number, number] | null {
  const sec = sectionOf(item);
  if (!sec) return null;
  const [narrow, wide] = [Math.min(sec.w, sec.h), Math.max(sec.w, sec.h)];
  return face === "edge" ? [narrow, wide] : [wide, narrow];
}

/**
 * The sketch's beams as boards, with how each is cut and where they meet. Beams whose material isn't
 * known stay lines. `t` and `names` word the warnings (English and line ids by default).
 */
export function solveBeams(sk: Sketch, byId: Map<string, CatalogItem>, t: Translator<"frame"> = enFrame, names?: Map<string, string>): BeamResult {
  const shapes = new Map<string, BeamShape>();
  const joints: BeamJoint[] = [];
  const warnings: string[] = [];
  const beams = sk.shapes.filter((s): s is Line & { beam: Beam } => s.kind === "line" && !s.construction && !!s.beam);
  for (const group of groups(sk, beams)) {
    const profiles: Record<string, Profile> = {};
    const members: FrameMember[] = [];
    for (const l of group) {
      const item = byId.get(l.beam.item_id);
      const size = item ? beamSize(item, l.beam.face) : null;
      if (!size) continue;
      const key = `${size[0]}x${size[1]}`;
      profiles[key] ??= new Profile("rect", size[0], size[1]);
      members.push({ id: l.id, a: l.a, b: l.b, item_id: key, anchor: ANCHOR[l.beam.side], name: names?.get(l.id) ?? l.id });
    }
    if (!members.length) continue;
    const used = [...new Set(members.flatMap((m) => [m.a, m.b]))];
    const corners = cornersOf(sk, members);
    const frame: Frame = {
      defaults: { corner: "butt", lines: "outside" },
      nodes: used.map((id) => { const [x, y] = pointAt(sk, id); return { id, x, y, z: 0 }; }),
      members,
      joints: (sk.joints ?? []).flatMap((j): FrameJoint[] => {
        const c = corners.get(j.point);
        return c && (!j.through || c.includes(j.through)) ? [{ node: j.point, kind: j.kind, through: j.through }] : [];
      }),
    };
    const res = solveFrame(frame, profiles, t);
    warnings.push(...res.warnings);
    for (const [point, lines] of corners) joints.push(jointAt(sk, point, lines, frame.joints!.find((j) => j.node === point)));
    for (const m of flushCorners(res.members, members, warnings, t)) {
      const l = group.find((x) => x.id === m.id)!;
      const cu = m.anchor_uv[0];
      shapes.set(m.id, {
        line: m.id, item_id: l.beam.item_id, outline: outline(m), width: m.profile.w, thickness: m.profile.h,
        lp: m.lp, sp: m.sp, ends: m.ends, side: cu < 0 ? "left" : cu > 0 ? "right" : "center",
      });
    }
  }
  return { shapes, joints, warnings: [...new Set(warnings)] };
}

/**
 * The ways the boards at a corner can meet: each one running through (butt), or a miter (two or
 * three boards). Clicking a corner's mark steps through them.
 */
export function jointOptions(j: BeamJoint): { kind: "butt" | "miter"; through: string | null }[] {
  return [...j.lines.map((l) => ({ kind: "butt" as const, through: l })), ...(j.lines.length <= 3 ? [{ kind: "miter" as const, through: null }] : [])];
}

/** The joint after this one's, as stored: none when it's the default (butt, the longest through). */
export function nextJoint(j: BeamJoint): SketchJoint | null {
  const options = jointOptions(j);
  const now = options.findIndex((o) => o.kind === j.kind && (o.kind === "miter" || o.through === j.through));
  const next = options[(now + 1) % options.length];
  return next.kind === "butt" && next.through === j.longest ? null : { point: j.point, ...next };
}

/** Set how the boards meet at a point (null: the default). */
export function setJoint(sk: Sketch, point: string, joint: SketchJoint | null) {
  sk.joints = (sk.joints ?? []).filter((j) => j.point !== point);
  if (joint) sk.joints.push(joint);
}

/** Drop joints on points or lines that are gone (merged, deleted, no longer beams). */
export function pruneJoints(sk: Sketch) {
  if (!sk.joints?.length) return;
  const points = new Set(sk.points.map((p) => p.id));
  const beams = new Set(sk.shapes.filter((s) => s.kind === "line" && s.beam && !s.construction).map((s) => s.id));
  const kept = sk.joints.filter((j) => (points.has(j.point) || j.point === ORIGIN) && (!j.through || beams.has(j.through)));
  if (kept.length !== sk.joints.length) sk.joints = kept;
}

/**
 * Corners with a choice: points where two or more boards end, unless they are one straight run or
 * end on another board's middle (those always butt).
 */
function cornersOf(sk: Sketch, members: FrameMember[]): Map<string, string[]> {
  const ends = new Map<string, string[]>();
  for (const m of members) for (const p of [m.a, m.b]) ends.set(p, [...(ends.get(p) ?? []), m.id]);
  const out = new Map<string, string[]>();
  for (const [p, ids] of ends) {
    if (ids.length < 2) continue;
    const q = pointAt(sk, p);
    if (members.some((m) => !ids.includes(m.id) && onSegment(q, pointAt(sk, m.a), pointAt(sk, m.b)))) continue;
    const dirs = ids.map((id) => intoFrom(sk, members.find((m) => m.id === id)!, p));
    if (dirs.some((d, i) => dirs.some((e, k) => k > i && d[0] * e[0] + d[1] * e[1] < -STRAIGHT))) continue;
    out.set(p, ids);
  }
  return out;
}

/** A line's direction away from one of its ends, into the board. */
function intoFrom(sk: Sketch, m: FrameMember, from: string): V2 {
  const [a, b] = m.a === from ? [pointAt(sk, m.a), pointAt(sk, m.b)] : [pointAt(sk, m.b), pointAt(sk, m.a)];
  const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
}

function jointAt(sk: Sketch, point: string, lines: string[], set: FrameJoint | undefined): BeamJoint {
  const len = (id: string) => { const l = sk.shapes.find((s) => s.id === id) as Line; const [a, b] = [pointAt(sk, l.a), pointAt(sk, l.b)]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  // The kernel's own pick: the longest, the first of equals.
  const longest = lines.reduce((best, id) => (len(id) > len(best) ? id : best));
  const dirs = lines.map((id) => { const l = sk.shapes.find((s) => s.id === id) as Line; return intoFrom(sk, { id, a: l.a, b: l.b }, point); });
  let dir: V2 = [dirs.reduce((x, d) => x + d[0], 0), dirs.reduce((y, d) => y + d[1], 0)];
  const n = Math.hypot(dir[0], dir[1]);
  dir = n > 1e-6 ? [dir[0] / n, dir[1] / n] : [-dirs[0][1], dirs[0][0]];
  // The kernel miters two or three boards only; more than that butt.
  const kind = set?.kind === "miter" && lines.length <= 3 ? "miter" : "butt";
  return { point, at: pointAt(sk, point), dir, lines, kind, through: kind === "butt" ? (set?.kind === "butt" && set.through) || longest : null, longest };
}

/**
 * Make lines beams or change their settings (`patch`), or turn them back into lines (null). A line
 * becomes a beam only with a material; helpers never do.
 */
export function setBeams(sk: Sketch, ids: string[], patch: Partial<Beam> | null) {
  for (const s of sk.shapes) {
    if (s.kind !== "line" || s.construction || !ids.includes(s.id)) continue;
    if (!patch) { s.beam = null; continue; }
    const item_id = patch.item_id ?? s.beam?.item_id;
    if (item_id) s.beam = { side: "auto", face: "edge", ...s.beam, ...patch, item_id };
  }
}

/** The material of the sketch's most recent beam: the one a new beam starts with. */
export function lastBeamItem(sk: Sketch): string | null {
  for (let i = sk.shapes.length - 1; i >= 0; i--) {
    const s = sk.shapes[i];
    if (s.kind === "line" && s.beam) return s.beam.item_id;
  }
  return null;
}

/** The beam under a point, if any (inside its outline). */
export function beamAt(shapes: Map<string, BeamShape>, at: V2): string | null {
  for (const s of shapes.values()) if (inside(s.outline, at)) return s.line;
  return null;
}

/** Beams that touch: sharing an end, or one ending on the other's middle. */
function groups<T extends Line>(sk: Sketch, beams: T[]): T[][] {
  const parent = new Map(beams.map((b) => [b.id, b.id]));
  const find = (id: string): string => { const p = parent.get(id)!; return p === id ? id : find(p); };
  const join = (a: string, b: string) => parent.set(find(a), find(b));
  const atPoint = new Map<string, string>();
  for (const b of beams) {
    for (const p of [b.a, b.b]) {
      const other = atPoint.get(p);
      if (other) join(b.id, other);
      else atPoint.set(p, b.id);
    }
  }
  for (const b of beams) {
    for (const p of [b.a, b.b]) {
      const q = pointAt(sk, p);
      for (const o of beams) if (o !== b && onSegment(q, pointAt(sk, o.a), pointAt(sk, o.b))) join(b.id, o.id);
    }
  }
  const out = new Map<string, T[]>();
  for (const b of beams) out.set(find(b.id), [...(out.get(find(b.id)) ?? []), b]);
  return [...out.values()];
}

function onSegment(p: V2, a: V2, b: V2): boolean {
  const d: V2 = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(d[0], d[1]);
  if (len < 1e-9) return false;
  const t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len;
  const off = Math.abs((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / len;
  return t > 1e-6 && t < len - 1e-6 && off <= ON_LINE_MM;
}

/** Into the bar from one of its ends. */
const into = (m: MemberResult, end: 0 | 1): Vec => (end === 0 ? m.x : scale(m.x, -1));

/**
 * Two boards meeting at an angle (not square, not straight on): the board running through gets its
 * end cut flush with the other board's outer edge, and is measured again.
 */
function flushCorners(results: MemberResult[], members: FrameMember[], warnings: string[], tr: Translator<"frame">): MemberResult[] {
  const out = new Map(results.map((r) => [r.id, r]));
  const ends = new Map<string, [string, 0 | 1][]>();
  for (const m of members) {
    if (!out.has(m.id)) continue;
    ends.set(m.a, [...(ends.get(m.a) ?? []), [m.id, 0]]);
    ends.set(m.b, [...(ends.get(m.b) ?? []), [m.id, 1]]);
  }
  for (const here of ends.values()) {
    if (here.length !== 2) continue;
    const [[r1, e1], [r2, e2]] = here.map(([id, e]) => [out.get(id)!, e] as const);
    if (dot(into(r1, e1), into(r2, e2)) < -STRAIGHT) continue;
    // The through board is the one the kernel ended square; the other butts into it. (Both square:
    // a right angle, which the kernel already cuts flush.)
    const square = (r: MemberResult, e: 0 | 1) => Math.abs(dot(r.planes[e].normal, r.x)) > 1 - 1e-9;
    const pair = square(r1, e1) && !square(r2, e2) ? [r1, e1, r2] as const : square(r2, e2) && !square(r1, e1) ? [r2, e2, r1] as const : null;
    if (!pair) continue;
    const [t, te, o] = pair;
    const node = te === 0 ? t.a : t.b;
    const away = scale(into(t, te), -1);
    // The other board's long face that looks away from the through board's body.
    const w2 = o.profile.w / 2, cu = o.anchor_uv[0];
    const faces: [Vec, number][] = [[o.u, w2 - cu], [scale(o.u, -1), w2 + cu]];
    const [f, dist] = dot(faces[0][0], away) >= dot(faces[1][0], away) ? faces[0] : faces[1];
    if (dot(f, away) < FLUSH_ACROSS) continue;
    const onAxis = add(o.a, scale(o.x, dot(sub(node, o.a), o.x)));
    const planes: [Plane, Plane] = [...t.planes];
    planes[te] = { point: add(onAxis, scale(f, dist)), normal: f };
    const next = remeasure({ ...t, planes });
    if (next.sp <= 0) warnings.push(tr("warn.usedUp", { bar: members.find((m) => m.id === t.id)?.name ?? t.id }));
    out.set(t.id, next);
  }
  return results.map((r) => out.get(r.id)!);
}

/** Long point, short point and end cuts from a flat board's end planes (as the kernel measures them). */
function remeasure(m: MemberResult): MemberResult {
  const o = outline(m);
  const along = (p: V2, q: V2) => (q[0] - p[0]) * m.x[0] + (q[1] - p[1]) * m.x[1];
  const [l1, l2] = [along(o[0], o[1]), along(o[3], o[2])];
  const ends = m.planes.map(({ normal: n }) => {
    const [nx, nu] = [dot(n, m.x), dot(n, m.u)];
    return { miter: rnd((Math.atan2(Math.abs(nu), Math.abs(nx)) * 180) / Math.PI), bevel: 0, normal: [rnd(nx, 3), rnd(nu, 3), 0] as Vec };
  }) as [EndCut, EndCut];
  return { ...m, lp: rnd(Math.max(l1, l2)), sp: rnd(Math.min(l1, l2)), ends };
}

/** Where a member's two long edges in the drawing meet its end planes. */
function outline(m: MemberResult): [V2, V2, V2, V2] {
  const w2 = m.profile.w / 2, cu = m.anchor_uv[0];
  const edge = (s: number): V2 => [m.a[0] + m.u[0] * (s - cu), m.a[1] + m.u[1] * (s - cu)];
  const cut = (e: V2, end: 0 | 1): V2 => {
    const { point, normal } = m.planes[end];
    const t = ((point[0] - e[0]) * normal[0] + (point[1] - e[1]) * normal[1]) / (m.x[0] * normal[0] + m.x[1] * normal[1]);
    return [e[0] + m.x[0] * t, e[1] + m.x[1] * t];
  };
  const [e1, e2] = [edge(-w2), edge(w2)];
  return [cut(e1, 0), cut(e1, 1), cut(e2, 1), cut(e2, 0)];
}

function inside(poly: V2[], p: V2): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
