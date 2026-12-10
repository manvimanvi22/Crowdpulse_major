"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { DecisionQueue } from "@/components/risk/DecisionQueue";
import { RiskCards } from "@/components/risk/RiskCards";

export default function RiskPage() {
  const { snap, onAlertAcked } = useConsole();
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <div className="min-w-0">
        <DecisionQueue alerts={snap?.alerts || []} onAcked={onAlertAcked} />
      </div>
      <div className="min-w-0">
        <RiskCards zones={snap?.zones || []} limit={99} />
      </div>
    </div>
  );
}
