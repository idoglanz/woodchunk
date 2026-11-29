"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "use-intl";
import { CuttingSettingsForm } from "@/components/project/cutting-settings";
import { Page } from "@/components/shell/app-shell";
import { ConnectAssistant } from "@/components/shell/connect-assistant";
import { Field, TextInput } from "@/components/ui/field";
import { Card, PageTitle, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { type Prefs } from "@/lib/api/client";
import { useMe, useSetLang, useUpdateMe } from "@/lib/queries";
import { applyTheme, type Theme } from "@/lib/theme";

export function SettingsPage() {
  const me = useMe();
  const update = useUpdateMe();
  const setLang = useSetLang();
  const t = useTranslations("settings");
  if (!me.data) return <Page><Skeleton className="h-96 rounded-[16px]" /></Page>;
  const prefs = me.data.prefs;
  const save = (patch: Partial<Prefs>, name?: string) => update.mutate({ name: name ?? null, prefs: { ...prefs, ...patch } });

  return (
    <Page>
      <div className="flex max-w-[720px] flex-col gap-6">
        <PageTitle title={t("title")} subtitle={t("subtitle")} />
        <Card className="flex flex-col gap-5 p-6">
          <Field label={t("name")} htmlFor="uname">
            <TextInput id="uname" defaultValue={me.data.name} onBlur={(e) => e.target.value.trim() !== me.data!.name && save({}, e.target.value.trim())} />
          </Field>
          <Row label={t("language")}>
            <Segmented label={t("language")} value={prefs.lang} onChange={setLang} options={LANGS} />
          </Row>
          <Row label={t("appearance")}>
            <Segmented label={t("appearance")} value={prefs.theme} onChange={(v) => { applyTheme(v as Theme); save({ theme: v }); }}
              options={[{ value: "system", label: t("automatic") }, { value: "light", label: t("light") }, { value: "dark", label: t("dark") }]} />
          </Row>
          <Row label={t("lengthsIn")}>
            <Segmented label={t("units")} value={prefs.units} onChange={(v) => save({ units: v })} options={[{ value: "mm", label: t("millimetres") }, { value: "cm", label: t("centimetres") }]} />
          </Row>
          <Row label={t("exports")}>
            <Segmented label={t("exportLanguage")} value={prefs.export_lang} onChange={(v) => save({ export_lang: v })} options={LANGS} />
          </Row>
        </Card>
        <Card className="flex flex-col gap-2 p-6">
          <h2 className="text-[17px] font-semibold">{t("cuttingTitle")}</h2>
          <p className="mb-3 text-[14px] text-ink-2">{t("cuttingHint")}</p>
          <CuttingSettingsForm value={prefs.cutting} units={prefs.units}
            onChange={(fn) => { const c = structuredClone(prefs.cutting); fn(c); save({ cutting: c }); }} />
        </Card>
        <AssistantCard />
      </div>
    </Page>
  );
}

// Each language is named in its own script, whichever language the page is in.
const LANGS = [{ value: "en" as const, label: "English" }, { value: "he" as const, label: "עברית" }];

/** How to add Woodchunk to an AI assistant (the header's MCP chip opens the same guide). */
function AssistantCard() {
  const t = useTranslations("assistant");
  const ref = useRef<HTMLHeadingElement>(null);
  // The page renders after sign-in, too late for the browser to follow /settings#assistant itself.
  useEffect(() => {
    if (window.location.hash === "#assistant") ref.current?.scrollIntoView({ block: "start" });
  }, []);
  return (
    <Card className="flex flex-col gap-3 p-6">
      <h2 id="assistant" ref={ref} className="scroll-mt-20 text-[17px] font-semibold">{t("title")}</h2>
      <ConnectAssistant inSettings />
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-[15px]">{label}</span>
      {children}
    </div>
  );
}
