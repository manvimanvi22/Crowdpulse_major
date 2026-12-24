"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/console/icons";
import { useConsole } from "@/components/console/ConsoleProvider";
import { ALL_ITEMS } from "@/components/console/nav";
import { BAND_NAME, bandOfScore } from "@/components/console/ui";

const KEYWORDS: Record<string, string> = {
  "/": "home dashboard",
  "/detection": "proof counts boxes heatmap people",
  "/twin": "zones map venue density",
  "/risk": "alerts decisions score",
  "/upload": "video clip analyse analyze",
  "/cameras": "cctv stream rtsp live",
  "/simulation": "simulate exits closure weather",
  "/analytics": "hotspots trends charts",
  "/reports": "report incident download",
  "/settings": "account preferences profile",
};

type Entry = { group: "Pages" | "Zones"; key: string; title: string; hint: string; icon: string; href: string; text: string };

/** Cmd/Ctrl+K search box that jumps to any page or zone. It only navigates; it never changes data. */
export function CommandSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { snap } = useConsole();
  const [q, setQ] = useState("");
  const [cur, setCur] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const entries = useMemo<Entry[]>(() => {
    const pages: Entry[] = ALL_ITEMS.map((n) => ({
      group: "Pages", key: n.href, title: n.label, hint: n.description, icon: n.icon, href: n.href,
      text: `${n.label} ${KEYWORDS[n.href] || ""}`.toLowerCase(),
    }));
    const zones: Entry[] = (snap?.zones || []).map((z) => {
      const monitored = z.risk.band !== "unmonitored";
      const band = bandOfScore(z.risk.dcrs);
      return {
        group: "Zones", key: `z-${z.zone.code}`, title: z.zone.name || `Zone ${z.zone.code}`,
        hint: monitored ? `Zone ${z.zone.code}, risk ${z.risk.dcrs.toFixed(0)}, ${BAND_NAME[band] || band}` : `Zone ${z.zone.code}, no live score`,
        icon: "pin", href: "/twin",
        text: `zone ${z.zone.code} ${z.zone.name} twin map`.toLowerCase(),
      };
    });
    return [...pages, ...zones];
  }, [snap]);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((e) => words.every((w) => e.text.split(/[^a-z0-9]+/).some((t) => t.startsWith(w))));
  }, [entries, q]);

  useEffect(() => {
    if (open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      setQ("");
      setCur(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    } else if (returnTo.current) {
      returnTo.current.focus?.();
      returnTo.current = null;
    }
  }, [open]);

  useEffect(() => setCur(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const pick = (e?: Entry) => {
    if (!e) return;
    onClose();
    router.push(e.href);
  };

  if (!open) return null;

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === "Escape") { ev.preventDefault(); onClose(); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); if (shown.length) setCur((c) => (c + 1) % shown.length); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); if (shown.length) setCur((c) => (c - 1 + shown.length) % shown.length); }
    else if (ev.key === "Enter") { ev.preventDefault(); pick(shown[cur]); }
  };

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-3 pt-[12vh]" onKeyDown={onKey}>
      <button type="button" aria-label="Close search" tabIndex={-1} className="absolute inset-0 bg-black/35" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Search pages and zones"
        className="relative w-full max-w-[520px] overflow-hidden rounded-[22px] bg-white"
        style={{ boxShadow: "0 24px 48px -20px rgba(11,65,74,.55)", animation: "cp-cmd-in .18s cubic-bezier(.2,.8,.2,1)" }}
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
          <Icon name="search" size={18} className="text-mist" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search pages and zones"
            aria-label="Search pages and zones"
            role="combobox"
            aria-expanded="true"
            aria-controls="cp-cmd-list"
            autoComplete="off"
            className="h-7 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-mist"
          />
        </div>
        <div ref={listRef} id="cp-cmd-list" role="listbox" className="max-h-[320px] overflow-y-auto p-2">
          {shown.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-mist">Nothing matches that. Try a page name or a zone letter.</p>
          )}
          {shown.map((e, i) => {
            const head = e.group !== lastGroup ? e.group : null;
            lastGroup = e.group;
            return (
              <div key={e.key}>
                {head && <div className="px-3 pb-1 pt-2 text-[11px] font-semibold text-mist">{head}</div>}
                <div
                  role="option"
                  aria-selected={i === cur}
                  onMouseEnter={() => setCur(i)}
                  onClick={() => pick(e)}
                  className={clsx("flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-ink", i === cur && "bg-[#eef5f5]")}
                >
                  <span className={clsx("grid h-7 w-7 shrink-0 place-items-center rounded-full", i === cur ? "bg-[#0b414a] text-white" : "bg-soft text-accent")}>
                    <Icon name={e.icon} size={15} />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
                  <span className="hidden max-w-[55%] truncate text-xs text-mist sm:block">{e.hint}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex gap-4 border-t border-line px-4 py-2.5 text-[11px] text-mist">
          <span>Up and Down to move</span><span>Enter to open</span><span>Esc to close</span>
        </div>
      </div>
      <style>{"@keyframes cp-cmd-in{from{opacity:0;transform:translateY(-8px) scale(.98)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){[role=dialog]{animation:none!important}}"}</style>
    </div>
  );
}
