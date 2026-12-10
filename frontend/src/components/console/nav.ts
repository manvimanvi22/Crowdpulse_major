export type NavItem = { href: string; label: string; icon: string; title: string; description: string };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { href: "/", label: "Overview", icon: "overview", title: "Overview", description: "Real-time crowd monitoring, venue intelligence and safety operations" },
      { href: "/detection", label: "Detection Proof", icon: "detection", title: "Detection Proof", description: "Computer-vision evidence behind every count and risk score" },
      { href: "/twin", label: "Live Digital Twin", icon: "twin", title: "Live Digital Twin", description: "Zone-by-zone view of crowd, density and risk across the venue" },
    ],
  },
  {
    label: "Safety and planning",
    items: [
      { href: "/risk", label: "Risk & Decisions", icon: "risk", title: "Risk & Decisions", description: "Why each zone scores what it does, and what to do about it" },
      { href: "/upload", label: "Video Upload", icon: "upload", title: "Video Upload", description: "Ingest CCTV clips and run the analysis pipeline" },
      { href: "/cameras", label: "Camera Network", icon: "camera", title: "Camera Network", description: "Registered cameras, edge nodes and stream configuration" },
      { href: "/simulation", label: "What-If Simulation", icon: "simulation", title: "What-If Simulation", description: "Test exit closures, weather and VIP movement before they happen" },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/analytics", label: "Analytics & Hotspots", icon: "analytics", title: "Analytics & Hotspots", description: "Density, risk and people-count trends with hotspot ranking" },
      { href: "/reports", label: "Incident Reports", icon: "reports", title: "Incident Reports", description: "After-action reports built from the live twin and decision log" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/settings", label: "Settings", icon: "settings", title: "Settings", description: "Account, preferences and venue configuration" },
    ],
  },
];

export const ALL_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function findNav(pathname: string): { item: NavItem; group: string } | null {
  for (const g of NAV_GROUPS) {
    for (const item of g.items) {
      const hit = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/");
      if (hit) return { item, group: g.label };
    }
  }
  return null;
}
