// The route registry: one typed description of every screen, extracted from the
// prototype's ROUTES table (SECTION 5). The command palette, breadcrumbs, help
// drawer, placeholders and the auth gate all read from here.
import {
  CHALLENGES,
  EVAL_TABS,
  Fidelity,
  FOREIGN_DESIGNS,
  LEARN_TOPICS,
  SETTINGS_SECTIONS,
  WS_TABS,
  titleCase,
} from "@/lib/catalog";

export type Area = "public" | "app" | "onboarding" | "dev";
export type Params = Record<string, string>;

export interface RouteDef {
  id: string;
  path: string;
  area: Area;
  phase: 1 | 2 | 3 | 4 | 5;
  fidelity: Fidelity;
  title: string | ((p: Params) => string);
  description?: string;
  planned?: string[];
  /** Pure redirect: the screen is only an alias for another URL. */
  redirectTo?: (p: Params) => string;
  /** Extra check for dynamic segments; failing it makes the URL a 404. */
  accepts?: (p: Params) => boolean;
}

const pub = (
  path: string,
  id: string,
  title: RouteDef["title"],
  phase: RouteDef["phase"],
  fidelity: Fidelity,
  description?: string,
  planned?: string[],
  extra?: Partial<RouteDef>,
): RouteDef => ({ id, path, area: "public", phase, fidelity, title, description, planned, ...extra });

const app = (
  path: string,
  id: string,
  title: RouteDef["title"],
  phase: RouteDef["phase"],
  fidelity: Fidelity,
  description?: string,
  planned?: string[],
  extra?: Partial<RouteDef>,
): RouteDef => ({ id, path, area: "app", phase, fidelity, title, description, planned, ...extra });

