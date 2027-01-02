"use client";
import { classifyRevisionRecovery } from "@/lib/region-lab/revision-recovery";
import { useDraftProtection } from "@/lib/region-lab/use-draft-protection";
import { confirmDraftNavigation } from "@/lib/draft-navigation";
import { DnsControls } from "@/components/region-lab/dns-controls";
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { AutoscalingControls } from "@/components/region-lab/autoscaling-controls";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/auth/auth-provider";
import { RegionPropertiesPanel } from "@/components/region-lab/properties-panel";
import { RegionalCanvas } from "@/components/region-lab/regional-canvas";
import {
  RegionLabHeroIsometric,
  RegionLabLifecycleStage,
  RegionLabScrollFx,
  RegionLabUiverseCard,
} from "@/components/region-lab/region-lab-intro";
import { RegionTopologyPreview } from "@/components/region-lab/region-topology-preview";
import { TopBarUtilities } from "@/components/shell/top-bar";
import { ActionNode, type ActionNodeActionId } from "@/components/ui/action-node";
import { api } from "@/lib/api/client";
import {
  canonicalJsonStringify,
  M3C_RETRY_LIMITS,
  REGION_LAB_LIMITS,
  RETRY_JITTER_STRATEGIES,
  type Region,
  type RegionLabRetryBudget,
  type RegionLabScenario,
  type RetryBudgetScope,
  type RetryJitterStrategy,
} from "@/lib/region-lab/contract";
import { normalizeRegionalLayout } from "@/lib/region-lab/layout";
import {
  buildTopologyResultLinkage,
  classifyRegionLabUiState,
  formatVerdictBadge,
} from "@/lib/region-lab/result-linkage";
import {
  formatRegionLabError,
  resolveRightScenarioSide,
} from "@/lib/region-lab/run-comparison-helpers";
import {
  canSaveOrRun,
  createInitialEditorState,
  getSaveRunBlockReason,
  regionLabEditorReducer,
} from "@/lib/region-lab/editor-model";
import seed from "@/lib/region-lab-starter.json";
import "@/styles/region-lab.css";
import "@/styles/action-node.css";
const base = "/region-lab";
const terminal = (s?: string) =>
  ["completed", "failed", "cancelled"].includes(s ?? "");
const number = (v: unknown, digits = 2) =>
  typeof v === "number"
    ? v.toLocaleString(undefined, { maximumFractionDigits: digits })
    : "Insufficient evidence";
