"use client";

import { FormEvent, useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { Section } from "@/components/console/ui";
import { getApiBase, updateProfile, updateVenue, Venue, VenueUpdate } from "@/services/api";
import { logout } from "@/services/auth";

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "UTC"];

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3 text-sm">
      <dt className="text-mist">{k}</dt>
      <dd className="truncate text-right text-ink">{v}</dd>
    </div>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block min-w-0 ${className || ""}`}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

type Status = { ok: boolean; text: string } | null;

/** Save and undo buttons with the result of the last save. */
function SaveBar({ dirty, saving, status, onReset }: { dirty: boolean; saving: boolean; status: Status; onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
      <button type="submit" className="btn-primary" disabled={!dirty || saving}>
        {saving ? "Saving…" : "Save changes"}
      </button>
      {dirty && (
        <button type="button" className="btn-ghost" onClick={onReset} disabled={saving}>
          Undo
        </button>
      )}
      <p role="status" className={`text-sm ${status && !status.ok ? "text-signal-red" : "text-mist"}`}>
        {status?.text}
      </p>
    </div>
  );
}

/**
 * Holds unsaved edits separately from the live value, so the console's
 * regular refresh never overwrites what is being typed.
 */
function useDraft<T>(current: T, save: (value: T) => Promise<void>) {
  const [draft, setDraft] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  return {
    value: draft ?? current,
    dirty: draft !== null,
    saving,
    status,
    change: (next: T) => {
      setDraft(next);
      setStatus(null);
    },
    reset: () => {
      setDraft(null);
      setStatus(null);
    },
    submit: async (e: FormEvent) => {
      e.preventDefault();
      if (draft === null) return;
      setSaving(true);
      try {
        await save(draft);
        setDraft(null);
        setStatus({ ok: true, text: "Saved." });
      } catch (err) {
        setStatus({ ok: false, text: err instanceof Error ? err.message : "Could not save." });
      } finally {
        setSaving(false);
      }
    },
  };
}

function ProfileForm() {
  const { user, onProfileSaved } = useConsole();
  const f = useDraft(
    { full_name: user.full_name, organization: user.organization, unit: user.unit },
    async (v) => onProfileSaved(await updateProfile(v)),
  );

  const input = (key: keyof typeof f.value, label: string) => (
    <Field label={label}>
      <input className="field w-full" required minLength={2} maxLength={key === "unit" ? 120 : 200} value={f.value[key]} onChange={(e) => f.change({ ...f.value, [key]: e.target.value })} />
    </Field>
  );

  return (
    <Section title="Profile" hint="Your account in this console">
      <form onSubmit={f.submit} className="space-y-4">
        {input("full_name", "Name")}
        {input("organization", "Organisation")}
        {input("unit", "Unit")}
        <dl className="divide-y divide-line">
          <Row k="Username" v={<span className="font-mono">@{user.username}</span>} />
          <Row k="Role" v={user.role === "admin" ? "Administrator" : "Operator"} />
        </dl>
        <SaveBar dirty={f.dirty} saving={f.saving} status={f.status} onReset={f.reset} />
      </form>
    </Section>
  );
}

// Number inputs are kept as text while typing so they can be cleared and retyped.
type VenueDraft = Omit<VenueUpdate, "zones" | "cameras"> & {
  zones: Array<{ id: string; code: string; name: string; area_m2: string; capacity: string }>;
  cameras: Array<{ id: string; code: string; is_active: boolean }>;
};

function toDraft(venue: Venue): VenueDraft {
  return {
    name: venue.name,
    location: venue.location || "",
    timezone: venue.timezone,
    zones: venue.zones.map((z) => ({ id: z.id, code: z.code, name: z.name, area_m2: String(z.area_m2), capacity: String(z.capacity) })),
    cameras: venue.cameras.map((c) => ({ id: c.id, code: c.code, is_active: c.is_active })),
  };
}

function VenueForm({ venue }: { venue: Venue }) {
  const { user, onVenueSaved } = useConsole();
  const canEdit = user.role === "admin";
  const f = useDraft(toDraft(venue), async (v) => {
    onVenueSaved(
      await updateVenue({
        name: v.name,
        location: v.location,
        timezone: v.timezone,
        zones: v.zones.map((z) => ({ id: z.id, name: z.name, area_m2: Number(z.area_m2), capacity: Number(z.capacity) })),
        cameras: v.cameras.map((c) => ({ id: c.id, is_active: c.is_active })),
      }),
    );
  });
  const v = f.value;
  const setZone = (i: number, patch: Partial<VenueDraft["zones"][number]>) =>
    f.change({ ...v, zones: v.zones.map((z, j) => (i === j ? { ...z, ...patch } : z)) });

  return (
    <Section title="Venue" hint={canEdit ? "Changes apply to everyone using this console" : "Sign in as an administrator to change these"}>
      <form onSubmit={f.submit}>
        <fieldset disabled={!canEdit || f.saving} className="min-w-0 space-y-6 disabled:opacity-70">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Venue name">
              <input className="field w-full" required maxLength={200} value={v.name} onChange={(e) => f.change({ ...v, name: e.target.value })} />
            </Field>
            <Field label="Location">
              <input className="field w-full" maxLength={200} placeholder="For example, Gachibowli, Hyderabad" value={v.location} onChange={(e) => f.change({ ...v, location: e.target.value })} />
            </Field>
            <Field label="Timezone">
              <select className="field w-full" value={v.timezone} onChange={(e) => f.change({ ...v, timezone: e.target.value })}>
                {Array.from(new Set([v.timezone, ...TIMEZONES])).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="space-y-3">
            <h3 className="font-semibold text-ink">Zones</h3>
            {v.zones.map((z, i) => (
              <div key={z.id} className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_8rem_8rem]">
                <Field label={`Zone ${z.code} name`} className="col-span-2 sm:col-span-1">
                  <input className="field w-full" required maxLength={120} value={z.name} onChange={(e) => setZone(i, { name: e.target.value })} />
                </Field>
                <Field label="Area (m²)">
                  <input className="field w-full" type="number" required min={1} step="any" value={z.area_m2} onChange={(e) => setZone(i, { area_m2: e.target.value })} />
                </Field>
                <Field label="Capacity">
                  <input className="field w-full" type="number" required min={1} step={1} value={z.capacity} onChange={(e) => setZone(i, { capacity: e.target.value })} />
                </Field>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-ink">Cameras</h3>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {v.cameras.map((c, i) => (
                <label key={c.id} className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[rgb(var(--c-accent))]"
                    checked={c.is_active}
                    onChange={(e) => f.change({ ...v, cameras: v.cameras.map((x, j) => (i === j ? { ...x, is_active: e.target.checked } : x)) })}
                  />
                  {c.code} active
                </label>
              ))}
            </div>
          </div>

          {canEdit && <SaveBar dirty={f.dirty} saving={f.saving} status={f.status} onReset={f.reset} />}
        </fieldset>
      </form>
    </Section>
  );
}

export default function SettingsPage() {
  const { venue, health } = useConsole();
  return (
    <div className="mx-auto grid max-w-6xl items-start gap-5 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-7">
        {venue ? (
          <VenueForm venue={venue} />
        ) : (
          <Section title="Venue">
            <p className="text-sm text-mist">Waiting for the backend…</p>
          </Section>
        )}
      </div>
      <div className="min-w-0 space-y-5 lg:col-span-5">
        <ProfileForm />
        <Section title="System">
          <dl className="divide-y divide-line">
            <Row k="API" v={<span className="font-mono text-xs">{getApiBase()}</span>} />
            <Row k="Backend status" v={health?.status || "unreachable"} />
            <Row k="Version" v={<span className="font-mono">{health?.version || "—"}</span>} />
          </dl>
        </Section>
        <Section title="Session">
          <div>
            <div className="overflow-hidden rounded-2xl border border-line bg-white">
              <button
                type="button"
                onClick={() => logout()}
                className="w-full px-4 py-3.5 text-center text-[15px] font-medium text-[#ff3b30] transition-colors hover:bg-soft/60 active:bg-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ff3b30]/40"
              >
                Sign out
              </button>
            </div>
            <p className="mx-1.5 mt-2 text-xs text-mist">Sign out of this device. Your uploads and decisions are kept.</p>
          </div>
        </Section>
      </div>
    </div>
  );
}
