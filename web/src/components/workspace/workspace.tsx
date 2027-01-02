"use client";
import { ImproveTab } from "@/components/workspace/improve-tab";
import { PublishPanel } from "@/components/gallery/publish-panel";
import { designExportFilename, designExportText } from "@/lib/design-export";
import { AttemptWorkspaceContext } from "@/components/learner/attempt-workspace-context";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { useDrafts } from "@/components/workspace/draft-provider";
import { ValidationPanel } from "@/components/canvas/validation-panel";
import { CanvasEditor } from "@/components/canvas/canvas-editor";
import { TrafficTab } from "@/components/workspace/traffic-tab";
import { QuickPdf } from "@/components/report/quick-pdf";
import { InvestigationReview } from "@/components/workspace/investigation-review";
import { RunResults } from "@/components/workspace/run-results";
import { LimitsTab } from "@/components/workspace/limits-tab";
import { workspaceHref } from "@/lib/run-links";
import { useUi } from "@/components/shell/ui-provider";
import { HistoryTab } from "@/components/workspace/history-tab";
import { NotesTab } from "@/components/workspace/notes-tab";
import { restoreBlockedReason } from "@/lib/history-presentation";
import { ExplainTrigger } from "@/components/workspace/explain-panel";
import { SuggestedFixes } from "@/components/workspace/suggested-fixes";
import { LoadLadder } from "@/components/workspace/load-ladder";
import { WhatIfPanel } from "@/components/workspace/what-if";
import { explainParam, explainView, useAiEnabled, type ExplainView } from "@/lib/explain-store";
import { PreviewSession } from "@/lib/preview-session";
import { LivePreviewPanel, type LivePreviewView } from "@/components/workspace/live-preview";
import { Crumbs } from "@/components/shell/crumbs";
import { RoutePlaceholder } from "@/components/placeholder";
import { resolveRoute } from "@/lib/routes";
import { WS_TABS } from "@/lib/catalog";
import { Design, Graph, fetchDesign, fetchRun, deleteDesign } from "@/lib/api/designs";
import { useActiveView } from "@/lib/use-active-view";
import { EditorSession } from "@/lib/editor-session";
const LIVE_TABS = ["edit", "traffic", "results", "limits", "improve", "history", "notes", "investigation"];
export function Workspace({ id, tab }: { id: string; tab: string }) {
  const { user } = useAuth();
  const design = useQuery({
    queryKey: ["design", user?.id, id],
    queryFn: () => fetchDesign(id),
    enabled: !!user && LIVE_TABS.includes(tab),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  if (!LIVE_TABS.includes(tab))
    return <RoutePlaceholder />;
  if (!design.data)
    return (
      <div className="page" role="status">
        {design.isError ? "Could not load this design." : "Loading design…"}
      </div>
    );
  return (
    <LoadedWorkspace key={user!.id + id} initial={design.data} tab={tab} />
  );
}
function LoadedWorkspace({ initial, tab }: { initial: Design; tab: string }) {
  const drafts = useDrafts(),
    { user } = useAuth(),
    router = useRouter(),
    queries = useQueryClient(),
    search = useSearchParams();
  const isActive = useActiveView();
  const workspaceNav = useRef<HTMLElement>(null);
  useEffect(() => {
    workspaceNav.current?.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "auto" });
  }, [tab]);
  const [session] = useState(() => {
    const key = user!.id + ":" + initial.id;
    let value = drafts.get(key);
    if (!value) {
      value = new EditorSession(initial);
      drafts.set(key, value);
    }
    return value;
  });
  const state = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );

  const [current, setCurrent] = useState<Design | null>(null);
  const [actionError, setActionError] = useState("");
  const [fixDraftPending, setFixDraftPending] = useState(false);

  // ?run= selects a recorded simulation and ?limits= a saved Limits search; each is routed by its stored kind.
  const runId = search.get("run") ?? state.run?.id;
  const limitsId = search.get("limits") ?? state.limitsRun?.id;
  const explainId = explainParam(search) ?? undefined;
  const selection = { run: runId, limits: limitsId, explain: explainId, attempt:search.get("attempt")??undefined };
  const runQuery = useQuery({
    queryKey: ["run", user?.id, initial.id, runId],
    queryFn: ({ signal }) => fetchRun(initial.id, runId!, signal),
    enabled: !!runId,
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 600 : false),
  });
  const limitsQuery = useQuery({
    queryKey: ["run", user?.id, initial.id, limitsId],
    queryFn: ({ signal }) => fetchRun(initial.id, limitsId!, signal),
    enabled: !!limitsId,
    refetchInterval: (q) => (q.state.data?.status === "pending" ? 600 : false),
  });
  const pick = (
    id: string | undefined,
    data: typeof runQuery.data,
    local: typeof state.run,
    kind: "simulation" | "limits",
  ) => {
    const r = data?.id === id ? data : local?.id === id ? local : undefined;
    return r?.kind === kind ? r : undefined;
  };
  const displayedRun = pick(runId, runQuery.data, state.run, "simulation");
  const displayedLimits = pick(limitsId, limitsQuery.data, state.limitsRun, "limits");
  // M12: publish the saved, completed simulation on screen so the assistant drawer can explain exactly it.
  const { ui, setUI, openConceptHelp } = useUi();
  const aiEnabled = useAiEnabled(); // AI is optional: nothing AI-related renders unless the backend enables it
  const explainContext: ExplainView | null =
    aiEnabled && user && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation"
      ? (() => {
          const summary = displayedRun.result.summary;
          const hot = summary.bottleneckId ? summary.nodes.find((n) => n.id === summary.bottleneckId) : undefined;
          return {
            userId: user.id,
            designId: initial.id,
            designName: state.saved.name,
            runId: displayedRun.id,
            runRevision: displayedRun.designRevision,
            savedRevision: state.saved.revision,
            unsavedChanges: session.dirty,
            facts: {
              verdict: summary.verdict,
              p95Ms: summary.p95,
              p95TargetMs: summary.traffic.sloP95,
              errorRateFraction: summary.errorRate,
              errorBudgetFraction: summary.traffic.errorBudget,
              bottleneck: hot ? { label: hot.label, utilizationFraction: hot.rho } : null,
            },
          };
        })()
      : null;
  // M15 History: restore is offered only when no unsaved draft, conflict or calculation could be lost or confused.
  const restoreBlocked = restoreBlockedReason({
    dirty: session.dirty,
    saving: state.saving,
    gesture: state.gesture,
    conflict: state.conflict,
    busyWithCalculation: state.running || state.limitsRunning || displayedRun?.status === "pending" || displayedLimits?.status === "pending",
  });
  const restored = (next: Design) => {
    queries.setQueryData(["design", user?.id, initial.id], next);
    session.reload(next);
    void queries.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const explainKey = JSON.stringify(explainContext);
  useEffect(() => {
    explainView.publish(explainContext);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [explainKey]);
  // Leaving the workspace removes the context, so the drawer never explains a result that is not on screen.
  useEffect(() => () => explainView.publish(null), []);
  // Reload recovery: a retained explanation id in the URL reopens the drawer for the same result.
  const reopened = explainContext !== null && !!explainId;
  useEffect(() => {
    if (reopened && !ui.ai) setUI({ ai: "explain", help: false });
    // Only on first availability: the user may close the drawer afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reopened]);
  const limitsPending =
    state.limitsRunning || displayedLimits?.status === "pending";
  const simulationPending =
    state.running || displayedRun?.status === "pending";
  // M8 live preview: one latest-only session per mounted workspace; never persisted, never a saved result.
  const [preview] = useState(() => new PreviewSession());
  // Unmount/navigation away cancels and switches preview off. Not dispose(): React's development
  // double-invoke runs this cleanup once at mount, and a disposed session could never send again.
  useEffect(() => () => preview.disable(), [preview]);
  const previewState = useSyncExternalStore(
    preview.subscribe,
    preview.getSnapshot,
    preview.getSnapshot,
  );
  const wantPreview =
    state.livePreview && (tab === "edit" || tab === "traffic");
  useEffect(() => {
    if (wantPreview) preview.enable(session.state.design);
    else preview.disable();
  }, [wantPreview, preview, session]);
  // Same-account reauthentication yields a new user object: keep the draft, start a fresh preview identity.
  const [authUser, setAuthUser] = useState(user);
  if (authUser !== user) setAuthUser(user);
  useEffect(() => {
    if (authUser) preview.renew();
  }, [authUser, preview]);
  const pauseReason = state.gesture
    ? "Finish the current move or connection to update the preview."
    : state.inputErrors.length
      ? "Correct the highlighted input to update the preview."
      : state.conflict
        ? "Resolve the save conflict to update the preview."
        : simulationPending || limitsPending
          ? "Live preview pauses while your saved calculation runs."
          : undefined;
  useEffect(() => {
    preview.setInput(state.design, pauseReason);
  }, [preview, state.design, pauseReason, wantPreview]);
  const live: LivePreviewView = {
    enabled: wantPreview,
    state: previewState,
    current: preview.isCurrent(state.design),
    onToggle: () => session.setLivePreview(!state.livePreview),
    onRetry: () => preview.retry(),
  };
  // An older link may carry the wrong parameter for a stored kind: move it to the matching view.
  useEffect(() => {
    const misfiled =
      runQuery.data?.id === runId && runQuery.data?.kind === "limits"
        ? { run: undefined, limits: runId, tab: "limits" }
        : limitsQuery.data?.id === limitsId &&
            limitsQuery.data?.kind === "simulation"
          ? { run: limitsId, limits: undefined, tab: "results" }
          : null;
    if (misfiled && isActive())
      router.replace(
        workspaceHref(initial.id, misfiled.tab, {
          attempt:selection.attempt,
          run: misfiled.run ?? (misfiled.tab === "limits" ? undefined : runId),
          limits:
            misfiled.limits ?? (misfiled.tab === "results" ? undefined : limitsId),
        }),
      );
  }, [runQuery.data, limitsQuery.data, runId, limitsId, initial.id, router, isActive, selection.attempt]);
  useEffect(() => {
    session.receiveServer(initial);
  }, [
    session,
    initial,
    state.saving,
    state.design,
    state.gesture,
    state.inputErrors,
  ]);
  useEffect(() => {
    if (runQuery.data && runQuery.data.id === runId)
      session.setRun(runQuery.data);
  }, [runQuery.data, runId, session]);
  useEffect(() => {
    if (limitsQuery.data && limitsQuery.data.id === limitsId)
      session.setRun(limitsQuery.data);
  }, [limitsQuery.data, limitsId, session]);
  useEffect(() => {
    if (!session.dirty && fixDraftPending) setFixDraftPending(false);
  }, [session.dirty, fixDraftPending]);
  useEffect(() => {
    if (
      !session.dirty ||
      tab === "results" ||
      tab === "improve" ||
      fixDraftPending ||
      state.conflict ||
      state.saving ||
      state.error ||
      state.gesture ||
      state.inputErrors.length
    )
      return;
    const timer = setTimeout(() => {
      void session
        .save()
        .then(() => queries.invalidateQueries({ queryKey: ["dashboard"] }))
        .catch(() => undefined);
    }, 750);
    return () => clearTimeout(timer);
  }, [
    session,
    tab,
    fixDraftPending,
    state.design,
    state.conflict,
    state.saving,
    state.error,
    state.gesture,
    state.inputErrors,
    queries,
  ]);
  function applyFix(graph: Graph, id: string) {
    setFixDraftPending(true);
    session.edit(graph, id);
  }
  async function run() {
    setActionError("");
    try {
      const accepted = await session.run();
      if (!isActive()) return;
      await queries.invalidateQueries({ queryKey: ["dashboard"] });
      if (!isActive()) return;
      router.replace(
        workspaceHref(initial.id, "results", {
          attempt:selection.attempt,
          run: accepted.run.id,
          limits: limitsId,
        }),
      );
    } catch {
      /* Session keeps a retryable identity and the draft. */
    }
  }
  async function findLimits() {
    setActionError("");
    try {
      const accepted = await session.findLimits();
      if (!isActive()) return;
      await queries.invalidateQueries({ queryKey: ["dashboard"] });
      if (!isActive()) return;
      router.replace(
        workspaceHref(initial.id, "limits", {
          attempt:selection.attempt,
          run: runId,
          limits: accepted.run.id,
        }),
      );
    } catch {
      /* Session keeps a retryable Limits identity (never a simulation one) and the draft. */
    }
  }
  async function resolveConflict() {
    try {
      setCurrent(await fetchDesign(initial.id));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not reload");
    }
  }
  async function remove() {
    if (!window.confirm("Delete this design and its stored results?")) return;
    try {
      await deleteDesign(initial.id);
      session.dispose();
      drafts.delete(user!.id + ":" + initial.id);
      await queries.invalidateQueries({ queryKey: ["dashboard"] });
      router.push("/dashboard");
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Deletion failed");
    }
  }
  return (
    <div className="ws">
      <div className="ws-head stack">
        <h1 className="sr-only">{WS_TABS.find((t) => t.id === tab)?.label}</h1>
        <Crumbs resolved={resolveRoute("/designs/" + initial.id + "/" + tab)} />
        <AttemptWorkspaceContext designId={initial.id} blocked={session.hasUnsettledWork} />
        <div className="row between">
          <div className="grow stack">
            <label className="sr-only" htmlFor="design-name">
              Design name
            </label>
            <input
              id="design-name"
              className="ws-name"
              maxLength={100}
              value={state.design.name}
              onChange={(e) => session.rename(e.target.value)}
            />
            <span className="hint" role="status">
              {state.saving
                ? "Saving…"
                : state.conflict
                  ? "Save conflict"
                  : session.dirty
                    ? state.error
                      ? "Save failed — unsaved changes"
                      : "Unsaved"
                    : "Saved"}{" "}
              · revision {state.saved.revision}
            </span>
          </div>
          <div className="row tight">
            <button
              className="btn btn-sm"
              disabled={
                state.saving ||
                !session.dirty ||
                state.conflict ||
                state.gesture ||
                !!state.inputErrors.length
              }
              onClick={() =>
                session
                  .save()
                  .then(() =>
                    queries.invalidateQueries({ queryKey: ["dashboard"] }),
                  )
                  .catch(() => undefined)
              }
            >
              Save
            </button>
            <button
              className="btn btn-sm"
              disabled={
                state.checking ||
                state.running ||
                state.conflict ||
                state.gesture ||
                !!state.inputErrors.length
              }
              onClick={() => session.check().catch(() => undefined)}
            >
              {state.checking ? "Checking…" : "Check graph"}
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={
                state.checking ||
                simulationPending ||
                limitsPending ||
                state.conflict ||
                state.gesture ||
                !!state.inputErrors.length
              }
              onClick={run}
            >
              {state.running
                ? "Submitting…"
                : state.intent
                  ? "Retry same request"
                  : state.run?.status === "pending"
                    ? "Queued / running…"
                    : "Run test"}
            </button>
            <QuickPdf userId={user!.id} designId={initial.id} revision={state.saved.revision} refreshKey={`${displayedRun?.id ?? ""}:${displayedRun?.status ?? ""}`} dirty={session.dirty} placement="header" />
            {/* The report and share pages used to be reachable only by typing their address; every tab now links to them. */}
            <Link
              className="btn btn-sm"
              href={`/designs/${initial.id}/report`}
              data-testid="ws-report-link"
              title={session.dirty ? "The report covers the saved revision, not your unsaved changes." : "Open the report of this design and download it as a PDF."}
            >
              Report &amp; PDF
            </Link>
            <Link className="btn btn-sm" href={`/designs/${initial.id}/share`} data-testid="ws-share-link">
              Share
            </Link>
            <button
              className="btn btn-sm"
              type="button"
              data-testid="ws-export-json"
              title="Download the saved design as a JSON file you can import again."
              onClick={() => {
                const blob = new Blob([designExportText(state.saved)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = designExportFilename(state.saved.name);
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Download JSON
            </button>
            <button className="btn btn-ghost btn-sm" onClick={remove}>
              Delete
            </button>
          </div>
        </div>
        <nav ref={workspaceNav} className="tabs" aria-label="Design workspace">
          {WS_TABS.map((t) => (
            <Link
              key={t.id}
              className={`tab ${tab === t.id ? "active" : ""}`}
              aria-current={tab === t.id ? "page" : undefined}
              href={workspaceHref(initial.id, t.id, selection)}
            >
              {t.label}
              {!LIVE_TABS.includes(t.id) && (
                <span className="ph-mark">Later</span>
              )}
            </Link>
          ))}
        </nav>
      </div>
      <div className="ws-body stack lg m3-body">
        {(state.error || actionError) && (
          <p className="note fail" role="alert">
            {state.error || actionError}
          </p>
        )}
        {limitsPending && tab !== "limits" && (
          <p className="hint" role="status">
            A Limits search is pending. Run test becomes available when it
            finishes.
          </p>
        )}
        {state.intent && (
          <p className="note warn">
            Acceptance is unconfirmed. Retry the same request to recover its
            status. Your newer edits will be used only for a subsequent run.
          </p>
        )}
        {state.intent &&
          state.error.includes("Acceptance is unknown beyond the 24-hour") && (
            <button
              className="btn"
              onClick={() => {
                if (
                  window.confirm(
                    "The original acceptance is unknown. Check recent runs first. Starting another intent may duplicate that calculation. Continue?",
                  )
                )
                  session.abandonUncertainIntent();
              }}
            >
              Allow a deliberate new calculation
            </button>
          )}
        {state.conflict && (
          <button className="btn" onClick={resolveConflict}>
            Inspect current saved version
          </button>
        )}
        {current && (
          <section
            className="panel panel-b stack"
            aria-label="Save conflict resolution"
          >
            <h2 className="h3">
              Saved revision {current.revision}: {current.name}
            </h2>
            <p>
              Your draft remains in memory. Review the saved graph before
              deciding.
            </p>
            <details>
              <summary>Current saved inputs</summary>
              <pre className="m3-wrap">
                {JSON.stringify(
                  { graph: current.graph, traffic: current.traffic },
                  null,
                  2,
                )}
              </pre>
            </details>
            <div className="row">
              <button
                className="btn"
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard your draft and load this saved version?",
                    )
                  ) {
                    session.reload(current);
                    setCurrent(null);
                  }
                }}
              >
                Discard draft and reload
              </button>
              <button
                className="btn"
                onClick={() => {
                  if (
                    window.confirm(
                      "Keep your draft on this revision? The next save will replace the reviewed saved inputs.",
                    )
                  ) {
                    session.reapply(current);
                    setCurrent(null);
                  }
                }}
              >
                Reapply my draft deliberately
              </button>
            </div>
          </section>
        )}
        {tab === "edit" ? (
          <CanvasEditor
            session={session}
            focusNode={search.get("node") ?? undefined}
            live={live}
          />
        ) : tab === "history" || tab === "notes" || tab === "investigation" ? null : (
          <ValidationPanel session={session} />
        )}
        {state.design.description && (
          <details className="panel panel-b">
            <summary>Design description and assumptions</summary>
            <p className="m3-wrap">{state.design.description}</p>
          </details>
        )}
        {runQuery.isError && (
          <div className="note fail" role="alert">
            <p>Could not load the selected result.</p>
            <button className="btn" onClick={() => runQuery.refetch()}>
              Retry loading result
            </button>
          </div>
        )}
        {limitsQuery.isError && (
          <div className="note fail" role="alert">
            <p>Could not load the selected Limits search.</p>
            <button className="btn" onClick={() => limitsQuery.refetch()}>
              Retry loading Limits
            </button>
          </div>
        )}
        {tab === "investigation" ? (
          displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" ? (
            <div className="investigation-workspace stack lg">
              <div className="investigation-context"><div><span className="eyebrow">Selected simulation</span><p>Saved revision {displayedRun.designRevision} <span aria-hidden="true">·</span> Run {displayedRun.id.slice(0, 8)}</p></div><Link className="btn btn-ghost btn-sm" href={workspaceHref(initial.id, "results", selection)}>View model results</Link></div>
              <InvestigationReview key={user!.id + ":" + initial.id + ":" + displayedRun.id} designId={initial.id} runId={displayedRun.id} revision={displayedRun.designRevision} blocked={session.dirty || session.isRunStale(displayedRun)} expanded />
            </div>
          ) : (
            <section className="panel panel-b investigation-empty" aria-label="Investigation requires a completed result"><span className="eyebrow">Investigation</span><h2 className="h2">Start with a completed simulation</h2><p className="lede">Run your saved design, then return here to investigate its recorded results. Hypotheses and experiments will stay linked to that exact run.</p><Link className="btn" href={workspaceHref(initial.id, "results", selection)}>Go to results</Link></section>
          )
        ) : tab === "notes" ? (
          <NotesTab designId={initial.id} currentRevision={state.saved.revision} components={state.saved.graph.nodes.map((n) => ({ id: n.id, label: n.label }))} />
        ) : tab === "history" ? (
          <HistoryTab
            designId={initial.id}
            saved={state.saved}
            blocked={restoreBlocked}
            onRestored={restored}
          />
        ) : tab === "limits" ? (
          <LimitsTab
            designId={initial.id}
            run={displayedLimits}
            stale={session.isRunStale(displayedLimits)}
            selection={selection}
            finding={state.limitsRunning}
            uncertain={!!state.limitsIntent}
            canFind={
              !state.checking &&
              !simulationPending &&
              !limitsPending &&
              !state.conflict &&
              !state.gesture &&
              !state.inputErrors.length
            }
            blockedReason={
              simulationPending
                ? "A test run is pending. Find limits becomes available when it finishes."
                : state.inputErrors.length
                  ? "Correct the highlighted input before searching."
                  : state.conflict
                    ? "Resolve the save conflict before searching."
                    : undefined
            }
            onFind={findLimits}
          />
        ) : tab === "improve" ? (
          <ImproveTab
            designId={initial.id}
            savedRevision={state.saved.revision}
            run={displayedRun}
            stale={displayedRun ? session.isRunStale(displayedRun) : false}
            dirty={session.dirty}
            componentTypes={state.saved.graph.nodes.map((n) => n.type)}
            onApplyFix={applyFix}
          />
        ) : tab === "traffic" ? (
          <>
            <LivePreviewPanel v={live} />
            <TrafficTab session={session} run={displayedRun} />
          </>
        ) : (
          <>
            {tab === "results" && explainContext && <ExplainTrigger view={explainContext} />}
            <RunResults
              run={displayedRun}
              stale={session.isRunStale(displayedRun)}
              compact={tab === "edit"}
              onAsk={tab === "results" ? openConceptHelp : undefined}
              currentNodeIds={state.design.graph.nodes.map((n) => n.id)}
            />
            {tab === "results" && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" && <InvestigationReview key={user!.id + ":" + initial.id + ":" + displayedRun.id} designId={initial.id} runId={displayedRun.id} revision={displayedRun.designRevision} blocked={session.dirty || session.isRunStale(displayedRun)} />}
            {tab === "results" && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" && (
              <section className="panel stack" style={{ padding: 16 }} aria-label="Report and PDF" data-testid="results-report-panel">
                <h2 className="h3">Save or share this result</h2>
                <p className="hint">
                  A printable report of this design and this result, whether it passed, was strained or failed, with a PDF download.
                  {session.isRunStale(displayedRun) ? " The design has changed since this run, so the report describes the saved design as it was then." : ""}
                </p>
                <QuickPdf userId={user!.id} designId={initial.id} revision={displayedRun.designRevision} run={displayedRun.id} dirty={session.dirty} placement="results" />
                <div className="row">
                  <Link className="btn btn-primary" href={`/designs/${initial.id}/report?run=${displayedRun.id}`} data-testid="results-report-link">
                    Open report and download PDF
                  </Link>
                  <Link className="btn" href={`/designs/${initial.id}/share`}>
                    Share
                  </Link>
                  <PublishPanel designId={initial.id} revision={displayedRun.designRevision} runId={displayedRun.id} defaultTitle={state.saved.name} />
                  <Link className="btn" href={`/designs/${initial.id}/history`} data-testid="results-compare-link">
                    Compare with an earlier version
                  </Link>
                </div>
              </section>
            )}
            {tab === "results" && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" && (
              <SuggestedFixes
                key={displayedRun.id + ":" + state.saved.revision}
                designId={initial.id}
                savedRevision={state.saved.revision}
                runId={displayedRun.id}
                runRevision={displayedRun.designRevision}
                verdict={displayedRun.result.summary.verdict}
                stale={session.isRunStale(displayedRun)}
                dirty={session.dirty}
                onApply={(fix) => applyFix(fix.graph as unknown as Graph, "fix:" + fix.id)}
              />
            )}
            {tab === "results" && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" && (
              <LoadLadder
                key={"ladder:" + displayedRun.id + ":" + state.saved.revision}
                designId={initial.id}
                savedRevision={state.saved.revision}
                runId={displayedRun.id}
                runRevision={displayedRun.designRevision}
                stale={session.isRunStale(displayedRun)}
              />
            )}
            {tab === "results" && displayedRun?.status === "completed" && displayedRun.result.kind === "simulation" && (
              <WhatIfPanel
                key={"whatif:" + displayedRun.id + ":" + state.saved.revision}
                designId={initial.id}
                savedRevision={state.saved.revision}
                runId={displayedRun.id}
                runRevision={displayedRun.designRevision}
                stale={session.isRunStale(displayedRun)}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
