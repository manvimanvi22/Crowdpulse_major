"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { WhatIfPanel } from "@/components/simulation/WhatIfPanel";

export default function SimulationPage() {
  const { venue } = useConsole();
  return (
    <WhatIfPanel
      exits={Array.from(new Set((venue?.zones || []).flatMap((z) => z.exits || [])))}
      zoneCodes={(venue?.zones || []).map((z) => z.code)}
    />
  );
}
