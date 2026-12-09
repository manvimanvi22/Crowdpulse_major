"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { ReportPanel } from "@/components/reports/ReportPanel";

export default function ReportsPage() {
  const { venue } = useConsole();
  return <ReportPanel venueName={venue?.name} />;
}
