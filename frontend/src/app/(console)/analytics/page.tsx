"use client";

import { useState } from "react";
import { HotspotPanel } from "@/components/analytics/HotspotPanel";
import { TrendChart } from "@/components/analytics/TrendChart";
import { clearAnalytics } from "@/services/api";

export default function AnalyticsPage() {
  const [version, setVersion] = useState(0);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await clearAnalytics();
      setAsking(false);
      setVersion((v) => v + 1);
    } catch {
      setError("Could not clear the analytics. Check that the backend is running.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {asking ? (
          <>
            <span className="text-xs text-mist">Clear the charts and hotspots? Saved clips and reports stay.</span>
            <button type="button" className="btn-primary btn-sm" onClick={clear} disabled={busy}>
              {busy ? "Clearing…" : "Yes, clear"}
            </button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setAsking(false)} disabled={busy}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="btn-outline btn-sm" onClick={() => setAsking(true)}>
            Clear analytics
          </button>
        )}
      </div>
      {error && <p className="notice notice-warn">{error}</p>}
      <TrendChart key={`t${version}`} />
      <HotspotPanel key={`h${version}`} />
    </div>
  );
}
