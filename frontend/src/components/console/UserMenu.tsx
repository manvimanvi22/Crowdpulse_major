"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/console/icons";
import { AuthUser, logout } from "@/services/auth";

export function useOutside<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [onClose]);
  return ref;
}

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "U"
  );
}

/** Profile menu. `variant="card"` is the wide sidebar footer, `"avatar"` the compact header button. */
export function UserMenu({
  user,
  variant,
  collapsed = false,
}: {
  user: AuthUser;
  variant: "card" | "avatar";
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(() => setOpen(false));
  const roleLabel = user.role === "admin" ? "Administrator" : "Operator";

  const trigger =
    variant === "avatar" ? (
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Profile menu"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-soft text-xs font-semibold text-ink hover:border-accent"
      >
        {initials(user.full_name)}
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex w-full items-center gap-3 rounded-lg border border-line bg-soft/60 p-2 text-left hover:border-accent/60 ${collapsed ? "justify-center" : ""}`}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
          {initials(user.full_name)}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">{user.full_name}</span>
              <span className="block truncate text-xs text-mist">{roleLabel}</span>
            </span>
            <Icon name="chevron" size={14} className="text-mist" />
          </>
        )}
      </button>
    );

  return (
    <div ref={ref} className="relative">
      {trigger}
      {open && (
        <div
          role="menu"
          className={`menu-pop absolute z-40 w-64 p-1.5 ${variant === "card" ? "bottom-full left-0 mb-2" : "right-0 top-full mt-2"}`}
        >
          <div className="px-3 py-2.5">
            <div className="text-sm font-medium text-ink">{user.full_name}</div>
            <div className="text-xs text-mist">
              {roleLabel} · {user.organization}
            </div>
            <div className="mt-0.5 font-mono text-xs text-mist">@{user.username}</div>
          </div>
          <div className="my-1 border-t border-line" />
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-ink hover:bg-soft"
          >
            <Icon name="settings" size={15} /> Settings
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => logout()}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-[#ff3b30] hover:bg-[#fff1f0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ff3b30]/40"
          >
            <Icon name="logout" size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
