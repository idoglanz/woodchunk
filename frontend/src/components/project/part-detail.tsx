"use client";

import { Sheet } from "@/components/ui/overlay";
import type { Assembly, CatalogItem, ProjectContent } from "@/lib/api/client";
import { sectionOf } from "@/lib/frame/parts";
import { endsText, t, type Lang } from "@/lib/i18n";
import { faceWidth, partShape, type PartShape } from "@/lib/part-shape";

const mm = (v: number) => String(Math.round(v * 10) / 10);
/** Values without Hebrew words (sizes, "14° / 38°") read left to right, so a degree sign stays after its number. */
const HEBREW = /[\u0590-\u05ff]/;

/**
 * One part of the shop sheet, enlarged: drawn to scale on the face its ends are cut on, with its long
 * and short point, width and end angles. Words are in the sheet's language.
 */
export function PartDetail({ a, partId, name, items, content, lang, onClose }: {
  a: Assembly; partId: string; /** The part's name in the sheet's language. */ name: (s: string) => string; items: Map<string, CatalogItem>; content: ProjectContent; lang: Lang; onClose: () => void;
}) {
  const i = a.parts.findIndex((p) => p.id === partId);
  const pt = a.parts[i];
  if (!pt) return null;
  const item = pt.item_id ? items.get(pt.item_id) : undefined;
  const itemName = item ? (lang === "he" && item.name.he ? item.name.he : item.name.en) : "—";
  const w = faceWidth(pt, item, content);
  const sec = item ? sectionOf(item) : null;
  const miters: [number, number] = [pt.cuts[0]?.miter ?? 0, pt.cuts[1]?.miter ?? 0];
  const shape = w && pt.length_mm > 0 ? partShape(pt.length_mm, pt.short_mm, w, miters) : null;
  const angled = pt.cuts.some((e) => e.miter || e.bevel);
  const facts: [string, string][] = [
    [angled ? t(lang, "longPoint") : t(lang, "length"), `${mm(pt.length_mm)} mm`],
    ...(pt.short_mm != null && Math.abs(pt.short_mm - pt.length_mm) > 0.05 ? [[t(lang, "shortPointLabel"), `${mm(pt.short_mm)} mm`] as [string, string]] : []),
    ...(w ? [[t(lang, "width"), `${mm(w)} mm`] as [string, string]] : []),
    ...(sec && item?.kind === "lumber" ? [[t(lang, "section"), `${mm(sec.w)} × ${mm(sec.h)} mm`] as [string, string]] : []),
    ...(angled ? [[t(lang, "ends"), endsText(lang, pt.cuts, pt.face_up)] as [string, string]] : []),
    [t(lang, "qty"), String(pt.qty * a.qty)],
  ];

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }} title={`${a.letter}${i + 1} · ${name(pt.name) || t(lang, "part")}`} description={itemName} wide>
      <div dir={lang === "he" ? "rtl" : "ltr"} lang={lang} className="flex flex-col gap-5 pb-2">
        {shape ? <PartDrawing s={shape} miters={miters} lang={lang} steel={item?.material === "steel"} /> : null}
        {shape && (miters[0] || miters[1]) ? <p className="-mt-2 text-[13px] text-ink-2">{t(lang, "angleNote")}</p> : null}
        <dl className="tnum grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[14px]">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-2">{k}</dt>
              <dd className="font-semibold"><bdi dir={HEBREW.test(v) ? undefined : "ltr"}>{v}</bdi></dd>
            </div>
          ))}
        </dl>
      </div>
    </Sheet>
  );
}

/**
 * The part to scale. A long one is drawn broken: both ends at true scale (so the angles are true)
 * with a break between them, and its full lengths dimensioned across.
 */