export const ROUTES: RouteDef[] = [
  pub("/region-lab","region-lab","Region Lab",5,"C","Explore private regional capacity and resilience experiments."),
  app("/region-lab/experiments","region-experiments","Region Lab: Experiments",5,"C"),
  app("/region-lab/experiments/:id","region-experiment","Region Lab: Experiment",5,"C"),
  app("/region-lab/runs/:id","region-run","Region Lab: Run",5,"C"),
  pub("/", "landing", "Architecture Stress Test", 4, "C", "The public architecture lab introduction: draw, model and refine a system, with an illustrated scroll-driven anatomy and account entry.", ["Exploded architecture illustration (not a live simulation)", "Available simulation features and model limitations", "Create an account or log in"]),
  pub("/auth/complete", "auth-complete", "Completing sign-in", 1, "C"),
  pub("/login", "login", "Log in", 1, "C"),
  pub("/register", "register", "Sign up", 1, "C"),
  pub("/examples", "examples", "Examples", 4, "C", "Example designs anyone can open and stress-test without an account.", ["Six examples, each with its breaking point", "Open an example read-only and move the traffic slider", "Copy it to your account after signing up"]),
  pub("/how-it-works", "how", "How it works", 4, "C", "The model behind the numbers: assumptions, formulas and what the simulator leaves out.", ["Each component as an M/M/c queue, with one diagram", "How request paths combine into p50, p95 and p99", "Known limits: no GC pauses, cold caches or retry storms"]),
  pub("/learn", "learn", "Learn", 4, "C", "A concept library for the ideas behind the results.", ["Cards for p95, caching, queues, replicas, load balancing, CDNs and regions", "Each card links to the place it shows up in your results", "Progress marks for concepts you have opened"]),
  pub("/learn/:topic", "learn-topic", (p) => LEARN_TOPICS[p.topic] ?? titleCase(p.topic), 4, "C", "One architecture concept explained with an interactive demo or practical guide and a knowledge check.", ["An interactive demo or a guided architecture example", "Where this concept shows up in your own designs", "A two-question check at the end"], { accepts: (p) => Object.hasOwn(LEARN_TOPICS, p.topic) }),
  pub("/challenges", "challenges", "Challenges", 4, "P", "Discover architecture practice; log in to view published challenges.", ["Try an illustrative example before signing in", "Log in to read published challenges and their targets", "Keep private attempts and recorded progress"]),
  pub("/share/:token", "share-view", "Shared design", 3, "S", "A read-only view of a design or report someone shared with a link.", ["Canvas and latest results, read-only", "Owner, date and the traffic it was tested at", "Copy to your account"]),
  pub("/about", "about", "About", 4, "C", "Explore STRESSFORGE: design, test, understand and improve architectures.", ["What STRESSFORGE does and who it is for", "Architecture modelling, learning and collaboration", "What the model can and cannot tell you"]),
  pub("/privacy", "privacy", "Privacy", 4, "C", "What is stored, and exactly what is sent to the AI.", ["Stored: your designs, runs and notes", "Sent to the AI: the design graph and your description, never your email", "How to export or delete everything"]),
  pub("/terms", "terms", "Terms", 4, "C", "Usage terms and the limits of the model.", ["Results are estimates from a model, not measurements", "Fair-use limits for AI calls", "No warranty for production decisions"]),
  app("/welcome", "welcome", "Welcome", 5, "P", "A first-run tour with a sample design you can break in under a minute.", ["Three-step tour of the editor, results and improve loop", "A sample design preloaded and ready to run", "Pick what you want to learn first"], { area: "onboarding" }),
  app("/dashboard", "dashboard", "Dashboard", 2, "C"),
  app("/new", "new", "New design", 2, "C", "Choose how to start a design.", ["Describe a system in words, choose a template, start blank or import JSON", "Open the resulting design in the editor"]),
  app("/new/describe", "new-describe", "Describe in words", 2, "C", "Draft an architecture from a paragraph.", ["Mention technologies, traffic and server counts", "Review and correct the draft assumptions before opening the editor"]),
  app("/new/template", "new-template", "Pick a template", 2, "C", "Start from a complete design with sensible traffic.", ["Preview templates and their breaking points", "Use the selected template as a new design"]),
  app("/new/blank", "new-blank", "Blank canvas", 2, "C", "Start with an empty canvas and a first-run checklist.", ["Keep the Clients entry point and add components", "Follow four steps to the first stress test"]),
  app("/new/import", "new-import", "Import JSON", 2, "S", "Load a saved design file.", ["Paste JSON or choose a design file with nodes and edges", "Validate the graph before creating the design"]),
  app("/designs", "designs", "Designs", 3, "P", "Every design you own, with search, filters and each one’s latest result.", ["Search, sort by last run or by breaking point", "Filter: failing, strained, passing", "Duplicate, rename, archive"]),
  app("/designs/:id/report", "report", "Report", 3, "P", "A printable report of the latest stress test.", ["Summary, verdict and the breaking point", "Charts, component table and the decisions log", "Download as PDF"]),
  app("/designs/:id/share", "share", "Share settings", 3, "S", "Control who can see this design.", ["Create or revoke a read-only link", "Choose: design only, or design plus report", "See when the link was last opened"]),
  app("/designs/:id/:tab", "workspace", (p) => WS_TABS.find((tab) => tab.id === p.tab)?.label ?? "Workspace", 2, "C", undefined, undefined, { accepts: (p) => WS_TABS.some((t) => t.id === p.tab) }),
  app("/designs/:id", "workspace-root", "Workspace", 2, "C", undefined, undefined, { redirectTo: (p) => `/designs/${p.id}/edit` }),
  app("/gallery", "gallery", "Gallery", 5, "C", "Designs other people published, newest first, with the result they were tested at.", ["Filter by result and component, search titles", "Open a read-only snapshot of a design and its result", "Remix a design into your own account, with credit"]),
  app("/gallery/:id", "gallery-post", "Gallery post", 5, "C", "One published design: a read-only snapshot with its result.", ["Diagram, settings, traffic and result as published", "Remix into your own account", "The owner can unpublish at any time"]),
  app("/compare", "compare", "Compare versions", 3, "P", "Two versions of a design side by side, run against the same traffic.", ["Pick any two versions or designs", "Canvas diff: added, removed and changed components", "Metrics side by side with the change highlighted"]),
  app("/templates", "templates", "Templates", 4, "C", "The template library.", ["All templates with tags and breaking points", "Preview before using", "Start a design from any of them"]),
  app("/components", "components", "Components", 4, "C", "The component catalog: what each block models, and presets for common products.", ["Capacity and latency defaults for every type", "Presets such as Postgres on a 4-core box or Redis cluster", "How each type fails under overload"]),
  app("/challenges/:id", "challenge", (p) => CHALLENGES[p.id] ?? titleCase(p.id), 4, "P", "A private architecture attempt judged against fixed challenge targets.", ["A private copy of the starting design", "Submit a saved revision for server-side judging", "Recorded outcomes and model estimates"]),
  app("/progress", "progress", "Progress", 5, "S", "Challenges passed and concepts learned.", ["Recorded challenge outcomes and best metrics", "Concepts opened and the checks you passed (kept in this browser)", "A next suggestion, with the reason for it"]),
  app("/admin/dashboard", "admin-dashboard", "Admin: Live dashboard", 5, "S", "Live counts of accounts, designs, runs and AI use, with alerts. Admins only.", ["Totals and the last 24 hours, hour by hour", "Run queue, AI usage and system health", "Counts only: no names, emails, designs or notes"]),
  app("/admin/dashboard/wall", "admin-wall", "Admin: Wall display", 5, "S", "Large-type live numbers for a screen across the room. Admins only.", ["Accounts, designs, runs and active now in large type", "Alerts and a panel that changes every 10 seconds", "Counts only: no names, emails, designs or notes"]),
  app("/reports", "my-reports", "My reports", 5, "S", "The problems you have reported, their status, and Support's replies.", ["Your reports with a reference such as SF-1042 and their status", "Support's replies, and a box to add more", "Reopen a resolved report for 14 days"]),
  app("/reports/:id", "my-report", "Report", 5, "S", "One of your reports and its conversation with Support.", ["What you sent and what was sent with it", "Support's replies", "Add a message or reopen it"]),
  app("/support", "support-inbox", "Support inbox", 5, "S", "Every problem report, with filters and search. Support accounts only.", ["Filter by status, category, priority, owner and unread", "Search by words or a reference such as SF-1042", "Open a report to reply, add a private note, or change it"]),
  app("/support/:id", "support-ticket", "Support: report", 5, "S", "One report with its thread and private notes. Support accounts only.", ["Reply to the reporter or write a note only Support can see", "Set status and priority, and assign it", "See what the reporter chose to send"]),
  app("/admin/users", "admin-users", "Admin: Accounts", 5, "S", "Find accounts, change roles, suspend or restore, and read the audit log. Admins only.", ["Search by part of an email or name", "Give or remove the Instructor, Reviewer and Admin roles", "Suspend or restore an account", "Read the audit log"]),
  app("/reviews", "reviews", "Shared with me", 5, "S", "Designs that owners have shared with you as a Reviewer. Reviewers only.", ["Frozen, read-only copies chosen by their owners", "The owner's display name only, never their email", "Open a copy to read the design and its recorded result"]),
  app("/reviews/:id", "review", "Review", 5, "S", "One frozen design shared with you as a Reviewer. Reviewers only.", ["Read-only design, result and model limitations", "Your access ends the moment the owner stops sharing"]),
  app("/instructor/challenges", "instructor-challenges", "My challenges", 5, "S", "Write, publish and manage your architecture challenges. Instructors only.", ["Write a goal, a fixed traffic profile and a starting design", "Publish it to learners, or keep a draft", "Archive it, or duplicate it into a new draft"]),
  app("/instructor/challenges/:id", "instructor-challenge", "Challenge", 5, "S", "One of your challenges: its goal, traffic, measured starting point and actions. Instructors only.", ["See where learners start, as measured by the model", "Fix the wording, archive or duplicate", "Later: submissions to this challenge"]),
  pub("/evaluation", "evaluation-root", "Evaluation", 5, "C", undefined, undefined, { redirectTo: () => "/evaluation/simulator" }),
  pub("/evaluation/:tab", "evaluation", (p) => `Evaluation: ${EVAL_TABS[p.tab] ?? titleCase(p.tab)}`, 5, "C", "The evidence for how good the model is: what has been checked, what has not, and how to repeat it.", undefined, { accepts: (p) => Object.hasOwn(EVAL_TABS, p.tab) }),
  app("/settings", "settings-root", "Settings", 5, "P", undefined, undefined, { redirectTo: () => "/settings/profile" }),
  app("/settings/:section", "settings", (p) => `Settings: ${SETTINGS_SECTIONS[p.section] ?? titleCase(p.section)}`, 5, "C", "Account settings in six sections.", ["Profile, Security, AI usage, Data, Appearance, Preferences", "AI usage shows calls left today and the reset time", "Data: export everything as JSON, or delete the account"], { accepts: (p) => Object.hasOwn(SETTINGS_SECTIONS, p.section) }),
  app("/dev/ai-logs", "dev-ai-logs", "AI logs", 5, "S", "Every AI call: prompt size, tokens, latency, and failures.", ["Table of calls with status and token counts", "Open any call to see the validated output", "Filter failures"], { area: "dev" }),
  app("/dev/evaluation-runner", "dev-eval-runner", "Evaluation runner", 5, "S", "Re-run the evaluation scenarios and compare with the last run.", ["Run all scenarios", "Diff against the previous run", "Export results"], { area: "dev" }),
];

