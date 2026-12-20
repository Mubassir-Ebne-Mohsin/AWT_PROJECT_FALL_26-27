import { TOPICS } from "@/lib/learn-content";
// Fixed vocabularies from the prototype (SECTION 3 and SECTION 5). They decide which
// dynamic URL segments are valid and what their titles and breadcrumbs say.

export const LEARN_TOPICS: Record<string, string> = Object.fromEntries(TOPICS.map(topic => [topic.id, topic.title]));

export const CHALLENGES: Record<string, string> = {
  "flash-sale": "Survive a flash sale",
  "p95-100": "Get p95 under 100 ms",
  "cross-region": "Fix a cross-region app",
  "launch-10x": "Handle 10x launch traffic",
};

export const EVAL_TABS: Record<string, string> = {
  simulator: "Simulator",
  calibration: "Calibration",
  ai: "AI",
};

export const SETTINGS_SECTIONS: Record<string, string> = {
  profile: "Profile",
  security: "Security",
  "ai-usage": "AI usage",
  data: "Data",
  appearance: "Appearance",
  preferences: "Preferences",
};

export const FOREIGN_DESIGNS: Record<string, string> = {
  "acme-legacy": "Legacy billing (owned by another account)",
};

export type Fidelity = "C" | "P" | "S";

export const FIDELITY_LABEL: Record<Fidelity, string> = {
  C: "Complex · full interaction",
  P: "Partial · realistic layout",
  S: "Simple · static",
};

export const PHASE_NAMES: Record<number, string> = {
  1: "Foundation",
  2: "Core loop",
  3: "Improve and history",
  4: "Public and learning pages",
  5: "Evaluation, settings, onboarding and developer screens",
};

export interface WorkspaceTab {
  id: string;
  label: string;
  icon: string;
  phase: number;
  fid: Fidelity;
  desc?: string;
  planned?: string[];
}

export const WS_TABS: WorkspaceTab[] = [
  { id: "edit", desc: "Draw and configure the architecture.", planned: ["Drag components onto the canvas and connect their handles", "Edit capacity, replicas, region and type-specific settings", "View utilization with the load overlay"], label: "Edit", icon: "pencil", phase: 2, fid: "C" },
  { id: "traffic", desc: "Configure the traffic scenario for this design.", planned: ["Set rate, bursts, read share and traffic presets", "Choose the p95 target and error budget"], label: "Traffic", icon: "wave", phase: 2, fid: "P" },
  { id: "results", desc: "Read the stress-test verdict and its bottleneck.", planned: ["Compare p95 and errors against the target and budget", "Inspect component utilization and slow request paths"], label: "Results", icon: "bars", phase: 2, fid: "C" },
  { id: "limits", desc: "Find the traffic where the design first misses its target.", planned: ["Ramp traffic to the breaking point", "Inspect component failure order and current headroom"], label: "Limits", icon: "gauge", phase: 2, fid: "P" },
  {
    id: "improve",
    label: "Improve",
    icon: "sparkle",
    phase: 3,
    fid: "C",
    desc: "Fix the limiting component: engine-checked suggestions, the load ladder, what-if runs and designs other people published.",
    planned: [
      "See what limits the design and try ordinary fixes there",
      "Find how far the design can go and what a traffic change does",
      "Open or remix published designs that pass with the same limit",
    ],
  },
  {
    id: "history",
    label: "History",
    icon: "history",
    phase: 3,
    fid: "P",
    desc: "Every version of the design and every test run, with what changed between them.",
    planned: [
      "Timeline of versions and runs",
      "Restore any version",
      "Pick two versions to open in Compare",
    ],
  },
  {
    id: "notes",
    label: "Notes",
    icon: "note",
    phase: 3,
    fid: "S",
    desc: "A log of assumptions and decisions: why the cache is 80%, why the DB is in EU West.",
    planned: [
      "Assumptions the AI made when drafting",
      "Your decision records, linked to versions",
      "Exported into the report",
    ],
  },
  { id: "investigation", label: "Investigation", icon: "search", phase: 3, fid: "S", desc: "Investigate a saved simulation with reviewed hypotheses and bounded experiments.", planned: ["Review recorded evidence", "Approve exact tests", "Inspect every outcome"] },
];

export const titleCase = (s: string) =>
  String(s)
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
