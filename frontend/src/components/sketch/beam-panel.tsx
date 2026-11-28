"use client";

import { ArrowLeftRight } from "lucide-react";
import { useTranslations } from "use-intl";
import { ItemPicker } from "@/components/project/material-picker";
import { Button, IconButton } from "@/components/ui/button";
import { Ltr } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import type { CatalogItem } from "@/lib/api/client";
import { setBeams, type Beam, type BeamShape } from "@/lib/sketch/beams";
import type { Line, Sketch } from "@/lib/sketch/types";
import { fmtLength, type Units } from "@/lib/units";

type Side = "auto" | "center" | "side";

/**
 * The selected lines as beams: what they're cut from, which face shows, and which side of the line
 * the board sits. Settings apply to all of them; a line that isn't a beam yet becomes one.
 */
export function BeamPanel({ sk, lines, items, byId, shapes, units, editSketch }: {
  sk: Sketch; lines: string[]; items: CatalogItem[]; byId: Map<string, CatalogItem>; shapes: Map<string, BeamShape>; units: Units;
  editSketch: (fn: (d: Sketch) => void, key?: string) => void;
}) {
  const t = useTranslations("sketch.beam");
  const own = lines.map((id) => sk.shapes.find((s) => s.id === id) as Line);
  const beams = own.map((l) => l.beam).filter((b): b is Beam => !!b);
  const same = <K extends keyof Beam>(k: K): Beam[K] | null => (beams.length && beams.every((b) => b[k] === beams[0][k]) ? beams[0][k] : null);
  const item = same("item_id");
  const side = same("side");
  const set = (patch: Partial<Beam>) => editSketch((d) => setBeams(d, lines, patch));
  const one = lines.length === 1 ? shapes.get(lines[0]) : undefined;
  const unknown = items.length > 0 && beams.some((b) => !byId.has(b.item_id));

  /** Off the line to one side: start from where auto put it (left, for a centred one). */
  const toSide = () => editSketch((d) => {
    for (const id of lines) setBeams(d, [id], { side: shapes.get(id)?.side === "right" ? "right" : "left" });
  });
  const flip = () => editSketch((d) => {
    for (const l of own) if (l.beam) setBeams(d, [l.id], { side: l.beam.side === "left" ? "right" : "left" });
  });
  const shownSide: Side | null = side === "left" || side === "right" ? "side" : side;
  const end = (miter: number) => (miter ? `${miter}°` : t("square"));
  const m = (c: React.ReactNode) => <Ltr>{c}</Ltr>;

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-surface-2/60 p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[13px] font-semibold">{t("title")}</h3>
        {beams.length ? <Button size="sm" variant="ghost" className="-my-1 ms-auto" onClick={() => editSketch((d) => setBeams(d, lines, null))}>{t("remove")}</Button> : null}
      </div>
      <ItemPicker items={items} value={item} kinds={["lumber"]} ariaLabel={t("materialAria")} onChange={(id) => { if (id) set({ item_id: id }); }} />
      {!beams.length ? <p className="text-[13px] text-ink-2">{t("choose")}</p> : (
        <>
          {one ? <p className="tnum text-[13px] text-ink-2">{t.rich("size", { m, w: one.width, t: one.thickness })}</p> : null}
          <Row label={t("face")}>
            <Segmented size="sm" label={t("face")} value={same("face") ?? ("" as Beam["face"])} onChange={(v) => set({ face: v })}
              options={[{ value: "edge", label: t("edge") }, { value: "flat", label: t("flat") }]} />
          </Row>
          <Row label={t("side")}>
            <span className="flex items-center gap-1">
              <Segmented size="sm" label={t("side")} value={shownSide ?? ("" as Side)}
                onChange={(v) => (v === "side" ? toSide() : set({ side: v }))}
                options={[{ value: "auto", label: t("auto") }, { value: "center", label: t("center") }, { value: "side", label: t("oneSide") }]} />
              {shownSide === "side" ? <IconButton label={t("flip")} size="sm" onClick={flip}><ArrowLeftRight size={15} /></IconButton> : null}
            </span>
          </Row>
          {side === "auto" ? <p className="text-[12px] text-ink-3">{t("autoHint")}</p> : null}
          {one ? (
            <p className="tnum text-[13px]">
              {one.lp === one.sp ? t.rich("cutSquare", { m, lp: fmtLength(one.lp, units) }) : t.rich("cut", { m, lp: fmtLength(one.lp, units), sp: fmtLength(one.sp, units) })}
              <span className="text-ink-2"> · {t("ends", { a: end(one.ends[0].miter), b: end(one.ends[1].miter) })}</span>
            </p>
          ) : null}
          {unknown ? <p className="text-[12px] text-warn">{t("unknown")}</p> : null}
        </>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-ink-2">{label}</span>
      {children}
    </div>
  );
}