interface Compiled {
  route: RouteDef;
  re: RegExp;
  keys: string[];
}

const COMPILED: Compiled[] = ROUTES.map((route) => {
  const keys: string[] = [];
  const pattern = route.path.replace(/\/:([a-z]+)/g, (_m, k: string) => {
    keys.push(k);
    return "/([^/]+)";
  });
  return { route, keys, re: new RegExp(`^${pattern}/?$`) };
});

export interface ResolvedRoute {
  route: RouteDef;
  path: string;
  params: Params;
  title: string;
}

export const NOT_FOUND_ROUTE: RouteDef = {
  id: "notfound",
  path: "",
  area: "public",
  phase: 1,
  fidelity: "S",
  title: "Page not found",
};

export function resolveRoute(pathname: string): ResolvedRoute {
  let path = (pathname || "/").split("?")[0] || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "");
  for (const { route, re, keys } of COMPILED) {
    const m = re.exec(path);
    if (!m) continue;
    const params: Params = {};
    keys.forEach((k, i) => {
      params[k] = decodeURIComponent(m[i + 1]);
    });
    if (route.accepts && !route.accepts(params)) continue;
    return {
      route,
      path,
      params,
      title: typeof route.title === "function" ? route.title(params) : route.title,
    };
  }
  return { route: NOT_FOUND_ROUTE, path, params: {}, title: NOT_FOUND_ROUTE.title as string };
}

