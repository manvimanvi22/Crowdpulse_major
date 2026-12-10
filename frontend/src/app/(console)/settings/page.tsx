"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { Section } from "@/components/console/ui";
import { getApiBase } from "@/services/api";
import { logout } from "@/services/auth";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3 text-sm">
      <dt className="text-mist">{k}</dt>
      <dd className="truncate text-right text-ink">{v}</dd>
    </div>
  );
}

export default function SettingsPage() {
  const { user, venue, health } = useConsole();
  return (
    <div className="mx-auto grid max-w-5xl items-start gap-5 lg:grid-cols-2">
      <Section title="Profile" hint="Your account in this console">
        <dl className="divide-y divide-line">
          <Row k="Name" v={user.full_name} />
          <Row k="Username" v={<span className="font-mono">@{user.username}</span>} />
          <Row k="Role" v={user.role === "admin" ? "Administrator" : "Operator"} />
          <Row k="Organisation" v={user.organization} />
          <Row k="Unit" v={user.unit} />
        </dl>
      </Section>

      <Section title="Venue" hint="Read-only. Venue configuration is managed on the backend.">
        <dl className="divide-y divide-line">
          <Row k="Venue" v={venue?.name || "—"} />
          <Row k="Timezone" v={venue?.timezone || "—"} />
          <Row k="Zones" v={venue ? venue.zones.length : "—"} />
          <Row k="Cameras" v={venue ? venue.cameras.length : "—"} />
        </dl>
      </Section>

      <Section title="System">
        <dl className="divide-y divide-line">
          <Row k="API" v={<span className="font-mono text-xs">{getApiBase()}</span>} />
          <Row k="Backend status" v={health?.status || "unreachable"} />
          <Row k="Version" v={<span className="font-mono">{health?.version || "—"}</span>} />
        </dl>
      </Section>

      <Section title="Session">
        <div className="flex items-center justify-between gap-6">
          <p className="text-sm text-mist">Sign out of this device. Your uploads and decisions are kept.</p>
          <button type="button" onClick={() => logout()} className="btn-outline">Sign out</button>
        </div>
      </Section>
    </div>
  );
}
