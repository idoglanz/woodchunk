"use client";

import { Check, Copy, Plug, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "use-intl";
import { create } from "zustand";
import { Button, IconButton } from "@/components/ui/button";
import { Card, Ltr } from "@/components/ui/misc";
import { Sheet, Tip } from "@/components/ui/overlay";
import { Segmented } from "@/components/ui/segmented";
import { API_URL } from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { toast } from "@/lib/toast";

// The MCP server has its own address in production; locally it is the API's /mcp.
export const MCP_URL = (process.env.NEXT_PUBLIC_MCP_URL || `${API_URL}/mcp`).replace(/\/$/, "");

const TIP_KEY = "woodchunk.assistantTip.hidden";

/** One "Connect an AI assistant" sheet for the whole app: the header chip, the home tip and the AI
 * panel all open it. AppShell renders it once. */
export const useAssistantSheet = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

type App = "claude" | "chatgpt" | "cursor" | "claudeCode";

/** How to add Woodchunk's MCP server to an assistant: the address, steps per app, then what to ask. */
export function ConnectAssistant({ inSettings = false }: { inSettings?: boolean }) {
  const t = useTranslations("assistant");
  const [app, setApp] = useState<App>("claude");
  const cursorJson = JSON.stringify({ mcpServers: { woodchunk: { url: MCP_URL } } }, null, 2);
  const steps: Record<App, string> = {
    claude: t("claudeSteps"), chatgpt: t("chatgptSteps"), cursor: t("cursorSteps"), claudeCode: t("claudeCodeSteps"),
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[14px] text-ink-2">{t("intro")}</p>
      <CopyField label={t("address")} value={MCP_URL} />
      <div className="flex flex-col gap-3">
        <Segmented label={t("pickApp")} size="sm" value={app} onChange={setApp} className="max-w-full self-start overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap"
          options={[{ value: "claude", label: "Claude" }, { value: "chatgpt", label: "ChatGPT" },
            { value: "cursor", label: "Cursor" }, { value: "claudeCode", label: "Claude Code" }]} />
        <p className="text-[14px]">{steps[app]}</p>
        {app === "cursor" ? <CopyField label={t("cursorConfig")} value={cursorJson} block /> : null}
        {app === "claudeCode" ? <CopyField label={t("claudeCodeCommand")} value={`claude mcp add --transport http woodchunk ${MCP_URL}`} block /> : null}
        <p className="text-[14px] text-ink-2">{t("signIn")}</p>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold text-ink-2">{t("ideasTitle")}</h3>
        <ul className="flex flex-col gap-1.5">
          {(["idea1", "idea2", "idea3", "idea4"] as const).map((k) => (
            <li key={k} dir="auto" className="rounded-xl bg-surface-2 px-3 py-2 text-[14px]">{t(k)}</li>
          ))}
        </ul>
      </div>
      {inSettings ? null : <p className="text-[13px] text-ink-3"><Link href="/settings#assistant" className="hover:text-ink" onClick={() => useAssistantSheet.getState().setOpen(false)}>{t("settingsLink")}</Link></p>}
    </div>
  );
}

/** A value to paste somewhere else (an address, a command, a config file), with a copy button. */
function CopyField({ label, value, block }: { label: string; value: string; block?: boolean }) {
  const t = useTranslations("assistant");
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(value)
    .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })
    .catch(() => toast.error(t("copyFailed")));
  return (
    <div className={cn("flex gap-2", block ? "items-start" : "flex-wrap items-center")}>
      {block ? (
        <pre aria-label={label} dir="ltr" className="min-w-0 flex-1 select-all whitespace-pre-wrap break-all rounded-[10px] bg-surface-2 px-3 py-2 text-start font-mono text-[12px]">{value}</pre>
      ) : (
        <code aria-label={label} className="min-w-0 flex-1 select-all truncate rounded-[10px] bg-surface-2 px-3 py-2 text-[13px]"><Ltr>{value}</Ltr></code>
      )}
      <Button size="sm" variant="ghost" icon={copied ? <Check size={15} /> : <Copy size={15} />} onClick={copy}>{copied ? t("copied") : t("copy")}</Button>
    </div>
  );
}

/** The chip in the header, next to the account menu. */
export function AssistantChip() {
  const t = useTranslations("assistant");
  const setOpen = useAssistantSheet((s) => s.setOpen);
  return (
    <Tip content={t("chipTip")}>
      <button type="button" aria-label={t("chipLabel")} onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-[12px] font-semibold text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink">
        <Plug size={14} strokeWidth={2.2} />
        <span lang="en">{t("chip")}</span>
      </button>
    </Tip>
  );
}

/** The sheet itself. */
export function AssistantSheet() {
  const t = useTranslations("assistant");
  const { open, setOpen } = useAssistantSheet();
  return (
    <Sheet open={open} onOpenChange={setOpen} title={t("title")}>
      <ConnectAssistant />
    </Sheet>
  );
}

function tipHidden(): boolean {
  try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return false; }
}

/** A one-time tip on the projects page, until it's dismissed. */
export function AssistantTip() {
  const t = useTranslations("assistant");
  const setOpen = useAssistantSheet((s) => s.setOpen);
  const [hidden, setHidden] = useState(tipHidden);
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try { localStorage.setItem(TIP_KEY, "1"); } catch {}
  };
  return (
    <Card className="relative flex flex-col gap-3 p-4 pe-12 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-ink"><Sparkles size={17} /></div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-[15px] font-semibold">{t("tipTitle")}</p>
          <p className="text-[14px] text-ink-2">{t("tipText")}</p>
        </div>
      </div>
      <Button size="sm" className="shrink-0 self-start max-sm:ms-12 sm:self-auto" onClick={() => setOpen(true)}>{t("tipShow")}</Button>
      <IconButton label={t("tipDismiss")} size="sm" variant="plain" className="absolute end-2 top-2 sm:top-1/2 sm:-translate-y-1/2" onClick={hide}><X size={16} /></IconButton>
    </Card>
  );
}