export const isProtected = (route: RouteDef) => route.area !== "public";

export interface Crumb {
  label: string;
  to?: string;
}

export function crumbsFor(r: ResolvedRoute): Crumb[] {
  const { route, params: P } = r;
  const isApp = route.area !== "public";
  const out: Crumb[] = [isApp ? { label: "Dashboard", to: "/dashboard" } : { label: "Home", to: "/" }];
  const designName = (id: string) => FOREIGN_DESIGNS[id] ?? id;
  switch (route.id) {
    case "dashboard":
      return [{ label: "Dashboard" }];
    case "landing":
      return [{ label: "Home" }];
    case "new":
      out.push({ label: "New design" });
      break;
    case "new-describe":
    case "new-template":
    case "new-blank":
    case "new-import":
      out.push({ label: "New design", to: "/new" }, { label: r.title });
      break;
    case "workspace":
      out.push(
        { label: "Designs", to: "/designs" },
        { label: designName(P.id), to: `/designs/${P.id}/edit` },
        { label: WS_TABS.find((t) => t.id === P.tab)?.label ?? P.tab },
      );
      break;
    case "report":
    case "share":
      out.push(
        { label: "Designs", to: "/designs" },
        { label: designName(P.id), to: `/designs/${P.id}/edit` },
        { label: r.title },
      );
      break;
    case "review":
      out.push({ label: "Shared with me", to: "/reviews" }, { label: r.title });
      break;
    case "my-report":
      out.push({ label: "My reports", to: "/reports" }, { label: r.title });
      break;
    case "support-ticket":
      out.push({ label: "Support inbox", to: "/support" }, { label: r.title });
      break;
    case "instructor-challenge":
      out.push({ label: "My challenges", to: "/instructor/challenges" }, { label: r.title });
      break;
    case "learn-topic":
      out.push({ label: "Learn", to: "/learn" }, { label: r.title });
      break;
    case "challenge":
      out.push({ label: "Challenges", to: "/challenges" }, { label: r.title });
      break;
    case "evaluation":
      out.push({ label: "Evaluation", to: "/evaluation/simulator" }, { label: EVAL_TABS[P.tab] });
      break;
    case "settings":
      out.push({ label: "Settings", to: "/settings/profile" }, { label: SETTINGS_SECTIONS[P.section] });
      break;
    case "dev-ai-logs":
    case "dev-eval-runner":
      out.push({ label: "Developer" }, { label: r.title });
      break;
    default:
      out.push({ label: r.title });
  }
  return out;
}

/** Routes with no dynamic segment and no redirect: what the command palette lists. */
export const STATIC_ROUTES = ROUTES.filter(
  (r) => !r.path.includes(":") && !r.redirectTo,
);

export const sectionOf = (path: string) => `/${(path || "/").split("/")[1] ?? ""}`;