function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      try {
        results[current] = { status: "fulfilled", value: await fn(items[current]) };
      } catch (reason) {
        results[current] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, concurrency), items.length) }, () => worker()),
  );
  return results;
}
function Diagram({ scenario }: { scenario: any }) {
  return (
    <div className="rl-diagram" aria-label="Architecture grouped by region">
      {scenario.regions.map((region: string) => (
        <section key={region}>
          <h3>
            <span className="rl-dot" />
            {region}
          </h3>
          {scenario.graph.nodes
            .filter((n: any) => n.region === region)
            .map((n: any) => (
              <div className="rl-node" key={n.id}>
                <span aria-hidden="true">
                  {n.type === "client"
                    ? "◎"
                    : n.type === "db"
                      ? "▤"
                      : n.type === "connection_pool"
                        ? "⊞"
                        : "◇"}
                </span>
                <div>
                  <b>{n.label || n.id}</b>
                  <small>
                    {n.type}
                    {n.replicas
                      ? [
                          "db",
                          "replica",
                          "queue",
                          "storage",
                          "external",
                          "connection_pool",
                        ].includes(n.type)
                        ? " · single resource"
                        : ` · ${n.replicas} replica${n.replicas === 1 ? "" : "s"}`
                      : ""}
                  </small>
                </div>
              </div>
            ))}
        </section>
      ))}
      <p className="rl-caption">
        {scenario.graph.edges.length} declared connections · routing and network
        links are separate inputs
      </p>
    </div>
  );
}
function formatPoolRows(rows: any[]) {
  return rows.map((p) => ({
    Pool: p.poolId,
    Region: p.region,
    "Target DB": p.targetDbNodeId,
    Calls: p.calls,
    Immediate: p.acquiredImmediately,
    "After wait": p.acquiredAfterWait,
    "Queue full": p.queueRejections,
    Timeouts: p.acquireTimeouts,
    Cancelled: p.cancelledWhileWaiting,
    "Setups (started/done)": `${p.setupsStarted} / ${p.setupsCompleted}`,
    Evictions: p.evictions,
    "Peak in-use": p.peakInUse,
    "Peak waiting": p.peakWaiting,
    "Occupancy (%)": Number(((p.leaseOccupancyRatio ?? 0) * 100).toFixed(2)),
    "Wait mean/p95 (ms)":
      p.acquireWaitMs?.meanMs === null || p.acquireWaitMs?.meanMs === undefined
        ? "—"
        : `${number(p.acquireWaitMs.meanMs)} / ${number(p.acquireWaitMs.p95Ms)}`,
    "Lease mean/p95 (ms)":
      p.leaseDurationMs?.meanMs === null || p.leaseDurationMs?.meanMs === undefined
        ? "—"
        : `${number(p.leaseDurationMs.meanMs)} / ${number(p.leaseDurationMs.p95Ms)}`,
    "Post-drain unfinished (leases/setups)": p.postDrainState
      ? `${p.postDrainState.unfinishedLeasesAtStop} / ${p.postDrainState.unfinishedSetupsAtStop}`
      : "—",
  }));
}
function formatBreakerRows(rows: any[]) {
  return rows.map((cb) => ({
    Breaker: cb.breakerId,
    Edge: cb.edgeId,
    Admitted: cb.admittedCalls,
    "Rejected (open)": cb.rejectedOpenCalls,
    "Probes (adm/ok/fail)": `${cb.probesAdmitted} / ${cb.probesSucceeded} / ${cb.probesFailed}`,
    "Stale epoch": cb.staleEpochCompletions,
    "Transitions (open/half/closed)": `${cb.transitionsToOpen} / ${cb.transitionsToHalfOpen} / ${cb.transitionsToClosed}`,
    "Time open (ms)": number(cb.timeOpenMs),
    "Time half-open (ms)": number(cb.timeHalfOpenMs),
    Timeline: cb.timelineOmittedForBudget
      ? `omitted for 2 MiB budget (${cb.droppedTimelineEntries} dropped)`
      : cb.timelineTruncated
        ? `${cb.stateTimeline?.length ?? 0} shown (+${cb.droppedTimelineEntries} truncated)`
        : `${cb.stateTimeline?.length ?? 0} transitions`,
  }));
}
function formatRetryBudgetRows(rows: any[]) {
  return rows.map((rb) => ({
    Budget: rb.budgetId,
    Scope: rb.scopeKind === "global" ? "global" : `${rb.scopeKind}:${rb.scopeTarget}`,
    "First attempts": rb.firstAttempts,
    "Retries req/granted": `${rb.retriesRequested} / ${rb.retriesGranted}`,
    "Suppressed (budget/deadline/policy)": `${rb.retriesSuppressedByBudget} / ${rb.retriesSuppressedByDeadline} / ${rb.retriesSuppressedByPolicy}`,
    "Total attempts": (rb.firstAttempts ?? 0) + (rb.retriesGranted ?? 0),
    Amplification: Number((rb.amplificationRatio ?? 1).toFixed(4)),
    "Min tokens": Number((rb.minTokensObserved ?? 0).toFixed(4)),
    "End tokens": Number((rb.endTokens ?? 0).toFixed(4)),
  }));
}
function resultRows(view: string, rows: any[]) {
  if (view === "pools") return formatPoolRows(rows);
  if (view === "breakers") return formatBreakerRows(rows);
  if (view === "retries") return formatRetryBudgetRows(rows);
  return view === "regions" || view === "operations"
    ? rows.map((r) => ({
        [view === "regions" ? "Region" : "Operation"]: r.region ?? r.operation,
        Verdict: r.verdict ?? r.summary.verdict,
        ...(r.target
          ? {
              "p95 target (ms)": r.target.p95Ms,
              "Error budget (%)": r.target.errorBudgetRatio * 100,
            }
          : {}),
        Offered: r.summary.offeredRequests,
        Successful: r.summary.successfulRequests,
        Failed: r.summary.failedRequests,
        "Errors (%)":
          r.summary.errorRateRatio === null
            ? null
            : Number((r.summary.errorRateRatio * 100).toFixed(3)),
        "p50 (ms)": r.summary.latency.p50Ms,
        "p95 (ms)": r.summary.latency.p95Ms,
        "p99 (ms)": r.summary.latency.p99Ms,
      }))
    : rows;
}
function JsonTable({ rows }: { rows: any[] }) {
  if (!rows.length) return <p>No records in this view.</p>;
  const keys = Object.keys(rows[0]);
  return (
    <div
      className="rl-table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Recorded data table"
    >
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id ?? i}>
              {keys.map((k) => (
                <td key={k}>
                  {row[k] === null ? (
                    "—"
                  ) : typeof row[k] === "object" ? (
                    <pre>{JSON.stringify(row[k], null, 2)}</pre>
                  ) : (
                    String(row[k])
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function RegionLabWorkspace({
  view = "intro",
  id,
}: {
  view?: "intro" | "experiments" | "experiment" | "run";
  id?: string;
}) {
  const { status, user } = useAuth(),
    router = useRouter(),
    pathname = usePathname(),
    cache = useQueryClient();
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(true),
    [cursor, setCursor] = useState<string | null>(null),
    [name, setName] = useState("Regional capacity experiment"),
    [description, setDescription] = useState(""),
    [loaded, setLoaded] = useState(""),
    [pendingDeleteNodeId, setPendingDeleteNodeId] = useState<string | null>(null),
    [side, setSide] = useState("baseline"),
    [repetition, setRepetition] = useState(0),
    [resultView, setResultView] = useState("regions"),
    [resultCursor, setResultCursor] = useState<string | null>(null),
    [otherId, setOtherId] = useState(""),
    [rightSide, setRightSide] = useState("outage"),
    [comparison, setComparison] = useState<any>(null),
    [showProfiles, setShowProfiles] = useState(false);
  const [pendingDnsEdits,setPendingDnsEdits]=useState("");
  const [studioTab, setStudioTab] = useState<"canvas" | "workload" | "policies" | "runs" | "json">("canvas");
  const [expSearch, setExpSearch] = useState("");
  const [expSort, setExpSort] = useState<"updated" | "name" | "revision">("updated");
  const [expSchema, setExpSchema] = useState<"all" | "v2" | "v1">("all");
  const [selectedExp, setSelectedExp] = useState<any | null>(null);
  const expClickTimerRef = useRef<number | null>(null);
  const createNameInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!selectedExp) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setSelectedExp(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedExp]);
  useEffect(() => () => {
    if (expClickTimerRef.current) window.clearTimeout(expClickTimerRef.current);
  }, []);
  const [formEpoch,setFormEpoch]=useState(0);
  const [revisionConflict,setRevisionConflict]=useState(false);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  const [selectedLinkedNodeId, setSelectedLinkedNodeId] = useState<string | null>(null);
  const workspaceRenderCountRef = useRef(0);
  workspaceRenderCountRef.current += 1;
  const workspaceElementRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (workspaceElementRef.current) {
      workspaceElementRef.current.dataset.rlWorkspaceRenders = String(workspaceRenderCountRef.current);
    }
  });
  const [editorState, dispatch] = useReducer(
    regionLabEditorReducer,
    seed as unknown as RegionLabScenario,
    createInitialEditorState,
  );
  const draft: any = editorState.document;
  const saveBlockReason = !isOnline
    ? "Browser is offline. Reconnect before saving or running."
    : pendingDnsEdits
      ? "Apply or discard DNS edits before saving or running."
      : getSaveRunBlockReason(editorState);
  const saveRunAllowed = isOnline && canSaveOrRun(editorState) && !pendingDnsEdits;
  const requestId = useRef<{ revision: number; id: string } | null>(null),
    session = useRef(user?.id);
  const alive = useRef(true);
  const skipLoadKeyRef = useRef<string | null>(null);
  const owner = user?.id ?? "guest",
    authed = status === "authed";
  const latestLocalRef = useRef({
    owner,
    experimentId: id,
    editVersion: editorState.editVersion,
    name,
    description,
    pendingDnsEdits,
  });
  useEffect(() => {
    latestLocalRef.current = {
      owner,
      experimentId: id,
      editVersion: editorState.editVersion,
      name,
      description,
      pendingDnsEdits,
    };
  }, [owner, id, editorState.editVersion, name, description, pendingDnsEdits]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(() => {
    const changed = () => setVisible(!document.hidden);
    changed();
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    setIsOnline(typeof navigator === "undefined" || navigator.onLine !== false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  useEffect(() => {
    if (session.current !== user?.id) {
      session.current = user?.id;
      skipLoadKeyRef.current = null;
      setComparison(null);
      setName("Regional capacity experiment");setDescription("");setPendingDnsEdits("");setRevisionConflict(false);setFormEpoch(v=>v+1);
      setExpSearch("");setExpSort("updated");setExpSchema("all");setCursor(null);setSelectedExp(null);
      dispatch({ type: "LOAD_SCENARIO", scenario: seed as unknown as RegionLabScenario });
      setLoaded("");
      setPendingDeleteNodeId(null);
      setError("");setNotice("");
      requestId.current = null;
    }
  }, [user?.id]);
  const go=(path:string,confirmedSavedAction=false)=>{if(alive.current&&(confirmedSavedAction||confirmDraftNavigation(path)))router.push(path);};
  const trimmedExpSearch = expSearch.trim();
  const listQueryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("limit", "20");
    params.set("sort", expSort);
    if (trimmedExpSearch) params.set("q", trimmedExpSearch);
    if (expSchema === "v1") params.set("schemaVersion", "1");
    if (expSchema === "v2") params.set("schemaVersion", "2");
    if (cursor) params.set("cursor", cursor);
    return params.toString();
  }, [expSort, trimmedExpSearch, expSchema, cursor]);
  const list = useQuery({
    queryKey: [
      "region",
      owner,
      "experiments",
      { q: trimmedExpSearch, sort: expSort, schema: expSchema, cursor },
    ],
    enabled: authed && view === "experiments",
    queryFn: ({ signal }) =>
      api<any>(base + "/experiments?" + listQueryString, {
        signal,
        scope: "local",
      }),
    retry: 1,
  });
  const experimentItems: any[] = list.data?.items ?? [];
  const previewTargets = experimentItems
    .filter((e: any) => !e.scenario)
    .map((e: any) => `${e.id}:${e.revision}`);
  const previewKey = previewTargets.join(",");
  const previews = useQuery({
    queryKey: ["region", owner, "experiment-previews", previewKey],
    enabled: authed && view === "experiments" && previewTargets.length > 0,
    queryFn: async ({ signal }) => {
      const targets = experimentItems.filter((e: any) => !e.scenario);
      const settled = await mapWithConcurrency(targets, 4, async (e: any) => {
        const detail = await api<any>(base + "/experiments/" + e.id, {
          signal,
          scope: "local",
        });
        if (!detail?.scenario) {
          throw new Error("Missing scenario preview");
        }
        return [`${e.id}:${e.revision}`, detail.scenario as RegionLabScenario] as const;
      });
      const scenarios: Record<string, RegionLabScenario> = {};
      const failed: Record<string, true> = {};
      settled.forEach((item, index) => {
        const targetKey = `${targets[index].id}:${targets[index].revision}`;
        if (item.status === "fulfilled" && item.value[1]) {
          scenarios[item.value[0]] = item.value[1];
        } else {
          failed[targetKey] = true;
        }
      });
      return { scenarios, failed };
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 0,
  });
  const starterPreview = useMemo(
    () => normalizeRegionalLayout(seed as unknown as RegionLabScenario).document,
    [],
  );
  const experiment = useQuery({
    queryKey: ["region", owner, "experiment", id],
    enabled: authed && view === "experiment",
    queryFn: ({ signal }) =>
      api<any>(base + "/experiments/" + id, { signal, scope: "local" }),
    staleTime:Infinity,refetchOnWindowFocus:false,refetchOnReconnect:false,
    retry: 1,
  });
  const history = useQuery({
    queryKey: ["region", owner, "runs", id, historyCursor],
    enabled: authed && view === "experiment",
    queryFn: ({ signal }) =>
      api<any>(
        base +
          "/experiments/" +
          id +
          "/runs" +
          (historyCursor ? "?before=" + encodeURIComponent(historyCursor) : ""),
        { signal, scope: "local" },
      ),
    retry: 1,
  });
  const profiles = useQuery({
    queryKey: ["region", owner, "profiles"],
    enabled: authed && showProfiles,
    queryFn: ({ signal }) =>
      api<any>(base + "/profiles", { signal, scope: "local" }),
    retry: 1,
  });
  const run = useQuery({
    queryKey: ["region", owner, "run", id],
    enabled: authed && view === "run" && visible,
    queryFn: ({ signal }) =>
      api<any>(base + "/runs/" + id, { signal, scope: "local" }),
    refetchInterval: (q) =>
      terminal(q.state.data?.status)
        ? false
        : Math.min(10000, 1000 * 2 ** Math.min(q.state.errorUpdateCount, 3)),
    refetchIntervalInBackground: false,
    retry: 2,
  });
  useEffect(() => {
    if (run.data?.availableSides && !run.data.availableSides.includes(side))
      setSide(run.data.availableSides[0]);
  }, [run.data, side]);
  useEffect(() => {
    if (!run.data?.availableSides) return;
    const nextRight = resolveRightScenarioSide(
      run.data.availableSides,
      side,
      rightSide,
      otherId.trim().length > 0,
    );
    if (nextRight !== rightSide) setRightSide(nextRight);
  }, [run.data, side, rightSide, otherId]);
  const result = useQuery({
    queryKey: [
      "region",
      owner,
      "result",
      id,
      side,
      repetition,
      resultView,
      resultCursor,
    ],
    enabled:
      authed &&
      view === "run" &&
      run.data?.status === "completed" &&
      (run.data.availableSides ?? ["baseline"]).includes(side),
    queryFn: ({ signal }) =>
      api<any>(
        base +
          `/runs/${id}/results?scenario=${side}&repetition=${repetition}&view=${resultView}` +
          (resultCursor ? "&cursor=" + encodeURIComponent(resultCursor) : ""),
        { signal, scope: "local" },
      ),
    retry: 1,
  });
  const runExperiment = useQuery({
    queryKey: ["region", owner, "run-experiment", run.data?.experimentId ?? ""],
    enabled: authed && view === "run" && Boolean(run.data?.experimentId),
    queryFn: ({ signal }) =>
      api<any>(base + "/experiments/" + run.data.experimentId, { signal, scope: "local" }),
    staleTime: Infinity,
    retry: 1,
  });
  const runComponents = useQuery({
    queryKey: ["region", owner, "run-components", id, side, repetition],
    enabled:
      authed &&
      view === "run" &&
      run.data?.status === "completed" &&
      (run.data.availableSides ?? ["baseline"]).includes(side),
    queryFn: ({ signal }) =>
      api<any>(
        base + `/runs/${id}/results?scenario=${side}&repetition=${repetition}&view=components`,
        { signal, scope: "local" },
      ),
    retry: 1,
  });
  const topologyLinkage = useMemo(() => {
    if (view !== "run" || !result.data || !runExperiment.data?.scenario) return null;
    const payload = {
      ...result.data,
      components: runComponents.data?.items ?? (resultView === "components" ? result.data.items : []),
      regions: resultView === "regions" ? result.data.items : [],
    };
    return buildTopologyResultLinkage(runExperiment.data.scenario as RegionLabScenario, payload);
  }, [view, result.data, runExperiment.data, runComponents.data, resultView]);
  useEffect(() => {
    if (!topologyLinkage) {
      setSelectedLinkedNodeId(null);
      return;
    }
    setSelectedLinkedNodeId((prev) =>
      prev && topologyLinkage.nodeById[prev]
        ? prev
        : topologyLinkage.derivedBottleneck?.nodeId ?? topologyLinkage.nodes[0]?.nodeId ?? null,
    );
  }, [topologyLinkage]);
  useEffect(() => {
    const e = experiment.data,
      key = e ? `${owner}:${e.id}:${e.revision}` : "";
    if (e && key !== loaded) {
      if (skipLoadKeyRef.current === key) {
        skipLoadKeyRef.current = null;
        setLoaded(key);
        return;
      }
      dispatch({ type: "LOAD_SCENARIO", scenario: e.scenario as RegionLabScenario });
      setName(e.name);
      setDescription(e.description);
      setLoaded(key);
      setPendingDeleteNodeId(null);
    }
  }, [experiment.data, loaded, owner]);
  const action = async (fn: () => Promise<void>) => {
    setError("");setNotice("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if((e as {code?:string})?.code === "CONFLICT" && view === "experiment")setRevisionConflict(true);
      setError(formatRegionLabError(e));
    } finally {
      setBusy(false);
    }
  };
  const update = (fn: (s: any) => void) => {
    dispatch({
      type: "UPDATE_SCENARIO_PATCH",
      updater: (s) => fn(s),
    });
  };
  const create = () =>
    action(async () => {
      const e = await api<any>(base + "/experiments", {
        method: "POST",
        body: { name, description, scenario: draft },
        scope: "local",
      });
      await cache.invalidateQueries({ queryKey: ["region", owner] });
      go(base + "/experiments/" + e.id);
    });
  const persist = () =>
    action(async () => {
      if (!saveRunAllowed) {
        throw Error(saveBlockReason ?? "Resolve validation issues before saving.");
      }
      const submitted = {
        owner,
        experimentId: id,
        editVersion: latestLocalRef.current.editVersion,
        name,
        description,
        pendingDnsEdits,
      };
      const e = await api<any>(base + "/experiments/" + submitted.experimentId, {
        method: "PATCH",
        body: {
          expectedRevision: experiment.data.revision,
          name: submitted.name,
          description: submitted.description,
          scenario: draft,
        },
        scope: "local",
      });
      if (!alive.current) return;
      const currentLocal = latestLocalRef.current;
      // Preserve strict session and experiment isolation if account or route changed during PATCH
      if (currentLocal.owner !== submitted.owner) return;
      if (currentLocal.experimentId !== submitted.experimentId) {
        cache.setQueryData(["region", submitted.owner, "experiment", submitted.experimentId], e);
        return;
      }
      setRevisionConflict(false);
      const nextKey = `${submitted.owner}:${e.id}:${e.revision}`;
      const hasNewerLocalEdits =
        currentLocal.editVersion !== submitted.editVersion ||
        currentLocal.name !== submitted.name ||
        currentLocal.description !== submitted.description || currentLocal.pendingDnsEdits !== submitted.pendingDnsEdits;
      // Never overwrite local draft, undo history, JSON buffer, name, or description on own save reply
      skipLoadKeyRef.current = nextKey;
      setLoaded(nextKey);
      cache.setQueryData(["region", submitted.owner, "experiment", submitted.experimentId], e);
      setNotice(
        hasNewerLocalEdits
          ? `Saved revision ${e.revision}. Newer local edits were kept unsaved.`
          : "Saved as revision " + e.revision,
      );
    });
  const submit = () =>
    action(async () => {
      const revision = experiment.data.revision;
      if (!requestId.current || requestId.current.revision !== revision)
        requestId.current = { revision, id: crypto.randomUUID() };
      const accepted = await api<any>(base + `/experiments/${id}/runs`, {
        method: "POST",
        body: { expectedRevision: revision, requestId: requestId.current.id },
        scope: "local",
      });
      requestId.current=null;
      if(accepted.run.retained===false){setError("The original accepted result expired. Click Run again to create a new request.");return;}
      go(base + "/runs/" + accepted.run.id,true);
    });
  const download = (kind: "export" | "report") =>
    action(async () => {
      const blob = await api<Blob>(base + `/runs/${id}/${kind}`, {
        binary: true,
        scope: "local",
      });
      if(alive.current)saveFile(blob, `region-lab-${id}.${kind === "report" ? "pdf" : "json"}`);
    });
  const input = (
    title: string,
    value: number,
    change: (v: number) => void,
    min = 0,
    max = 60000,
  ) => (
    <label>
      {title}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  );
  const queryError = [
    list.error,
    experiment.error,
    history.error,
    run.error,
    result.error,
    profiles.error,
  ].find(Boolean);
  const dirty =
    !!experiment.data &&
    (!!pendingDnsEdits || editorState.jsonBuffer.dirty ||
      name !== experiment.data.name ||
      description !== experiment.data.description ||
      canonicalJsonStringify(draft) !==
        canonicalJsonStringify(
          normalizeRegionalLayout(experiment.data.scenario as RegionLabScenario).document,
        ));
  useDraftProtection(view === "experiment" && !!dirty,()=>requestId.current!==null);
  const reloadLatest=(keepLocal:boolean)=>action(async()=>{
    const submitted={...latestLocalRef.current};
    const e=await api<any>(base+"/experiments/"+id,{scope:"local"});
    const current=latestLocalRef.current;
    const decision=classifyRevisionRecovery(submitted,current,keepLocal);
    if(!alive.current||decision === "ignore")return;
    const preserve=decision === "preserve";
    const key=submitted.owner+":"+e.id+":"+e.revision;
    skipLoadKeyRef.current=key;setLoaded(key);cache.setQueryData(["region",submitted.owner,"experiment",id],e);
    if(!preserve){dispatch({type:"LOAD_SCENARIO",scenario:e.scenario as RegionLabScenario});setName(e.name);setDescription(e.description);setPendingDnsEdits("");setFormEpoch(v=>v+1);}
    setRevisionConflict(false);requestId.current=null;
    setNotice(preserve?"Latest saved revision loaded for comparison. Your local edits were kept; review them before saving.":"Local changes discarded. Loaded the latest saved revision.");
  });
  const requestDiscard=()=>{if(window.confirm("Discard all unsaved local changes and reload the latest saved revision?"))void reloadLatest(false);};
  if (view !== "intro" && !authed)
    return (
      <div className="rl">
        <p role="status">Checking your session…</p>
      </div>
    );
  const queryStatus =
    (queryError && typeof queryError === "object" && "status" in queryError
      ? Number((queryError as { status?: unknown }).status)
      : null) || null;
  const uiState = classifyRegionLabUiState({
    online: isOnline,
    httpStatus: queryStatus,
    errorMessage: error || (queryError ? formatRegionLabError(queryError) : null),
    loading:
      (view === "experiments" && list.isPending) ||
      (view === "experiment" && experiment.isPending) ||
      (view === "run" && (run.isPending || (run.data?.status === "completed" && result.isPending))),
    empty:
      (view === "experiments" && !list.isPending && !list.data?.items?.length) ||
      (view === "experiment" && !history.isPending && !history.data?.items?.length),
    runStatus: view === "run" ? run.data?.status ?? null : null,
    isCurrentRevision: view === "run" ? result.data?.isCurrentRevision ?? null : null,
    dirty: view === "experiment" ? dirty : false,
  });
  return (
    <div
      className={`rl${view === "experiment" && studioTab === "canvas" ? " rl-studio-locked" : ""}`}
      ref={workspaceElementRef}
      data-rl-workspace-renders={0}
      data-rl-ui-state={uiState.kind}
    >
      <header className={`rl-nav${view !== "intro" ? " rl-nav-studio" : ""}`}>
        <Link className="rl-brand" href={base}>
          <span aria-hidden="true">◈</span> REGION LAB{" "}
          <small>by STRESSFORGE</small>
        </Link>
        <nav aria-label="Region Lab">
          <Link href="/dashboard" className="rl-nav-sf">
            <svg className="rl-sf-logo" width="15" height="17" viewBox="0 0 30 32" aria-hidden="true">
              <path
                d="m15 2 13 7-13 7L2 9Zm-13 14 13 7 13-7M2 23l13 7 13-7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>StressForge</span>
          </Link>
          <Link
            href={base + "/experiments"}
            className="rl-nav-link"
            aria-current={view === "experiments" || view === "experiment" || view === "run" ? "page" : undefined}
          >
            Experiments
          </Link>
          <Link href={base + "#guide"} className="rl-nav-link">
            Guide
          </Link>
          <a
            href="/guides/region-lab-user-manual.pdf"
            target="_blank"
            rel="noopener noreferrer"
            className="rl-nav-link rl-nav-manual"
          >
            Manual (PDF)
          </a>
        </nav>
        <TopBarUtilities
          pathname={pathname || base}
          showNewDesign={false}
          loginHref="/login?next=%2Fregion-lab%2Fexperiments"
        />
      </header>
      <div className={`rl-body${view === "experiment" ? " rl-body-studio" : view === "run" ? " rl-body-run" : view === "experiments" ? " rl-body-dash" : ""}`}>
        {!isOnline && (
          <div className="rl-notice rl-state-banner rl-state-offline" role="alert">
            <span className="rl-state-tag">{uiState.symbol}</span>{" "}
            {uiState.summary}
          </div>
        )}
        {notice && <div className="rl-notice" role="status">{notice}</div>}
        {(error || queryError) && (
          <div
            className={`rl-notice rl-state-banner${uiState.kind === "forbidden" ? " rl-state-forbidden" : " rl-state-error"}`}
            role={uiState.kind === "forbidden" || uiState.kind === "failed" ? "alert" : "status"}
          >
            <span className="rl-state-tag">{uiState.label}</span>{" "}
            {error || (queryError ? formatRegionLabError(queryError) : "Could not load this view.")}{" "}
            {queryError && uiState.kind !== "forbidden" && (
              <button
                onClick={() => {
                  void cache.invalidateQueries({ queryKey: ["region", owner] });
                }}
              >
                Retry
              </button>
            )}
          </div>
        )}
        {view === "intro" ? (
          <>
            <RegionLabScrollFx />
            <section className="rl-hero rl-intro-hero">
              <RegionLabUiverseCard>
                <p className="rl-eyebrow">CAPACITY / GEOGRAPHY / RESILIENCE</p>
                <h1>
                  Distance changes
                  <br />
                  the design.
                </h1>
                <p>
                  Explore where requests travel, how capacity fills and what
                  happens while a region’s failure is still being detected.
                </p>
                <div className="rl-actions">
                  <Link className="rl-primary" href={base + "/experiments"}>
                    Open the lab
                  </Link>
                  <a href="#guide">Understand the model ↓</a>
                  <a
                    href="/guides/region-lab-user-manual.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rl-hero-manual"
                  >
                    User manual (PDF)
                  </a>
                </div>
                <p className="rl-caption">
                  Seeded event simulation · private experiments · explicit
                  assumptions
                </p>
                <a href="#live-model" className="rl-fx rl-scroll-cue">
                  <span className="rl-fx rl-scroll-cue-dot" aria-hidden="true" />
                  <span>Scroll to explore the live model</span>
                  <span className="rl-fx rl-scroll-cue-arrow" aria-hidden="true">↓</span>
                </a>
              </RegionLabUiverseCard>
              <RegionLabHeroIsometric />
            </section>

            <RegionLabLifecycleStage />

            <div className="rl-cards rl-fx rl-reveal">
              {[
                [
                  "01",
                  "Declare the system",
                  "Choose regions, component profiles, traffic, routing and targets. Every profile carries its assumptions.",
                ],
                [
                  "02",
                  "Run a controlled outage",
                  "Test baseline and outage with the same seed. Detection and switching take real simulated time.",
                ],
                [
                  "03",
                  "Inspect the evidence",
                  "Read each recorded repetition, regional outcomes, component queues and arrival-cohort timelines.",
                ],
              ].map(([n, title, text]) => (
                <article key={n} className="rl-fx rl-step-card">
                  <span className="rl-eyebrow">{n}</span>
                  <h2>{title}</h2>
                  <p>{text}</p>
                </article>
              ))}
            </div>

            <section className="rl-panel rl-fx rl-reveal" id="guide">
              <p className="rl-eyebrow">KNOW THE BOUNDARY</p>
              <h2>A model you can inspect.</h2>
              <p>
                Reference and custom profiles are assumptions, not measured
                cloud hardware. Region Lab models service pools, directed
                bandwidth and propagation, explicit route candidates, detection
                clocks, queues and ordered replica application. It does not
                model database promotion, partitions or cold
                caches.
              </p>
              <p>
                Errors count failed original requests. p95 needs 1,000
                successful observations; p99 needs 10,000. Missing evidence
                remains unavailable. Histograms are captured during execution;
                older runs never gain invented samples.
              </p>
              <p>
                Paired sides share inputs and seeds. Comparison reports
                mismatched foundations instead of subtracting incompatible
                numbers.
              </p>
              <div className="rl-manual-actions">
                <a
                  href="/guides/region-lab-user-manual.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rl-primary rl-manual-link"
                >
                  Open User Manual (PDF)
                </a>
                <a
                  href="/guides/region-lab-user-manual.pdf"
                  download="StressForge-Region-Lab-User-Manual.pdf"
                  className="rl-manual-btn"
                >
                  Download PDF guide
                </a>
                <Link href="/evaluation/simulator">
                  Read existing simulator evidence ↗
                </Link>
              </div>
            </section>
          </>
        ) : view === "experiments" ? (() => {
          const previewScenarios = previews.data?.scenarios ?? {};
          const previewFailures = previews.data?.failed ?? {};
          const enriched = experimentItems.map((e: any) => {
            const key = `${e.id}:${e.revision}`;
            const previewScenario = previewScenarios[key] ?? null;
            const rawScenario = (e.scenario ?? previewScenario ?? null) as RegionLabScenario | null;
            const scenario = rawScenario ? normalizeRegionalLayout(rawScenario).document : null;
            const schemaVersion: 1 | 2 | null =
              e.schemaVersion === 1 || e.schemaVersion === 2
                ? e.schemaVersion
                : scenario?.schemaVersion === 1 || scenario?.schemaVersion === 2
                  ? scenario.schemaVersion
                  : null;
            const nodeCount: number | null =
              typeof e.nodeCount === "number"
                ? e.nodeCount
                : scenario?.graph?.nodes?.length ?? null;
            const edgeCount: number | null =
              typeof e.edgeCount === "number"
                ? e.edgeCount
                : scenario?.graph?.edges?.length ?? null;
            const regions: string[] =
              Array.isArray(e.regions) && e.regions.length > 0
                ? e.regions
                : scenario?.regions ?? [];
            const baselineRps: number | null =
              typeof e.baselineRps === "number"
                ? e.baselineRps
                : typeof scenario?.workload?.baselineRps === "number"
                  ? scenario.workload.baselineRps
                  : null;
            const previewFailed = !rawScenario && Boolean(previewFailures[key]);
            return {
              ...e,
              scenario,
              schemaVersion,
              nodeCount,
              edgeCount,
              regions,
              baselineRps,
              previewFailed,
              previewLoading: !rawScenario && !previewFailed && Boolean(previews.isPending),
            };
          });

          const serverSummary = list.data?.summary ?? null;
          const hasServerTotals =
            typeof list.data?.totalCount === "number" &&
            typeof list.data?.filteredCount === "number";
          const isFiltered = Boolean(trimmedExpSearch) || expSchema !== "all";

          // Trust server-side filtering and ordering when the server provides authoritative totals.
          // Fall back to loaded-page filtering only for legacy responses omitting summary/totals,
          // and never count missing/failed previews as V1.
          const visibleItems = hasServerTotals
            ? enriched
            : (() => {
                const needle = trimmedExpSearch.toLowerCase();
                return enriched
                  .filter((e) => {
                    if (expSchema === "v2" && e.schemaVersion !== 2) return false;
                    if (expSchema === "v1" && e.schemaVersion !== 1) return false;
                    if (!needle) return true;
                    return (
                      String(e.name ?? "").toLowerCase().includes(needle) ||
                      String(e.description ?? "").toLowerCase().includes(needle)
                    );
                  })
                  .sort((a, b) => {
                    if (expSort === "name") {
                      const cmp = String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase());
                      return cmp !== 0 ? cmp : String(a.name).localeCompare(String(b.name));
                    }
                    if (expSort === "revision") return (Number(b.revision) || 0) - (Number(a.revision) || 0);
                    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
                  });
              })();

          const totalExperiments = serverSummary ? Number(serverSummary.totalExperiments) : enriched.length;
          const totalRevisions = serverSummary
            ? Number(serverSummary.totalRevisions)
            : enriched.reduce((sum, e) => sum + (Number(e.revision) || 0), 0);
          const knownTopologyItems = enriched.filter((e) => e.nodeCount !== null && e.edgeCount !== null);
          const totalNodes = serverSummary
            ? Number(serverSummary.totalNodes)
            : knownTopologyItems.reduce((sum, e) => sum + (e.nodeCount ?? 0), 0);
          const totalEdges = serverSummary
            ? Number(serverSummary.totalEdges)
            : knownTopologyItems.reduce((sum, e) => sum + (e.edgeCount ?? 0), 0);
          const knownSchemaCount = serverSummary
            ? Number(serverSummary.totalExperiments)
            : enriched.filter((e) => e.schemaVersion === 1 || e.schemaVersion === 2).length;
          const v2Count = serverSummary
            ? Number(serverSummary.v2Count)
            : enriched.filter((e) => e.schemaVersion === 2).length;
          const v2Pct = knownSchemaCount > 0 ? Math.round((v2Count / knownSchemaCount) * 100) : 0;
          const accountTotal = hasServerTotals ? Number(list.data.totalCount) : enriched.length;
          const matchingTotal = hasServerTotals ? Number(list.data.filteredCount) : visibleItems.length;
          const countLabel = hasServerTotals
            ? isFiltered || list.data?.nextCursor || cursor
              ? `Showing ${visibleItems.length} of ${matchingTotal} matching${matchingTotal !== accountTotal ? ` (${accountTotal} total)` : ""}`
              : `${accountTotal} ${accountTotal === 1 ? "experiment" : "experiments"}`
            : `${visibleItems.length}${visibleItems.length !== enriched.length ? ` of ${enriched.length}` : ""} ${visibleItems.length === 1 ? "experiment" : "experiments"} on page`;

          return (
            <div className="rl-dash-shell">
              <div className="rl-dash-header-group">
                <nav className="rl-dash-crumbs" aria-label="Breadcrumb">
                  <Link href={base}>Region Lab</Link>
                  <span aria-hidden="true">/</span>
                  <span className="rl-dash-crumb-cur" aria-current="page">
                    Experiments
                  </span>
                </nav>
                <div className="rl-dash-head">
                  <div className="rl-dash-title">
                    <p className="rl-eyebrow">REGION LAB DASHBOARD</p>
                    <h1>Your experiments</h1>
                    <p className="rl-dash-lede">
                      Saved regional architectures, revision history, and simulation structures belonging to your account.
                    </p>
                  </div>
                  <div className="rl-actions rl-dash-actions">
                    <a
                      href="/guides/region-lab-user-manual.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rl-dash-action-link"
                    >
                      User manual (PDF)
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowProfiles(!showProfiles)}
                      aria-expanded={showProfiles}
                    >
                      Profile catalog
                    </button>
                    <button
                      type="button"
                      className="rl-primary"
                      onClick={() => {
                        createNameInputRef.current?.scrollIntoView({ block: "center" });
                        createNameInputRef.current?.focus();
                      }}
                    >
                      + New experiment
                    </button>
                  </div>
                </div>
                {user && (
                  <p className="rl-dash-identity">
                    Signed in as {user.displayName}
                    {user.email ? ` (${user.email})` : ""}.
                  </p>
                )}
              </div>

              <div className="rl-dash-readouts" aria-label="Region Lab workspace summary">
                <section className="rl-dash-readout">
                  <div className="rl-dash-readout-top">
                    <span>EXPERIMENTS</span>
                    <em className="rl-dash-readout-tag">{serverSummary ? "ACCOUNT" : "PAGE"}</em>
                  </div>
                  <strong>{list.isPending || list.error ? "—" : totalExperiments}</strong>
                  <small>{serverSummary ? "Across your account" : "On loaded page"}</small>
                </section>
                <section className="rl-dash-readout">
                  <div className="rl-dash-readout-top">
                    <span>SAVED REVISIONS</span>
                    <em className="rl-dash-readout-tag">IMMUTABLE</em>
                  </div>
                  <strong>{list.isPending || list.error ? "—" : totalRevisions}</strong>
                  <small>{serverSummary ? "Version snapshots retained" : "On loaded page"}</small>
                </section>
                <section className="rl-dash-readout">
                  <div className="rl-dash-readout-top">
                    <span>TOPOLOGY SCALE</span>
                    <em className="rl-dash-readout-tag">NODES / EDGES</em>
                  </div>
                  <strong>
                    {!list.isPending && !list.error && (serverSummary || knownTopologyItems.length > 0) ? (
                      <>
                        {totalNodes}
                        <small className="rl-dash-unit">nodes</small>
                        <span className="rl-dash-sep" aria-hidden="true">
                          /
                        </span>
                        {totalEdges}
                        <small className="rl-dash-unit">edges</small>
                      </>
                    ) : (
                      "—"
                    )}
                  </strong>
                  <small>
                    {serverSummary
                      ? "Across all saved experiments"
                      : `Across ${knownTopologyItems.length} loaded ${knownTopologyItems.length === 1 ? "preview" : "previews"}`}
                  </small>
                </section>
                <section className="rl-dash-readout">
                  <div className="rl-dash-readout-top">
                    <span>V2 POLICY SCENARIOS</span>
                    <em className="rl-dash-readout-tag">SCHEMA V2</em>
                  </div>
                  <strong>
                    {!list.isPending && !list.error && (serverSummary || knownSchemaCount > 0) ? (
                      <>
                        {v2Count}
                        <small className="rl-dash-unit">/ {knownSchemaCount}</small>
                      </>
                    ) : (
                      "—"
                    )}
                  </strong>
                  <div className="rl-dash-meter" aria-hidden="true">
                    <div className="rl-dash-meter-fill" style={{ width: `${v2Pct}%` }} />
                  </div>
                  <small>
                    {serverSummary
                      ? "Pools, breakers, retries & scaling"
                      : "Among loaded items with known schema"}
                  </small>
                </section>
              </div>

              {showProfiles && (
                <section className="rl-panel rl-dash-card">
                  <div className="rl-dash-section-head">
                    <div>
                      <h2>Operator assumptions</h2>
                      <p className="rl-dash-sub">
                        These profiles are uncalibrated. Custom profiles record your own assumptions.
                      </p>
                    </div>
                    <button type="button" onClick={() => setShowProfiles(false)}>
                      Close catalog
                    </button>
                  </div>
                  <JsonTable rows={profiles.data?.items ?? []} />
                </section>
              )}

              <section className="rl-dash-section" aria-label="Create an experiment">
                <div className="rl-dash-band-head">
                  <h2>Create an experiment</h2>
                  <span className="rl-dash-band-hint">
                    Starter two-region blueprint · us-east, eu-west · editable before first run
                  </span>
                </div>
                <div className="rl-dash-composer">
                  <div className="rl-dash-composer-preview">
                    <div className="rl-dash-composer-stage">
                      <RegionTopologyPreview
                        scenario={starterPreview}
                        title="Starter two-region blueprint"
                      />
                    </div>
                    <span className="rl-dash-composer-caption">
                      STARTER BLUEPRINT · 2 REGIONS · SHARED PRIMARY DB
                    </span>
                  </div>
                  <div className="rl-dash-composer-form">
                    <div className="rl-dash-composer-fields">
                      <label>
                        Name
                        <input
                          ref={createNameInputRef}
                          maxLength={100}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </label>
                      <label>
                        Description
                        <textarea
                          rows={2}
                          maxLength={2000}
                          placeholder="Optional goals, outage assumptions, or traffic notes"
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="rl-dash-composer-actions">
                      <p className="rl-dash-composer-note">
                        Starts with two regions (<code>us-east</code>, <code>eu-west</code>) and a shared primary DB.
                      </p>
                      <button
                        className="rl-primary rl-dash-create-btn"
                        disabled={busy || !name.trim()}
                        onClick={create}
                      >
                        Create private experiment
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="rl-dash-gallery" aria-label="Recent experiments">
                <div className="rl-dash-band-head rl-dash-gallery-head">
                  <div className="rl-dash-toolbar-title">
                    <h2>Recent experiments</h2>
                    {!list.isPending && !list.error && (
                      <span className="rl-dash-count">{countLabel}</span>
                    )}
                  </div>
                  <div className="rl-dash-filters">
                    <input
                      type="search"
                      aria-label="Search experiments"
                      className="rl-dash-search"
                      placeholder="Filter by name or description…"
                      value={expSearch}
                      onChange={(e) => {
                        setCursor(null);
                        setExpSearch(e.target.value);
                      }}
                    />
                    <select
                      aria-label="Sort experiments"
                      className="rl-dash-sort"
                      value={expSort}
                      onChange={(e) => {
                        setCursor(null);
                        setExpSort(e.target.value as "updated" | "name" | "revision");
                      }}
                    >
                      <option value="updated">Recently updated</option>
                      <option value="name">Name (A–Z)</option>
                      <option value="revision">Highest revision</option>
                    </select>
                    <div className="rl-dash-segmented" role="group" aria-label="Filter by schema version">
                      {(["all", "v2", "v1"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          className={`rl-dash-seg-btn${expSchema === mode ? " rl-dash-seg-btn-active" : ""}`}
                          aria-pressed={expSchema === mode}
                          onClick={() => {
                            setCursor(null);
                            setExpSchema(mode);
                          }}
                        >
                          {mode === "all" ? "All" : mode.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {list.isPending ? (
                  <div className="rl-panel rl-dash-card">
                    <p role="status">Loading experiments…</p>
                  </div>
                ) : list.error ? (
                  <div className="rl-panel rl-dash-card rl-dash-empty" role="alert">
                    <h3>Could not load experiments</h3>
                    <p>{formatRegionLabError(list.error)}</p>
                    <button
                      type="button"
                      onClick={() => {
                        void list.refetch();
                      }}
                    >
                      Retry
                    </button>
                  </div>
                ) : accountTotal === 0 && !isFiltered ? (
                  <div className="rl-panel rl-dash-card rl-dash-empty">
                    <h3>Your first regional experiment starts here</h3>
                    <p>
                      No experiments yet. Use the starter blueprint above to launch a two-region architecture.
                    </p>
                  </div>
                ) : !visibleItems.length ? (
                  <div className="rl-panel rl-dash-card rl-dash-empty">
                    <h3>No matching experiments</h3>
                    <p>Try clearing your search or schema filter.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCursor(null);
                        setExpSearch("");
                        setExpSchema("all");
                      }}
                    >
                      Clear filters
                    </button>
                  </div>
                ) : (
                  <div className="rl-exp-grid">
                    {visibleItems.map((e: any) => {
                      const sc = e.scenario as RegionLabScenario | null;
                      const nodeCount = e.nodeCount as number | null;
                      const edgeCount = e.edgeCount as number | null;
                      const regions = (e.regions ?? []) as string[];
                      const isV2 = e.schemaVersion === 2;
                      const hasSchema = e.schemaVersion === 1 || e.schemaVersion === 2;
                      const rps = e.baselineRps as number | null;
                      return (
                        <article
                          className="rl-exp-card"
                          key={e.id}
                          onClick={() => {
                            if (expClickTimerRef.current) window.clearTimeout(expClickTimerRef.current);
                            expClickTimerRef.current = window.setTimeout(() => {
                              expClickTimerRef.current = null;
                              setSelectedExp(e);
                            }, 220);
                          }}
                          onDoubleClick={() => {
                            if (expClickTimerRef.current) {
                              window.clearTimeout(expClickTimerRef.current);
                              expClickTimerRef.current = null;
                            }
                            setSelectedExp(null);
                            go(base + "/experiments/" + e.id);
                          }}
                        >
                          <div
                            className="rl-exp-card-link"
                            role="button"
                            tabIndex={0}
                            onKeyDown={(ev) => {
                              if (ev.key === "Enter") {
                                ev.preventDefault();
                                go(base + "/experiments/" + e.id);
                              } else if (ev.key === " ") {
                                ev.preventDefault();
                                setSelectedExp(e);
                              }
                            }}
                          >
                            <div className="rl-exp-preview-wrap">
                              <RegionTopologyPreview
                                scenario={sc}
                                title={e.name}
                                loading={e.previewLoading}
                                failed={e.previewFailed}
                              />
                            </div>
                            <div className="rl-exp-card-body">
                              <div className="rl-exp-card-head">
                                <span className="rl-exp-regions">
                                  {regions.length
                                    ? regions.join(" / ")
                                    : e.previewFailed
                                      ? "Preview unavailable"
                                      : "Pending preview"}
                                </span>
                                {hasSchema && (
                                  <span className={`rl-exp-badge${isV2 ? " rl-exp-badge-v2" : ""}`}>
                                    {isV2 ? "V2 POLICIES" : "V1"}
                                  </span>
                                )}
                              </div>
                              <h3 className="rl-exp-card-title">{e.name}</h3>
                              {e.description && (
                                <p className="rl-exp-card-desc" title={e.description}>
                                  {e.description}
                                </p>
                              )}
                              <div className="rl-exp-specs">
                                <div className="rl-exp-spec">
                                  <span>TOPOLOGY</span>
                                  <strong>
                                    {nodeCount !== null && edgeCount !== null
                                      ? `${nodeCount}n / ${edgeCount}e`
                                      : "—"}
                                  </strong>
                                </div>
                                <div className="rl-exp-spec">
                                  <span>BASELINE</span>
                                  <strong>
                                    {typeof rps === "number"
                                      ? `${Math.round(rps).toLocaleString("en-US")} rps`
                                      : "—"}
                                  </strong>
                                </div>
                                <div className="rl-exp-spec">
                                  <span>REVISION</span>
                                  <strong>Rev {e.revision}</strong>
                                </div>
                              </div>
                            </div>
                            <div className="rl-exp-card-footer">
                              <span className="rl-exp-card-engine">
                                {e.calibration ?? "uncalibrated"} ·{" "}
                                {new Date(e.updatedAt).toLocaleDateString()}
                              </span>
                              <span className="rl-exp-card-open">Double-click for studio</span>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                {selectedExp && (
                  <div
                    className="rl-action-backdrop"
                    role="dialog"
                    aria-modal="true"
                    aria-label={`${selectedExp.name} quick actions`}
                    onClick={() => setSelectedExp(null)}
                  >
                    <div
                      className="rl-action-spotlight"
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <ActionNode
                        pinnedOpen
                        title={selectedExp.name}
                        description={
                          selectedExp.description ||
                          `Revision ${selectedExp.revision} · ${(selectedExp.regions?.length ? selectedExp.regions : selectedExp.scenario?.regions ?? []).join(" / ") || "Regional topology"}`
                        }
                        actionLabels={{
                          link: "Copy experiment link",
                          add: "Run new simulation",
                          copy: "Duplicate experiment",
                          settings: "Open experiment console",
                        }}
                        onCardDoubleClick={() => {
                          const targetId = selectedExp.id;
                          setSelectedExp(null);
                          go(base + "/experiments/" + targetId);
                        }}
                        onAction={(actionId: ActionNodeActionId) => {
                          const target = selectedExp;
                          setSelectedExp(null);
                          if (actionId === "link") {
                            const url = `${window.location.origin}${base}/experiments/${target.id}`;
                            navigator.clipboard?.writeText(url).catch(() => {});
                            setNotice(`Copied link for "${target.name}"`);
                          } else if (actionId === "add") {
                            void action(async () => {
                              const accepted = await api<any>(`${base}/experiments/${target.id}/runs`, {
                                method: "POST",
                                body: { expectedRevision: target.revision, requestId: crypto.randomUUID() },
                                scope: "local",
                              });
                              if (accepted?.run?.id) {
                                go(`${base}/runs/${accepted.run.id}`, true);
                              }
                            });
                          } else if (actionId === "copy") {
                            void action(async () => {
                              let scenarioToCopy = target.scenario;
                              if (!scenarioToCopy) {
                                const full = await api<any>(`${base}/experiments/${target.id}`, { scope: "local" });
                                scenarioToCopy = full?.scenario ?? seed;
                              }
                              const cloned = await api<any>(`${base}/experiments`, {
                                method: "POST",
                                body: {
                                  name: `${target.name} (Copy)`,
                                  description: target.description ?? "",
                                  scenario: scenarioToCopy,
                                },
                                scope: "local",
                              });
                              await cache.invalidateQueries({ queryKey: ["region", owner] });
                              go(`${base}/experiments/${cloned.id}`);
                            });
                          } else if (actionId === "settings") {
                            go(`${base}/experiments/${target.id}`);
                          }
                        }}
                      />
                    </div>
                  </div>
                )}

                {(cursor || list.data?.nextCursor) && (
                  <div className="rl-actions rl-dash-pager">
                    {cursor && (
                      <button onClick={() => setCursor(null)}>
                        {expSort === "updated" ? "Newest" : "First page"}
                      </button>
                    )}
                    {list.data?.nextCursor && (
                      <button onClick={() => setCursor(list.data.nextCursor)}>
                        {expSort === "updated" ? "Older experiments" : "Next page"}
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          );
        })() : view === "experiment" ? (
          <>
            <div className="rl-studio-header">
              <div className="rl-studio-title">
                <h1>{experiment.data?.name ?? "Experiment"}</h1>
                <div className="rl-studio-meta">
                  <span
                    className={`rl-studio-rev-pill${dirty ? " rl-studio-rev-pill-dirty" : ""}`}
                    title={`schemaVersion ${draft.schemaVersion} · uncalibrated assumptions`}
                  >
                    <span className="rl-studio-rev-dot" aria-hidden="true" />
                    Rev {experiment.data?.revision ?? "…"} · {dirty ? "Unsaved" : "Saved"}
                  </span>
                  {dirty && (
                    <span role="status" className="rl-studio-dirty">
                      {pendingDnsEdits ? "Apply or discard DNS edits first. " : ""}
                      <button
                        type="button"
                        className="rl-btn-compact"
                        disabled={busy}
                        onClick={requestDiscard}
                      >
                        Discard local changes
                      </button>
                    </span>
                  )}
                </div>
              </div>
              <div className="rl-actions">
                <button
                  disabled={busy || !experiment.data || !dirty || !name.trim() || !saveRunAllowed}
                  title={!saveRunAllowed ? (saveBlockReason ?? undefined) : undefined}
                  onClick={persist}
                >
                  Save revision
                </button>
                <button
                  className="rl-primary"
                  disabled={busy || !experiment.data || dirty || !saveRunAllowed}
                  title={!saveRunAllowed ? (saveBlockReason ?? undefined) : undefined}
                  onClick={submit}
                >
                  Run saved revision
                </button>
              </div>
            </div>
            {revisionConflict&&<section className="rl-panel" role="alert"><h2>A newer saved revision exists</h2><p>Your local draft is intact. Load the latest saved revision before deciding which changes to keep.</p><div className="rl-actions"><button disabled={busy} onClick={()=>void reloadLatest(true)}>Load latest, keep local edits</button><button disabled={busy} onClick={requestDiscard}>Discard local changes and load latest</button></div></section>}
            {experiment.isPending ? (
              <p role="status">Loading configuration…</p>
            ) : (
              experiment.data && (
                <>
                  {(() => {
                    const policyCount =
                      (draft.extensions?.autoscaleControllers?.length ?? 0) +
                      (draft.extensions?.retryBudgets?.length ?? 0) +
                      (draft.extensions?.dnsFailover?.enabled ? 1 : 0);
                    const runCount = history.data?.items?.length ?? 0;
                    const tabs: ReadonlyArray<{
                      id: "canvas" | "workload" | "policies" | "runs" | "json";
                      label: string;
                      badge?: string;
                      warn?: boolean;
                    }> = [
                      { id: "canvas", label: "Edit" },
                      { id: "workload", label: "Workload & Outage", badge: draft.outage ? "Outage" : undefined },
                      {
                        id: "policies",
                        label: "Policies (V2)",
                        badge: pendingDnsEdits ? "Unapplied" : policyCount > 0 ? String(policyCount) : undefined,
                        warn: Boolean(pendingDnsEdits),
                      },
                      { id: "runs", label: "Runs", badge: runCount > 0 ? String(runCount) : undefined },
                      {
                        id: "json",
                        label: "Scenario JSON",
                        badge: editorState.jsonBuffer.dirty ? "Unapplied" : undefined,
                        warn: editorState.jsonBuffer.dirty,
                      },
                    ];
                    return (
                      <div
                        className="rl-studio-tabs"
                        role="tablist"
                        aria-label="Experiment workspace sections"
                        onKeyDown={(e) => {
                          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                          e.preventDefault();
                          const idx = tabs.findIndex((t) => t.id === studioTab);
                          const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
                          setStudioTab(next.id);
                          document.getElementById(`rl-tab-${next.id}`)?.focus();
                        }}
                      >
                        {tabs.map((t) => (
                          <button
                            key={t.id}
                            id={`rl-tab-${t.id}`}
                            type="button"
                            role="tab"
                            aria-selected={studioTab === t.id}
                            aria-controls={`rl-tabpanel-${t.id}`}
                            tabIndex={studioTab === t.id ? 0 : -1}
                            className={`rl-studio-tab${studioTab === t.id ? " rl-studio-tab-active" : ""}`}
                            onClick={() => setStudioTab(t.id)}
                          >
                            <span>{t.label}</span>
                            {t.badge && (
                              <span className={`rl-tab-badge${t.warn ? " rl-tab-badge-warn" : ""}`}>
                                {t.badge}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <div
                    id="rl-tabpanel-canvas"
                    className="rl-tabpanel-canvas"
                    role="tabpanel"
                    aria-labelledby="rl-tab-canvas"
                    hidden={studioTab !== "canvas"}
                  >
                    <RegionalCanvas
                      state={editorState}
                      dispatch={dispatch}
                      onRequestDeleteNode={(nodeId) => setPendingDeleteNodeId(nodeId)}
                      isLoadActive={busy}
                      onBaselineRpsChange={(rps) => update((s) => (s.workload.baselineRps = rps))}
                      inspector={
                        <details className="rl-inspector-fold" open>
                          <summary>Component and connection properties</summary>
                          <div className="rl-properties-scroll">
                            <RegionPropertiesPanel
                              state={editorState}
                              dispatch={dispatch}
                              pendingDeleteNodeId={pendingDeleteNodeId}
                              onPendingDeleteNodeIdChange={setPendingDeleteNodeId}
                            />
                          </div>
                        </details>
                      }
                    />
                  </div>

                  <div
                    id="rl-tabpanel-workload"
                    role="tabpanel"
                    aria-labelledby="rl-tab-workload"
                    hidden={studioTab !== "workload"}
                    className="rl-studio-grid"
                  >
                    <section className="rl-panel">
                      <h2>Workload & targets</h2>
                      <label>
                        Name
                        <input
                          value={name}
                          maxLength={100}
                          onChange={(e) => setName(e.target.value)}
                        />
                      </label>
                      <div className="rl-fields">
                        {input(
                          "Baseline requests/s",
                          draft.workload.baselineRps,
                          (v) => update((s) => (s.workload.baselineRps = v)),
                          0,
                          20000,
                        )}
                        {input(
                          "Test seconds",
                          draft.workload.durationSeconds,
                          (v) =>
                            update((s) => {
                              s.workload.durationSeconds = v;
                              s.workload.schedule.at(-1).atSeconds = v;
                            }),
                          10,
                          3600,
                        )}
                        {input(
                          "Warmup seconds",
                          draft.workload.warmupSeconds,
                          (v) => update((s) => (s.workload.warmupSeconds = v)),
                          0,
                          REGION_LAB_LIMITS.maxWarmupSeconds,
                        )}
                        {input(
                          "p95 target (ms)",
                          draft.targets.p95Ms,
                          (v) => update((s) => (s.targets.p95Ms = v)),
                          1,
                        )}
                        {input(
                          "Error budget (%)",
                          draft.targets.errorBudgetRatio * 100,
                          (v) =>
                            update(
                              (s) => (s.targets.errorBudgetRatio = v / 100),
                            ),
                          0,
                          100,
                        )}
                        {input(
                          "Seed",
                          draft.runOptions.seed,
                          (v) => update((s) => (s.runOptions.seed = v)),
                          0,
                          4294967295,
                        )}
                        {input(
                          "Repetitions",
                          draft.runOptions.repetitions,
                          (v) => update((s) => (s.runOptions.repetitions = v)),
                          1,
                          5,
                        )}
                        <label>
                          Run mode
                          <select
                            value={draft.runOptions.mode}
                            onChange={(e) =>
                              update(
                                (s) => (s.runOptions.mode = e.target.value),
                              )
                            }
                          >
                            <option value="baseline">Baseline</option>
                            <option value="outage" disabled={!draft.outage}>
                              Outage
                            </option>
                            <option value="paired" disabled={!draft.outage}>
                              Paired
                            </option>
                          </select>
                        </label>
                      </div>
                      <p className="rl-caption">
                        The total rate is allocated by regional and operation
                        shares, never duplicated for each origin.
                      </p>
                    </section>
                  <section className="rl-panel">
                    <h2>Outage plan</h2>
                    <label className="rl-check">
                      <input
                        aria-label="Enable deployment outage"
                        type="checkbox"
                        checked={!!draft.outage}
                        onChange={(e) =>
                          update((s) => {
                            const node =
                              s.graph.nodes.find(
                                (n: any) =>
                                  n.type === "app" && n.region === s.regions[1],
                              ) ??
                              s.graph.nodes.find((n: any) => n.type === "app");
                            if (e.target.checked && node) {
                              s.outage = {
                                id: "deployment_outage",
                                scope: "application_deployment",
                                region: node.region,
                                affectedNodeIds: [node.id],
                                startSeconds: 3,
                                durationSeconds: Math.min(
                                  6,
                                  s.workload.durationSeconds - 3,
                                ),
                                inFlightPolicy: "abort_at_failed_node",
                              };
                              s.runOptions.mode = "paired";
                            } else {
                              s.outage = null;
                              s.runOptions.mode = "baseline";
                            }
                          })
                        }
                      />
                      Enable deployment outage
                    </label>
                    <p>
                      Compare healthy and outage sides with the same inputs and
                      seed. A failed deployment is not immediately observed by
                      the router.
                    </p>
                    {draft.outage && (
                      <>
                        <div className="rl-fields">
                          <label>
                            Outage target
                            <select
                              aria-label="Outage target"
                              value={draft.outage.affectedNodeIds[0]}
                              onChange={(e) =>
                                update((s) => {
                                  const node = s.graph.nodes.find(
                                    (n: any) => n.id === e.target.value,
                                  );
                                  s.outage.region = node.region;
                                  s.outage.affectedNodeIds = [node.id];
                                })
                              }
                            >
                              {draft.graph.nodes
                                .filter((n: any) =>
                                  [
                                    "app",
                                    "lb",
                                    "gateway",
                                    "cache",
                                    "worker",
                                  ].includes(n.type),
                                )
                                .map((n: any) => (
                                  <option value={n.id} key={n.id}>
                                    {n.label} · {n.region}
                                  </option>
                                ))}
                            </select>
                          </label>
                          {input(
                            "Outage starts (seconds)",
                            draft.outage.startSeconds,
                            (v) => update((s) => (s.outage.startSeconds = v)),
                            0,
                            draft.workload.durationSeconds,
                          )}
                          {input(
                            "Outage duration (seconds)",
                            draft.outage.durationSeconds,
                            (v) =>
                              update((s) => (s.outage.durationSeconds = v)),
                            1,
                            3600,
                          )}
                        </div>
                        <p className="rl-caption">
                          This control selects one deployment. Advanced JSON
                          supports a subset of deployments in one region.
                          Database promotion and network partitions are
                          unsupported.
                        </p>
                      </>
                    )}
                    <details>
                      <summary>Route candidates and observation clocks</summary>
                      {draft.routing.map((route: any, index: number) => (
                        <fieldset
                          className="rl-route"
                          key={route.originRegion + route.operationId}
                        >
                          <legend>
                            {route.originRegion} · {route.operationId}
                          </legend>
                          <p>
                            Policy: {route.policy}. Primary:{" "}
                            {route.primaryEntryNodeId}. Fallback order:{" "}
                            {route.fallbackEntryNodeIds.join(" → ") || "none"}.
                          </p>
                          <div className="rl-fields">
                            {input(
                              "Detection ms · " +
                                route.originRegion +
                                " " +
                                route.operationId,
                              route.detectionMs,
                              (v) =>
                                update(
                                  (s) => (s.routing[index].detectionMs = v),
                                ),
                              0,
                            )}
                            {input(
                              "Switch ms · " +
                                route.originRegion +
                                " " +
                                route.operationId,
                              route.switchMs,
                              (v) =>
                                update((s) => (s.routing[index].switchMs = v)),
                              0,
                            )}
                            {input(
                              "Failback ms · " +
                                route.originRegion +
                                " " +
                                route.operationId,
                              route.failbackMs,
                              (v) =>
                                update(
                                  (s) => (s.routing[index].failbackMs = v),
                                ),
                              0,
                            )}
                          </div>
                          <label className="rl-check">
                            <input
                              type="checkbox"
                              checked={route.returnOnRecovery}
                              onChange={(e) =>
                                update(
                                  (s) =>
                                    (s.routing[index].returnOnRecovery =
                                      e.target.checked),
                                )
                              }
                            />
                            Return to the primary after observed recovery
                          </label>
                        </fieldset>
                      ))}
                    </details>
                  </section>
                  </div>

                  <div
                    id="rl-tabpanel-policies"
                    role="tabpanel"
                    aria-labelledby="rl-tab-policies"
                    hidden={studioTab !== "policies"}
                    className="rl-studio-stack"
                  >
                  <AutoscalingControls scenario={editorState.document} onCommand={dispatch} />
                  <DnsControls key={owner+":"+id+":"+formEpoch+":"+JSON.stringify(editorState.document.schemaVersion===2?editorState.document.extensions?.dnsFailover??null:null)} scenario={editorState.document} onCommand={dispatch} onPendingEdit={setPendingDnsEdits}/>
                  <section className="rl-panel" aria-label="Shared retry budgets">
                    <div className="rl-retry-header">
                      <div>
                        <h2>Shared retry budgets (M3c · uncalibrated model)</h2>
                        <p className="rl-caption">
                          Token-bucket retry caps across global, regional, or per-operation scopes. Overlapping budgets
                          require all matching buckets to have ≥ 1 token (atomic all-or-nothing deduction); the most
                          specific scope owns deterministic backoff jitter (operation &gt; region &gt; global).
                        </p>
                      </div>
                      {draft.schemaVersion === 2 && (
                        <button
                          type="button"
                          disabled={
                            (draft.extensions?.retryBudgets?.length ?? 0) >= M3C_RETRY_LIMITS.maxBudgets
                          }
                          onClick={() => dispatch({ type: "ADD_RETRY_BUDGET" })}
                        >
                          Add retry budget ({draft.extensions?.retryBudgets?.length ?? 0}/
                          {M3C_RETRY_LIMITS.maxBudgets})
                        </button>
                      )}
                    </div>
                    {draft.schemaVersion === 1 ? (
                      <div className="rl-actions">
                        <p className="rl-caption">
                          Draft is on <code>schemaVersion 1</code>. Upgrade explicitly to V2 to configure shared retry
                          budgets, modeled busy-slot autoscaling and resolver-cohort DNS failover.
                        </p>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: "UPGRADE_TO_V2" })}
                        >
                          Upgrade draft to V2
                        </button>
                      </div>
                    ) : (draft.extensions?.retryBudgets?.length ?? 0) === 0 ? (
                      <p className="rl-caption">
                        No shared retry budgets configured. Add one to cap retry amplification and control retry jitter.
                      </p>
                    ) : (
                      <div className="rl-retry-grid">
                        {(draft.extensions.retryBudgets as RegionLabRetryBudget[]).map((rb) => (
                          <div className="rl-retry-card" key={rb.id}>
                            <div className="rl-breaker-header">
                              <strong>
                                {rb.label} <code>{rb.id}</code>
                              </strong>
                              <button
                                type="button"
                                className="rl-danger"
                                onClick={() => dispatch({ type: "REMOVE_RETRY_BUDGET", id: rb.id })}
                              >
                                Remove budget
                              </button>
                            </div>
                            <label className="rl-check">
                              <input
                                type="checkbox"
                                checked={rb.enabled}
                                onChange={(e) =>
                                  dispatch({
                                    type: "UPDATE_RETRY_BUDGET",
                                    id: rb.id,
                                    patch: { enabled: e.target.checked },
                                  })
                                }
                              />
                              Enabled (disabled budgets preserve exact V1/M3b numerical parity)
                            </label>
                            <div className="rl-fields">
                              <label>
                                Label
                                <input
                                  aria-label={`Retry budget label · ${rb.id}`}
                                  type="text"
                                  maxLength={80}
                                  value={rb.label}
                                  onChange={(e) =>
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { label: e.target.value },
                                    })
                                  }
                                />
                              </label>
                              <label>
                                Scope kind
                                <select
                                  aria-label={`Scope kind · ${rb.id}`}
                                  value={rb.scope.kind}
                                  onChange={(e) => {
                                    const kind = e.target.value as RetryBudgetScope["kind"];
                                    const nextScope: RetryBudgetScope =
                                      kind === "global"
                                        ? { kind: "global" }
                                        : kind === "region"
                                          ? { kind: "region", region: draft.regions[0] as Region }
                                          : {
                                              kind: "operation",
                                              operationId: draft.workload.operations[0]?.id ?? "read_item",
                                            };
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { scope: nextScope },
                                    });
                                  }}
                                >
                                  <option value="global">Global</option>
                                  <option value="region">Region</option>
                                  <option value="operation">Operation</option>
                                </select>
                              </label>
                              {rb.scope.kind === "region" && (
                                <label>
                                  Target region
                                  <select
                                    aria-label={`Target region · ${rb.id}`}
                                    value={rb.scope.region}
                                    onChange={(e) =>
                                      dispatch({
                                        type: "UPDATE_RETRY_BUDGET",
                                        id: rb.id,
                                        patch: {
                                          scope: { kind: "region", region: e.target.value as Region },
                                        },
                                      })
                                    }
                                  >
                                    {draft.regions.map((r: Region) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                              {rb.scope.kind === "operation" && (
                                <label>
                                  Target operation
                                  <select
                                    aria-label={`Target operation · ${rb.id}`}
                                    value={rb.scope.operationId}
                                    onChange={(e) =>
                                      dispatch({
                                        type: "UPDATE_RETRY_BUDGET",
                                        id: rb.id,
                                        patch: {
                                          scope: { kind: "operation", operationId: e.target.value },
                                        },
                                      })
                                    }
                                  >
                                    {draft.workload.operations.map((op: any) => (
                                      <option key={op.id} value={op.id}>
                                        {op.label} ({op.id})
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                              <label>
                                Max retry ratio (0–1)
                                <input
                                  aria-label={`Max retry ratio · ${rb.id}`}
                                  type="number"
                                  min={M3C_RETRY_LIMITS.minMaxRetryRatio}
                                  max={M3C_RETRY_LIMITS.maxMaxRetryRatio}
                                  step={0.05}
                                  value={rb.maxRetryRatio}
                                  onChange={(e) =>
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { maxRetryRatio: Number(e.target.value) },
                                    })
                                  }
                                />
                              </label>
                              <label>
                                Burst allowance (tokens)
                                <input
                                  aria-label={`Burst allowance · ${rb.id}`}
                                  type="number"
                                  min={M3C_RETRY_LIMITS.minBurstAllowance}
                                  max={M3C_RETRY_LIMITS.maxBurstAllowance}
                                  step={1}
                                  value={rb.burstAllowance}
                                  onChange={(e) => {
                                    const nextBurst = Number(e.target.value);
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: {
                                        burstAllowance: nextBurst,
                                        ...(rb.initialTokens > nextBurst ? { initialTokens: nextBurst } : {}),
                                      },
                                    });
                                  }}
                                />
                              </label>
                              <label>
                                Initial tokens
                                <input
                                  aria-label={`Initial tokens · ${rb.id}`}
                                  type="number"
                                  min={M3C_RETRY_LIMITS.minBurstAllowance}
                                  max={rb.burstAllowance}
                                  step={1}
                                  value={rb.initialTokens}
                                  onChange={(e) =>
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { initialTokens: Number(e.target.value) },
                                    })
                                  }
                                />
                              </label>
                              <label>
                                Min retries / sec
                                <input
                                  aria-label={`Min retries per second · ${rb.id}`}
                                  type="number"
                                  min={M3C_RETRY_LIMITS.minRetriesPerSecond}
                                  max={M3C_RETRY_LIMITS.maxRetriesPerSecond}
                                  step={0.5}
                                  value={rb.minRetriesPerSecond}
                                  onChange={(e) =>
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { minRetriesPerSecond: Number(e.target.value) },
                                    })
                                  }
                                />
                              </label>
                              <label>
                                Jitter strategy
                                <select
                                  aria-label={`Jitter strategy · ${rb.id}`}
                                  value={rb.jitterStrategy}
                                  onChange={(e) =>
                                    dispatch({
                                      type: "UPDATE_RETRY_BUDGET",
                                      id: rb.id,
                                      patch: { jitterStrategy: e.target.value as RetryJitterStrategy },
                                    })
                                  }
                                >
                                  {RETRY_JITTER_STRATEGIES.map((j) => (
                                    <option key={j} value={j}>
                                      {j}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                  </div>

                  <div
                    id="rl-tabpanel-json"
                    role="tabpanel"
                    aria-labelledby="rl-tab-json"
                    hidden={studioTab !== "json"}
                  >
                  <section className="rl-panel">
                    <details open>
                      <summary>
                        Complete scenario · routing, network, profiles and
                        outages
                      </summary>
                      <p>
                        Edit every supported component property here, or import
                        a Region Lab scenario/version/run export. Unsupported
                        controls are rejected by the server. Validate before
                        saving.
                      </p>
                      <label>
                        Scenario JSON
                        <textarea
                          aria-label="Scenario JSON"
                          className="rl-code rl-code-large"
                          spellCheck={false}
                          value={editorState.jsonBuffer.text}
                          onChange={(e) =>
                            dispatch({
                              type: "SET_JSON_BUFFER_TEXT",
                              text: e.target.value,
                            })
                          }
                        />
                      </label>
                      {editorState.jsonBuffer.parseError && (
                        <p className="rl-inline-notice rl-inline-notice-error" role="alert">
                          JSON syntax error: {editorState.jsonBuffer.parseError}
                        </p>
                      )}
                      {editorState.jsonBuffer.validationErrors.length > 0 && (
                        <div className="rl-diagnostics" role="alert">
                          <strong>JSON validation issues ({editorState.jsonBuffer.validationErrors.length})</strong>
                          <ul>
                            {editorState.jsonBuffer.validationErrors.slice(0, 6).map((issue, idx) => (
                              <li key={`${issue.code}:${issue.path}:${idx}`}>
                                <code>{issue.code}</code> ({issue.path}): {issue.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {editorState.jsonBuffer.dirty && !editorState.jsonBuffer.parseError && (
                        <p className="rl-inline-notice rl-inline-notice-warn" role="status">
                          Unapplied JSON edits. Apply or discard them before saving or running.
                        </p>
                      )}
                      <label>
                        Import JSON
                        <input
                          type="file"
                          accept="application/json,.json"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file)
                              void action(async () => {
                                if (file.size > 4 * 1024 * 1024)
                                  throw Error("Import is limited to 4 MiB");
                                const parsed = JSON.parse(await file.text());
                                dispatch({
                                  type: "SET_JSON_BUFFER_TEXT",
                                  text: JSON.stringify(
                                    parsed.snapshot?.scenario ??
                                      parsed.scenario ??
                                      parsed,
                                    null,
                                    2,
                                  ),
                                });
                              });
                          }}
                        />
                      </label>
                      <div className="rl-actions">
                        <button
                          type="button"
                          disabled={
                            busy ||
                            !editorState.jsonBuffer.dirty ||
                            !!editorState.jsonBuffer.parseError
                          }
                          onClick={() => dispatch({ type: "APPLY_JSON_BUFFER" })}
                        >
                          Apply JSON to draft
                        </button>
                        <button
                          type="button"
                          disabled={busy || !!editorState.jsonBuffer.parseError}
                          onClick={() =>
                            void action(async () => {
                              const candidate = editorState.jsonBuffer.dirty
                                ? JSON.parse(editorState.jsonBuffer.text)
                                : draft;
                              await api(base + "/validate", {
                                method: "POST",
                                body: candidate,
                                scope: "local",
                              });
                              if (editorState.jsonBuffer.dirty) {
                                dispatch({ type: "APPLY_JSON_BUFFER" });
                              }
                              setNotice(
                                "Scenario is valid within current admission limits. Save before running.",
                              );
                            })
                          }
                        >
                          Validate scenario
                        </button>
                        <button
                          type="button"
                          disabled={!!editorState.jsonBuffer.parseError}
                          onClick={() =>
                            saveFile(
                              new Blob(
                                [JSON.stringify(draft, null, 2)],
                                { type: "application/json" },
                              ),
                              "region-draft.json",
                            )
                          }
                        >
                          Export draft JSON
                        </button>
                        <button
                          type="button"
                          disabled={!editorState.jsonBuffer.dirty}
                          onClick={() => dispatch({ type: "DISCARD_JSON_BUFFER" })}
                        >
                          Discard JSON edits
                        </button>
                      </div>
                    </details>
                  </section>
                  </div>

                  <div
                    id="rl-tabpanel-runs"
                    role="tabpanel"
                    aria-labelledby="rl-tab-runs"
                    hidden={studioTab !== "runs"}
                  >
                  <section className="rl-panel">
                    <h2>Recorded runs</h2>
                    {history.data?.items.length ? (
                      history.data.items.map((r: any) => (
                        <Link
                          className="rl-list-item"
                          key={r.id}
                          href={base + "/runs/" + r.id}
                        >
                          <span>
                            <b>{r.status}</b>
                            <small>
                              Revision {r.experimentRevision} ·{" "}
                              {new Date(r.createdAt).toLocaleString()}
                            </small>
                            <code>{r.id}</code>
                          </span>
                          <span>Inspect ↗</span>
                        </Link>
                      ))
                    ) : (
                      <p>
                        No recorded runs yet. Save your inputs, then run a test.
                      </p>
                    )}
                    <div className="rl-actions">
                      {historyCursor && (
                        <button onClick={() => setHistoryCursor(null)}>
                          Newest runs
                        </button>
                      )}
                      {history.data?.nextCursor && (
                        <button
                          onClick={() =>
                            setHistoryCursor(history.data.nextCursor)
                          }
                        >
                          Older runs
                        </button>
                      )}
                    </div>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          const copy = await api<any>(
                            base + `/experiments/${id}/duplicate`,
                            {
                              method: "POST",
                              body: {
                                expectedRevision: experiment.data.revision,
                                name: name.slice(0, 93) + " (copy)",
                              },
                              scope: "local",
                            },
                          );
                          go(base + "/experiments/" + copy.id);
                        })
                      }
                    >
                      Duplicate experiment
                    </button>{" "}
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            "Delete this experiment and its retained versions and runs? Cancel active runs first.",
                          )
                        )
                          void action(async () => {
                            await api(
                              base +
                                `/experiments/${id}?expectedRevision=${experiment.data.revision}`,
                              { method: "DELETE", scope: "local" },
                            );
                            go(base + "/experiments",true);
                          });
                      }}
                    >
                      Delete experiment
                    </button>
                  </section>
                  </div>
                </>
              )
            )}
          </>
        ) : (
          <div className="rl-run-shell">
            <div className="rl-run-topbar">
              <div className="rl-run-heading">
                <div className="rl-run-eyebrow-row">
                  <span className="rl-eyebrow">RECORDED EVIDENCE</span>
                  <span
                    className={`rl-run-status rl-run-status-${run.data?.status ?? "loading"}`}
                  >
                    {run.data?.status ?? "Loading status…"}
                  </span>
                  {!visible && (
                    <span className="rl-run-paused">polling paused while hidden</span>
                  )}
                </div>
                <div className="rl-run-title-row">
                  <h1>Run inspection</h1>
                  <code className="rl-hash rl-run-id">{id}</code>
                </div>
              </div>
              <div className="rl-actions rl-run-actions">
                {run.data?.experimentId && (
                  <Link
                    className="rl-run-back"
                    href={base + "/experiments/" + run.data.experimentId}
                  >
                    Back to experiment
                  </Link>
                )}
                {!terminal(run.data?.status) && run.data && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        await api(base + `/runs/${id}/cancel`, {
                          method: "POST",
                          scope: "local",
                        });
                        await run.refetch();
                      })
                    }
                  >
                    Cancel run
                  </button>
                )}
                {run.data?.status === "completed" && (
                  <>
                    <button disabled={busy} onClick={() => download("export")}>
                      Download JSON
                    </button>
                    <button disabled={busy} onClick={() => download("report")}>
                      Download PDF
                    </button>
                  </>
                )}
              </div>
            </div>
            {run.data?.status === "cancelled" && (
              <div className="rl-notice rl-state-banner rl-state-cancelled" role="status">
                <span className="rl-state-tag">CANCELLED</span> This simulation run was cancelled before completion. No partial metrics are presented as a passing result.
              </div>
            )}
            {run.data?.failure && (
              <div className="rl-notice rl-state-banner rl-state-error" role="alert">
                <span className="rl-state-tag">FAILED</span> {run.data.failure.code}: {run.data.failure.message}
              </div>
            )}
            {run.data?.retained === false && (
              <p>This result expired. No computation was repeated.</p>
            )}
            {run.data && !terminal(run.data.status) && (
              <section className="rl-panel rl-run-card">
                <p role="status">
                  {run.data.status === "queued"
                    ? "Waiting for an execution slot…"
                    : "The isolated worker is executing the frozen inputs…"}
                </p>
                <p>No partial metrics are shown as a completed result.</p>
              </section>
            )}
            {run.data?.status === "completed" && (() => {
              const availableViews =
                result.data?.wireVersion === "region-lab-result-v3" ||
                (result.data?.extensions?.connectionPools?.length ?? 0) > 0 ||
                (result.data?.extensions?.circuitBreakers?.length ?? 0) > 0 ||
                (result.data?.extensions?.retryBudgets?.length ?? 0) > 0
                  ? [
                      "regions",
                      "components",
                      "timeline",
                      "operations",
                      "pools",
                      "breakers",
                      "retries",
                      "autoscaling",
                      "dns",
                    ]
                  : ["regions", "components", "timeline", "operations"];

              return (
                <>
                  {result.isFetching && (
                    <p className="rl-run-fetching" role="status">
                      Loading recorded results…
                    </p>
                  )}
                  <section className="rl-run-controls rl-controls" aria-label="Recorded run filters">
                    <div className="rl-run-selects">
                      <label>
                        Scenario
                        <select
                          aria-label="Scenario"
                          value={side}
                          onChange={(e) => {
                            setSide(e.target.value);
                            setResultCursor(null);
                          }}
                        >
                          {(run.data.availableSides ?? ["baseline"]).map(
                            (s: string) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label>
                        Repetition
                        <select
                          aria-label="Repetition"
                          value={repetition}
                          onChange={(e) => {
                            setRepetition(Number(e.target.value));
                            setResultCursor(null);
                          }}
                        >
                          {Array.from(
                            { length: run.data.repetitions ?? 1 },
                            (_, i) => (
                              <option key={i} value={i}>
                                Repetition {i}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label>
                        Recorded view
                        <select
                          aria-label="Recorded view"
                          value={resultView}
                          onChange={(e) => {
                            setResultView(e.target.value);
                            setResultCursor(null);
                          }}
                        >
                          {availableViews.map((v) => (
                            <option value={v} key={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="rl-run-view-pills" role="group" aria-label="Quick view switcher">
                      {availableViews.map((v) => (
                        <button
                          key={v}
                          type="button"
                          className={`rl-run-view-pill${resultView === v ? " rl-run-view-pill-active" : ""}`}
                          aria-pressed={resultView === v}
                          onClick={() => {
                            setResultView(v);
                            setResultCursor(null);
                          }}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </section>

                  {result.data && (
                    <>
                      {result.data.isCurrentRevision === false && (
                        <div className="rl-notice rl-state-banner rl-state-stale" role="status">
                          <span className="rl-state-tag">STALE REVISION</span> Earlier revision: this run describes revision {result.data.experimentRevision}; the experiment is now revision {result.data.currentRevision}. Run the saved current revision to assess changes.
                        </div>
                      )}

                      <div className="rl-metrics rl-run-metrics">
                        {(() => {
                          const badge = formatVerdictBadge(result.data.summary.verdict);
                          return (
                            <section
                              key="Verdict"
                              className={`rl-metric-verdict rl-metric-verdict-${badge.tone}`}
                              aria-label={badge.ariaLabel}
                            >
                              <span>Verdict</span>
                              <strong>
                                <span className={`rl-verdict-badge rl-verdict-${badge.tone}`}>
                                  {badge.symbol}
                                </span>
                                <small className="rl-verdict-detail">{badge.label}</small>
                              </strong>
                            </section>
                          );
                        })()}
                        {[
                          [
                            "p95 latency",
                            result.data.summary.latency.p95Ms === null
                              ? "Insufficient samples"
                              : number(result.data.summary.latency.p95Ms) + " ms",
                            `Target ≤ ${result.data.targets.p95Ms} ms`,
                          ],
                          [
                            "Error rate",
                            result.data.summary.errorRateRatio === null
                              ? "No requests"
                              : number(result.data.summary.errorRateRatio * 100) + "%",
                            `Budget ≤ ${number(result.data.targets.errorBudgetRatio * 100)}%`,
                          ],
                          [
                            "Successful / offered",
                            number(result.data.summary.successfulRequests, 0) +
                              " / " +
                              number(result.data.summary.offeredRequests, 0),
                            `Repetition ${repetition} · seed ${result.data.seed}`,
                          ],
                        ].map(([label, value, sub]) => (
                          <section key={label} className="rl-metric-kpi">
                            <span>{label}</span>
                            <strong>{value}</strong>
                            <small className="rl-metric-sub">{sub}</small>
                          </section>
                        ))}
                      </div>

                      <div className="rl-run-workspace">
                        <div className="rl-run-main">
                          <section className="rl-panel rl-run-card">
                            <div className="rl-run-card-head">
                              <div>
                                <h2>Recorded telemetry · {resultView}</h2>
                                <p className="rl-caption rl-run-meta-line">
                                  Uncalibrated · repetition {repetition} · seed{" "}
                                  {result.data.seed} · {result.data.wireVersion} ·
                                  recorded revision {result.data.experimentRevision}
                                </p>
                              </div>
                              <p className="rl-run-targets-pill">
                                Targets: p95 ≤ {result.data.targets.p95Ms} ms · errors ≤{" "}
                                {number(result.data.targets.errorBudgetRatio * 100)}%
                              </p>
                            </div>
                            <JsonTable
                              rows={resultRows(resultView, result.data.items)}
                            />
                            {(resultCursor || result.data.nextCursor) && (
                              <div className="rl-actions rl-run-pager">
                                {resultCursor && (
                                  <button onClick={() => setResultCursor(null)}>
                                    First page
                                  </button>
                                )}
                                {result.data.nextCursor && (
                                  <button
                                    onClick={() =>
                                      setResultCursor(result.data.nextCursor)
                                    }
                                  >
                                    Next page
                                  </button>
                                )}
                              </div>
                            )}
                            <p className="rl-run-accounting">{result.data.timelineAccounting}</p>
                            <details className="rl-run-details">
                              <summary>
                                Distribution, provenance and limitations
                              </summary>
                              <p className="rl-hash">Input {result.data.inputHash}</p>
                              <p>
                                Regional overrides appear in their rows.{" "}
                                {result.data.distributionStatus}. p95 requires 1,000
                                successful requests; p99 requires 10,000.
                              </p>
                              <p>
                                {result.data.distribution
                                  ? `${result.data.distribution.count} captured observations · HDR v2, 3 significant digits, microsecond ticks`
                                  : "No captured distribution is available for this recorded run."}
                              </p>
                              <pre>
                                {JSON.stringify(
                                  {
                                    provenance: result.data.provenance,
                                    warnings: result.data.warnings,
                                    limitations: result.data.limitations,
                                  },
                                  null,
                                  2,
                                )}
                              </pre>
                            </details>
                          </section>

                          <section className="rl-panel rl-run-card">
                            <div className="rl-run-card-head">
                              <h2>Recorded latency distribution</h2>
                              {result.data.distribution && (
                                <span className="rl-run-meta-badge">
                                  {number(result.data.distribution.count, 0)} observations
                                </span>
                              )}
                            </div>
                            {result.data.distributionPlot?.length ? (
                              <figure>
                                <div
                                  className="rl-histogram rl-run-histogram"
                                  role="img"
                                  aria-label="Counts of successful requests by recorded latency bucket"
                                >
                                  {result.data.distributionPlot.map(
                                    (b: any, i: number) => (
                                      <div
                                        key={i}
                                        style={{
                                          height: `${b.count ? Math.max(2, (100 * b.count) / Math.max(...result.data.distributionPlot.map((x: any) => x.count))) : 0}%`,
                                        }}
                                        title={`${number(b.fromMs)}–${number(b.toMs)} ms: ${b.count} requests`}
                                      />
                                    ),
                                  )}
                                </div>
                                <figcaption>
                                  {result.data.distribution.count} observations ·
                                  bucket ranges from 0 to{" "}
                                  {number(result.data.distributionPlot.at(-1).toMs)}{" "}
                                  ms. Hover bars for counts; JSON contains the full
                                  HDR distribution.
                                </figcaption>
                              </figure>
                            ) : (
                              <p>No captured distribution for this run.</p>
                            )}
                          </section>

                          {(result.data.extensions?.connectionPools?.length ?? 0) > 0 && (
                            <section className="rl-panel rl-run-card" aria-label="Connection pool telemetry">
                              <h2>Connection pools (M3a · uncalibrated model)</h2>
                              <p className="rl-caption">
                                Modeled connection acquisition waits, connection setup counts, active lease occupancy,
                                acquire timeouts, queue rejections, idle evictions, and post-drain state. Uncalibrated
                                assumption model — not physical hardware measurement.
                              </p>
                              <JsonTable rows={formatPoolRows(result.data.extensions.connectionPools)} />
                            </section>
                          )}
                          {(result.data.extensions?.circuitBreakers?.length ?? 0) > 0 && (
                            <section className="rl-panel rl-run-card" aria-label="Circuit breaker telemetry">
                              <h2>Circuit breakers (M3b · uncalibrated model)</h2>
                              <p className="rl-caption">
                                Modeled rolling-window failure tripping, open-state short-circuiting, half-open probe
                                outcomes, stale-epoch completions, and measurement-window transition timelines (UD-05).
                                Uncalibrated assumption model — not production calibration.
                              </p>
                              <JsonTable rows={formatBreakerRows(result.data.extensions.circuitBreakers)} />
                            </section>
                          )}
                          {result.data.extensions?.dnsFailover && (
                            <section className="rl-panel rl-run-card">
                              <h3>Recorded DNS resolver results</h3>
                              <JsonTable rows={result.data.extensions.dnsFailover.perCohort} />
                              <details className="rl-run-details">
                                <summary>DNS counters and bounded timeline</summary>
                                <pre>{JSON.stringify(result.data.extensions.dnsFailover, null, 2)}</pre>
                              </details>
                            </section>
                          )}
                          {(result.data.extensions?.autoscaleControllers?.length ?? 0) > 0 && (
                            <section className="rl-panel rl-run-card" aria-label="Recorded autoscaling results">
                              <h3>Recorded autoscaling · busy-slot model</h3>
                              <JsonTable
                                rows={result.data.extensions.autoscaleControllers.map((a: any) => ({
                                  controller: a.controllerId,
                                  target: a.targetNodeId,
                                  evaluations: a.evaluations,
                                  scaleUp: a.scaleUpDecisions,
                                  scaleDown: a.scaleDownDecisions,
                                  started: a.replicasStarted,
                                  ready: a.endReplicas.ready,
                                  starting: a.endReplicas.starting,
                                  draining: a.endReplicas.draining,
                                  forced: a.replicasForceTerminated,
                                  aborted: a.callsAbortedOnForceDrain,
                                }))}
                              />
                              <details className="rl-run-details">
                                <summary>Replica lifecycle timeline and counters</summary>
                                <pre>{JSON.stringify(result.data.extensions.autoscaleControllers, null, 2)}</pre>
                              </details>
                            </section>
                          )}
                          {(result.data.extensions?.retryBudgets?.length ?? 0) > 0 && (
                            <section className="rl-panel rl-run-card" aria-label="Retry budget telemetry">
                              <h2>Shared retry budgets (M3c · uncalibrated model)</h2>
                              <p className="rl-caption">
                                Modeled token-bucket retry budgets, budget/deadline/policy suppression counts, amplification
                                ratios, and measurement-window token bounds (UD-05: warmup carries state, counters and token
                                bounds cover [warmupMs, end) only). Uncalibrated assumption model — not production
                                calibration.
                              </p>
                              <JsonTable rows={formatRetryBudgetRows(result.data.extensions.retryBudgets)} />
                            </section>
                          )}

                          <div className="rl-run-subgrid">
                            <section className="rl-panel rl-run-card">
                              <h2>Recorded network activity</h2>
                              <p className="rl-run-subnote">
                                {number(result.data.reroutedRoots, 0)} original requests
                                used a route different from their baseline entry.
                              </p>
                              <JsonTable rows={result.data.links} />
                            </section>
                            <section className="rl-panel rl-run-card">
                              <h2>Outage phases</h2>
                              <JsonTable rows={result.data.phases} />
                            </section>
                          </div>
                        </div>

                        <div className="rl-run-side">
                          {topologyLinkage && (
                            <section className="rl-panel rl-run-card rl-linkage" aria-label="Topology and result linkage">
                              <div className="rl-linkage-header">
                                <div>
                                  <h2>Topology &amp; result linkage</h2>
                                  <p className="rl-caption">{topologyLinkage.derivedNotice}</p>
                                </div>
                                <div className="rl-linkage-legend">
                                  <span className="rl-pill rl-provenance-recorded">Recorded telemetry</span>
                                  <span className="rl-pill rl-provenance-derived">Derived indicator</span>
                                </div>
                              </div>
                              {topologyLinkage.derivedBottleneck && (
                                <div className="rl-linkage-bottleneck" role="status">
                                  <div className="rl-linkage-bottleneck-copy">
                                    <span className="rl-pill rl-provenance-derived">Derived bottleneck</span>{" "}
                                    <strong>{topologyLinkage.derivedBottleneck.label}</strong> (
                                    {topologyLinkage.derivedBottleneck.type} in {topologyLinkage.derivedBottleneck.region}) —{" "}
                                    {topologyLinkage.derivedBottleneck.basis}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedLinkedNodeId(topologyLinkage.derivedBottleneck!.nodeId)}
                                  >
                                    Focus bottleneck
                                  </button>
                                </div>
                              )}
                              <div className="rl-linkage-picker" role="list" aria-label="Topology components">
                                {topologyLinkage.nodes.map((n) => (
                                  <button
                                    key={n.nodeId}
                                    type="button"
                                    aria-pressed={selectedLinkedNodeId === n.nodeId}
                                    className={`rl-linkage-chip${selectedLinkedNodeId === n.nodeId ? " rl-linkage-chip-active" : ""}${n.isDerivedBottleneck ? " rl-linkage-chip-bottleneck" : ""}`}
                                    onClick={() => setSelectedLinkedNodeId(n.nodeId)}
                                  >
                                    {n.label} ({n.region})
                                    {n.isDerivedBottleneck ? " · Bottleneck (derived)" : ""}
                                  </button>
                                ))}
                              </div>
                              {selectedLinkedNodeId && topologyLinkage.nodeById[selectedLinkedNodeId] && (() => {
                                const linked = topologyLinkage.nodeById[selectedLinkedNodeId];
                                const regRec = topologyLinkage.regionById[linked.region];
                                return (
                                  <div className="rl-linkage-detail" aria-live="polite">
                                    <h3>
                                      {linked.label} <small>({linked.type} · {linked.region} · {linked.incomingEdgeCount} in / {linked.outgoingEdgeCount} out)</small>
                                    </h3>
                                    <div className="rl-linkage-grid">
                                      <div>
                                        <span className="rl-pill rl-provenance-recorded">Recorded telemetry</span>
                                        {linked.recorded ? (
                                          <ul className="rl-linkage-stats">
                                            <li><span>Utilization</span><strong>{linked.recorded.utilizationRatio === null ? "n/a" : `${number(linked.recorded.utilizationRatio * 100)}%`}</strong></li>
                                            <li><span>Error rate</span><strong>{linked.recorded.errorRateRatio === null ? "n/a" : `${number(linked.recorded.errorRateRatio * 100)}%`}</strong></li>
                                            <li><span>p95 latency</span><strong>{linked.recorded.p95Ms === null ? "n/a" : `${number(linked.recorded.p95Ms)} ms`}</strong></li>
                                            <li><span>Queue wait</span><strong>{linked.recorded.queueWaitMs === null ? "n/a" : `${number(linked.recorded.queueWaitMs)} ms`}</strong></li>
                                            <li><span>Requests</span><strong>{linked.recorded.requests === null ? "n/a" : number(linked.recorded.requests, 0)}</strong></li>
                                          </ul>
                                        ) : (
                                          <p className="rl-caption">No per-component recorded row for this node in the active view.</p>
                                        )}
                                        {regRec && (
                                          <p className="rl-caption rl-linkage-region-verdict">
                                            Region {regRec.region} recorded verdict: <strong>{regRec.verdict.toUpperCase()}</strong>
                                            {regRec.p95Ms !== null ? ` · p95 ${number(regRec.p95Ms)} ms` : ""}
                                          </p>
                                        )}
                                      </div>
                                      <div>
                                        <span className="rl-pill rl-provenance-derived">Derived indicator &amp; attached V2 policies</span>
                                        <ul className="rl-linkage-notes">
                                          <li>Bottleneck status: {linked.isDerivedBottleneck ? "Highest derived stress score" : "Not top derived bottleneck"}</li>
                                          <li>Derived basis: {linked.derivedStressReason ?? "No recorded stress metrics"}</li>
                                          <li>Linked pools: {linked.attachedExtensions.pools.length} · breakers: {linked.attachedExtensions.breakers.length} · autoscalers: {linked.attachedExtensions.autoscalers.length} · retry budgets: {linked.attachedExtensions.retryBudgets.length}</li>
                                          {linked.attachedExtensions.dnsRelevant && <li>DNS resolver failover telemetry applies to this node&apos;s path.</li>}
                                        </ul>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })()}
                            </section>
                          )}

                          <section className="rl-panel rl-run-card rl-run-compare">
                            <h2>Compare recorded sides</h2>
                            <p className="rl-run-subnote">
                              Leave the second run empty to compare this run’s paired
                              sides. Only matching foundations and repetition seeds
                              receive deltas.
                            </p>
                            {(() => {
                              const sameRunMissingOutage =
                                otherId.trim().length === 0 &&
                                !(run.data?.availableSides ?? ["baseline"]).includes("outage");
                              return (
                                <div className="rl-run-compare-row">
                                  <label>
                                    Other run UUID
                                    <input
                                      value={otherId}
                                      placeholder="Same run"
                                      onChange={(e) => setOtherId(e.target.value)}
                                    />
                                  </label>
                                  <label>
                                    Right scenario
                                    <select
                                      value={rightSide}
                                      onChange={(e) => setRightSide(e.target.value)}
                                    >
                                      <option value="outage" disabled={sameRunMissingOutage}>
                                        Outage{sameRunMissingOutage ? " (not recorded in this run)" : ""}
                                      </option>
                                      <option value="baseline">Baseline</option>
                                    </select>
                                  </label>
                                  <button
                                    className="rl-run-compare-btn"
                                    disabled={busy}
                                    onClick={() =>
                                      void action(async () => {
                                        setComparison(null);
                                        setComparison(
                                          await api(
                                            base +
                                              `/runs/${id}/compare?otherId=${encodeURIComponent(otherId || id!)}&left=${side}&right=${rightSide}&repetition=${repetition}`,
                                            { scope: "local" },
                                          ),
                                        );
                                      })
                                    }
                                  >
                                    Compare saved results
                                  </button>
                                </div>
                              );
                            })()}
                            {comparison &&
                              comparison.left.runId === id &&
                              comparison.left.scenario === side &&
                              comparison.left.repetition === repetition &&
                              comparison.right.scenario === rightSide &&
                              comparison.right.runId.toLowerCase() ===
                                (otherId || id!).toLowerCase() && (
                                <div className="rl-run-compare-result">
                                  <p className="rl-run-subnote">
                                    {comparison.comparable
                                      ? "Comparable foundation and seed."
                                      : "Deltas withheld: " +
                                        comparison.reasons.join(", ") +
                                        (comparison.policyExperimentDelta?.allowed
                                          ? " (policy experiment delta: only V2 extensions differ)"
                                          : "")}
                                  </p>
                                  <JsonTable rows={comparison.items} />
                                  <p className="rl-run-subnote">{comparison.note}</p>
                                </div>
                              )}
                          </section>
                        </div>
                      </div>
                    </>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
      <footer className="rl-footer">
        REGION LAB / explicit assumptions, reproducible experiments.{" "}
        <Link href={base + "#guide"}>Model boundaries</Link>
      </footer>
    </div>
  );
}

export function RegionLab(props: {
  view?: "intro" | "experiments" | "experiment" | "run";
  id?: string;
}) {
  const { user } = useAuth();
  return <RegionLabWorkspace key={[user?.id??"guest",props.view??"intro",props.id??""].join(":")} {...props} />;
}