function PartDrawing({ s, miters, lang, steel }: { s: PartShape; miters: [number, number]; lang: Lang; steel: boolean }) {
  const { lp, sp, w, x0, x1 } = s;
  const minX = Math.min(0, x0), maxX = Math.max(lp, x1);
  const span = maxX - minX;
  const keep = Math.max(3 * w, Math.abs(x0) + Math.abs(lp - x1) + 1.5 * w);
  const broken = span > 2 * keep + 2 * w;
  const gap = broken ? 1.4 * w : 0;
  const [cutL, cutR] = [minX + keep, maxX - keep];
  const dx = (x: number) => (!broken || x <= cutL ? x - minX : x - cutR + keep + gap);
  const width = broken ? 2 * keep + gap : span;
  const u = Math.max(width, w * 2.5) / 26; // the size of a label, in drawing units
  const pieces = broken ? [clipX(s.outline, cutL, -1), clipX(s.outline, cutR, 1)] : [s.outline];
  const cuts = broken ? [cutL, cutR] : [];
  const showSp = Math.abs(sp - lp) > 0.05;
  const spDim = showSp && s.spDrawn; // a compound cut's short point is on a corner edge: it's in the list, not drawn
  const words = lang === "he" ? "rtl" : "ltr";
  const label = { fontSize: 0.8 * u, fill: "var(--ink-2)", paintOrder: "stroke" as const, stroke: "var(--surface)", strokeWidth: 0.25 * u };
  const vb = [-5 * u, -3.8 * u, width + 6.5 * u, w + (spDim ? 7.4 : 5) * u];
  const zig = (X: number) => {
    const n = 4, a = 0.12 * w;
    return `M${X},${-0.15 * w}` + Array.from({ length: n }, (_, k) => `L${X + (k % 2 ? -a : a)},${(-0.15 + ((k + 0.5) * 1.3) / n) * w}`).join("") + `L${X},${1.15 * w}`;
  };

  return (
    <svg viewBox={vb.join(" ")} className="w-full" style={{ maxHeight: "46vh" }} role="img" direction="ltr"
      aria-label={`${mm(lp)}${showSp ? ` / ${mm(sp)}` : ""} × ${mm(w)} mm`}>
      {pieces.map((poly, k) => (
        <g key={k}>
          <polygon points={poly.map(([x, y]) => `${dx(x)},${y}`).join(" ")} fill={steel ? "var(--steel-3d)" : "var(--wood-3d)"} />
          {/* Outline, leaving open where the drawing is broken. */}
          <path d={poly.map((p, j) => {
            const q = poly[(j + 1) % poly.length];
            const onCut = cuts.some((c) => Math.abs(p[0] - c) < 1e-6 && Math.abs(q[0] - c) < 1e-6);
            return onCut ? "" : `M${dx(p[0])},${p[1]}L${dx(q[0])},${q[1]}`;
          }).join("")} stroke="var(--ink)" strokeWidth={0.07 * u} fill="none" strokeLinejoin="round" />
        </g>
      ))}
      {cuts.map((c, k) => <path key={k} d={zig(dx(c) + (k ? -0.15 : 0.15) * w)} stroke="var(--ink-3)" strokeWidth={0.06 * u} fill="none" />)}

      {/* End angles, off square: a wedge from the dashed square line to the cut, labelled beside it. */}
      {[0, 1].map((e) => {
        if (!miters[e]) return null;
        const X = dx(e ? lp : 0), bx = dx(e ? x1 : x0);
        const lean = bx >= X ? 1 : -1, inner = e ? -1 : 1;
        const a = (Math.min(miters[e], 89) * Math.PI) / 180;
        const r = Math.min(0.6 * w, 2.6 * u);
        const [ax, ay] = [X + lean * r * Math.sin(a), r * Math.cos(a)];
        const sweep = lean > 0 ? 0 : 1;
        const lx = X + inner * (Math.max(0, lean * inner) * r * Math.sin(a) + 0.45 * u);
        const ly = Math.min(0.62 * w, 0.72 * r * Math.cos(a)) + 0.4 * u;
        return (
          <g key={e}>
            <path d={`M${X},${-0.5 * u}V${w}`} stroke="var(--ink-3)" strokeWidth={0.05 * u} strokeDasharray={`${0.3 * u} ${0.2 * u}`} />
            <path d={`M${X},0L${X},${r}A${r},${r} 0 0 ${sweep} ${ax},${ay}Z`} fill="var(--info)" fillOpacity={0.18} stroke="none" />
            <path d={`M${X},${r}A${r},${r} 0 0 ${sweep} ${ax},${ay}`} stroke="var(--info)" strokeWidth={0.1 * u} fill="none" />
            <text x={lx} y={ly} textAnchor={inner > 0 ? "start" : "end"} style={{ ...label, fontSize: 1.15 * u, fill: "var(--info)", fontWeight: 700 }}>{miters[e]}°</text>
          </g>
        );
      })}

      {/* Long point above, short point below, width at the side. */}
      <Dim x1={dx(0)} x2={dx(lp)} y={-2.4 * u} u={u} />
      <text x={(dx(0) + dx(lp)) / 2} y={-2.75 * u} textAnchor="middle" direction={words} style={{ ...label, fill: "var(--ink)", fontWeight: 600 }}>
        {showSp ? `${t(lang, "longPoint")} ${mm(lp)}` : mm(lp)}
      </text>
      {spDim ? <>
        <Dim x1={dx(x0)} x2={dx(x1)} y={w + 1.6 * u} u={u} />
        <text x={(dx(x0) + dx(x1)) / 2} y={w + 2.85 * u} textAnchor="middle" direction={words} style={label}>{`${t(lang, "shortPointLabel")} ${mm(sp)}`}</text>
      </> : null}
      <path d={`M${dx(minX) - 2.2 * u},0V${w}M${dx(minX) - 2.5 * u},0h${0.6 * u}M${dx(minX) - 2.5 * u},${w}h${0.6 * u}`} stroke="var(--ink-2)" strokeWidth={0.05 * u} />
      <text x={dx(minX) - 2.6 * u} y={w / 2 + 0.28 * u} textAnchor="end" style={label}>{mm(w)}</text>
    </svg>
  );
}

/** A dimension line with end ticks. */
function Dim({ x1, x2, y, u }: { x1: number; x2: number; y: number; u: number }) {
  return <path d={`M${x1},${y}H${x2}M${x1},${y - 0.3 * u}v${0.6 * u}M${x2},${y - 0.3 * u}v${0.6 * u}`} stroke="var(--ink-2)" strokeWidth={0.05 * u} />;
}

/** The part of a polygon on one side of a vertical line (side −1: left of it, +1: right). */
function clipX(poly: [number, number][], c: number, side: 1 | -1): [number, number][] {
  const inside = (p: [number, number]) => (p[0] - c) * side >= 0;
  const out: [number, number][] = [];
  poly.forEach((p, j) => {
    const q = poly[(j + 1) % poly.length];
    if (inside(p)) out.push(p);
    if (inside(p) !== inside(q)) {
      const k = (c - p[0]) / (q[0] - p[0]);
      out.push([c, p[1] + k * (q[1] - p[1])]);
    }
  });
  return out;
}
