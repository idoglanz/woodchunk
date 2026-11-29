"use client";

import { Download, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations as useMessages } from "use-intl";
import { LumberBars } from "@/components/diagrams/lumber";
import { SheetDiagram, cutText } from "@/components/diagrams/sheet";
import { usePlanWords } from "@/components/diagrams/words";
import { useProjectCtx } from "@/components/project/context";
import { PartDetail } from "@/components/project/part-detail";
import { useTranslations } from "@/components/project/translations";
import { Button, Spinner } from "@/components/ui/button";
import { AsmChip, Ltr, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { download } from "@/lib/api/client";
import { useEditor } from "@/lib/editor";
import { costText } from "@/lib/format";
import { dirOf, endsText, t, type Lang } from "@/lib/i18n";
import { dateLocale } from "@/lib/lang";
import { useCatalog, useItemMap, usePlan } from "@/lib/queries";
import { toast } from "@/lib/toast";
import { fmtMeters } from "@/lib/units";

export function ShopSheetView() {
  const { id, me } = useProjectCtx();
  const version = useEditor((s) => s.version);
  const content = useEditor((s) => s.content);
  const [lang, setLang] = useState<Lang>((me?.prefs.export_lang as Lang) ?? "en");
  const tr = useTranslations(id, version, lang);
  const m = useMessages("plan");
  const ex = usePlanWords(lang); // the sheet's own language
  const plan = usePlan(id, version, lang, true, tr.dataUpdatedAt);
  const catalog = useCatalog({});
  const items = useItemMap(catalog.data, content?.assemblies.flatMap((a) => a.parts.map((p) => p.item_id)) ?? []);
  // Bars from 3D frames have angled ends: show an Ends column only when there are any.
  const angled = !!content?.assemblies.some((a) => a.parts.some((pt) => pt.cuts.some((e) => e.miter || e.bevel)));
  const tx = (s: string) => (lang === "en" ? s : tr.data?.[s] ?? s);
  const p = plan.data;
  /** The part shown enlarged (a row or a piece of a diagram, clicked). */
  const [picked, setPicked] = useState<string | null>(null);
  const pickedAsm = picked ? content?.assemblies.find((a) => a.parts.some((x) => x.id === picked)) : undefined;
  // The enlarged part is for the screen: close it before printing so it doesn't print over the sheet.
  useEffect(() => {
    const close = () => flushSync(() => setPicked(null));
    window.addEventListener("beforeprint", close);
    return () => window.removeEventListener("beforeprint", close);
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Segmented label={m("sheetTab.language")} value={lang} onChange={setLang} options={[{ value: "en", label: "English" }, { value: "he", label: "עברית" }]} />
          {lang !== "en" && tr.isFetching ? <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-3"><Spinner className="h-3.5 w-3.5" />{m("buyTab.translating")}</span> : null}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" icon={<Download size={15} />}
            onClick={() => download(`/api/projects/${id}/export/cutlist.csv?lang=${lang}`, `${content?.name ?? "project"} cut list.csv`).catch((e) => toast.error(e.message))}>{m("sheetTab.cutListCsv")}</Button>
          <Button size="sm" variant="primary" icon={<Printer size={15} />} onClick={() => window.print()} disabled={!p}>{m("sheetTab.print")}</Button>
        </div>
      </div>

      {!p || !content ? <Skeleton className="h-[70vh] rounded-[16px]" /> : (
        <article dir={dirOf(lang)} lang={lang} className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 rounded-[16px] print:max-w-none bg-surface p-6 shadow-[var(--shadow-card)] sm:p-10 print:p-0 print:shadow-none dark:border dark:border-line print:border-0">
          <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
            <div className="flex flex-col gap-1">
              <p className="text-[12px] font-medium text-ink-3">{t(lang, "shopSheet")}</p>
              <h1 className="text-[28px] font-bold tracking-[-0.02em]"><bdi>{tx(content.name)}</bdi></h1>
            </div>
            <div className="tnum flex gap-6 text-[14px]">
              <div className="flex flex-col"><span className="text-ink-3">{t(lang, "parts")}</span><span className="font-semibold">{p.totals.parts}</span></div>
              <div className="flex flex-col"><span className="text-ink-3">{t(lang, "kerf")}</span><span className="font-semibold">{content.settings.kerf_sheet_mm} / {content.settings.kerf_lumber_mm} mm</span></div>
              <div className="flex flex-col"><span className="text-ink-3">{t(lang, "total")}</span><span className="font-semibold">{costText(p.totals.cost, p.currency, p.totals.unpriced_materials > 0, ex("noPrices"))}</span></div>
            </div>
          </header>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[19px] font-semibold">{t(lang, "parts")}</h2>
              <span className="no-print text-[12px] text-ink-3">{m("sheetTab.clickHint")}</span>
            </div>
            <table className="w-full border-collapse text-[14px] [&_td:not(:first-child)]:ps-3 [&_th:not(:first-child)]:ps-3">
              <thead>
                <tr className="text-start text-[12px] text-ink-3">
                  <th className="py-1.5 text-start font-medium">{t(lang, "label")}</th>
                  <th className="py-1.5 text-start font-medium">{t(lang, "part")}</th>
                  <th className="py-1.5 text-start font-medium">{t(lang, "material")}</th>
                  <th className="py-1.5 text-end font-medium">{t(lang, "qty")}</th>
                  <th className="py-1.5 text-end font-medium">{t(lang, "length")}</th>
                  <th className="py-1.5 text-end font-medium">{t(lang, "width")}</th>
                  {angled ? <th className="py-1.5 ps-4 text-start font-medium">{t(lang, "ends")}</th> : null}
                </tr>
              </thead>
              {content.assemblies.map((a) => (
                <tbody key={a.id} className="avoid-break">
                  <tr><td colSpan={angled ? 7 : 6} className="pb-1 pt-4 text-[13px] font-semibold"><span className="inline-flex items-center gap-2"><AsmChip letter={a.letter} />{tx(a.name)} ×{a.qty}</span></td></tr>
                  {a.parts.map((pt, i) => {
                    const it = pt.item_id ? items.get(pt.item_id) : undefined;
                    return (
                      <tr key={pt.id} onClick={() => setPicked(pt.id)} className="cursor-pointer border-t border-line hover:bg-surface-2/60 print:hover:bg-transparent">
                        <td className="py-1.5 font-semibold">
                          <button type="button" aria-label={m("sheetTab.showPart", { label: `${a.letter}${i + 1}` })} onClick={(e) => { e.stopPropagation(); setPicked(pt.id); }}
                            className="rounded font-semibold underline decoration-line-strong decoration-dotted underline-offset-4 print:no-underline">{a.letter}{i + 1}</button>
                        </td>
                        <td className="py-1.5"><bdi>{tx(pt.name) || "—"}</bdi></td>
                        <td className="py-1.5 text-ink-2"><bdi>{it ? (lang === "he" && it.name.he ? it.name.he : it.name.en) : "—"}</bdi></td>
                        <td className="tnum py-1.5 text-end">{pt.qty * a.qty}</td>
                        <td className="tnum py-1.5 text-end">{pt.length_mm}</td>
                        <td className="tnum py-1.5 text-end">{pt.width_mm ?? ""}</td>
                        {angled ? <td className="py-1.5 ps-4 text-[13px]">{endsText(lang, pt.cuts, pt.face_up)}{pt.short_mm != null && pt.short_mm !== pt.length_mm ? <span className="tnum text-ink-3"> · {t(lang, "shortPoint")} {pt.short_mm}</span> : null}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </section>

          {p.lumber.map((lp) => (
            <section key={lp.item_id} className="avoid-break flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[19px] font-semibold"><bdi>{lp.name}</bdi></h2>
                <span className="tnum text-[14px] text-ink-2">{t(lang, "buy")}: <Ltr>{lp.buy.map((b) => `${b.qty} × ${fmtMeters(b.length_mm)}`).join(" · ")}</Ltr></span>
              </div>
              <LumberBars plan={lp} lang={lang} onPick={setPicked} />
              <ol className="flex flex-col gap-1 text-[13px]">
                {lp.patterns.map((pat, i) => (
                  <li key={i} className="tnum flex gap-2">
                    <span className="w-24 shrink-0 font-semibold"><Ltr>{fmtMeters(pat.stock_length)} ×{pat.count}</Ltr></span>
                    <span className="text-ink-2">{pat.segments.map((s) => (s.kind === "part" ? `${s.label} ${Math.round(s.length)}` : s.kind === "offcut" ? `${t(lang, "offcut")} ${Math.round(s.length)} (${t(lang, "keep")})` : "")).filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ol>
            </section>
          ))}

          {p.sheets.map((sp) => sp.layouts.map((lay, i) => (
            <section key={`${sp.item_id}-${i}`} className="avoid-break flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[19px] font-semibold"><bdi>{sp.name}</bdi></h2>
                <span className="tnum text-[14px] text-ink-2">{t(lang, "sheet")} {i + 1}/{sp.layouts.length} · {lay.width} × {lay.length}</span>
              </div>
              <SheetDiagram layout={lay} hasGrain={sp.has_grain} lang={lang} />
              <ol className="grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
                {lay.cuts.map((c) => (
                  <li key={c.n} className="tnum flex gap-2"><span className="w-5 shrink-0 font-semibold">{c.n}.</span>{cutText(c, lang)}</li>
                ))}
              </ol>
            </section>
          )))}

          {p.hardware.length ? (
            <section className="avoid-break flex flex-col gap-2">
              <h2 className="text-[19px] font-semibold">{t(lang, "hardware")}</h2>
              <ul className="flex flex-col text-[14px]">
                {p.hardware.map((h) => (
                  <li key={h.key} className="tnum flex justify-between border-t border-line py-1.5"><span><bdi>{h.name}</bdi></span><span>{h.qty.toLocaleString()}</span></li>
                ))}
              </ul>
            </section>
          ) : null}
          {pickedAsm && picked ? <PartDetail a={pickedAsm} partId={picked} name={tx} items={items} content={content} lang={lang} onClose={() => setPicked(null)} /> : null}
          <footer className="text-[12px] text-ink-3">{t(lang, "printed")} {new Date().toLocaleDateString(dateLocale(lang))} · Woodchunk</footer>
        </article>
      )}
    </div>
  );
}
