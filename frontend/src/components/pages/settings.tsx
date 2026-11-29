"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { CuttingSettingsForm } from "@/components/project/cutting-settings";
import { Page } from "@/components/shell/app-shell";
import { Field, TextInput } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Card, Ltr, PageTitle, Skeleton } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { API_URL, type Prefs } from "@/lib/api/client";

// The MCP server has its own address in production; locally it is the API's /mcp.
const MCP_URL = (process.env.NEXT_PUBLIC_MCP_URL || `${API_URL}/mcp`).replace(/\/$/, "");
import { useMe, useSetLang, useUpdateMe } from "@/lib/queries";
import { applyTheme, type Theme } from "@/lib/theme";
import { toast } from "@/lib/toast";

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

/** The MCP server's address, for adding Woodchunk to an AI assistant as a connector. */
function AssistantCard() {
  const t = useTranslations("settings");
  const [copied, setCopied] = useState(false);
  const url = MCP_URL;
  const copy = () => navigator.clipboard.writeText(url)
    .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })
    .catch(() => toast.error(t("copyFailed")));
  return (
    <Card className="flex flex-col gap-3 p-6">
      <h2 className="text-[17px] font-semibold">{t("assistantTitle")}</h2>
      <p className="text-[14px] text-ink-2">{t("assistantHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code aria-label={t("assistantUrl")} className="min-w-0 flex-1 select-all truncate rounded-[10px] bg-surface-2 px-3 py-2 text-[13px]"><Ltr>{url}</Ltr></code>
        <Button size="sm" variant="ghost" icon={copied ? <Check size={15} /> : <Copy size={15} />} onClick={copy}>{copied ? t("copied") : t("copy")}</Button>
      </div>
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
