"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { DecisionQueue } from "@/components/risk/DecisionQueue";
import { RiskCards } from "@/components/risk/RiskCards";

export default function RiskPage() {
  const { snap, onAlertAcked } = useConsole();
  return (
    <div className="grid gap-6 xl:grid-cols-12">
      <section className="xl:col-span-7">
        <RiskCards zones={snap?.zones || []} limit={99} />
      </section>
      <section className="xl:col-span-5 xl:sticky xl:top-24 xl:self-start">
        <DecisionQueue alerts={snap?.alerts || []} onAcked={onAlertAcked} />
      </section>
    </div>
  );
}
