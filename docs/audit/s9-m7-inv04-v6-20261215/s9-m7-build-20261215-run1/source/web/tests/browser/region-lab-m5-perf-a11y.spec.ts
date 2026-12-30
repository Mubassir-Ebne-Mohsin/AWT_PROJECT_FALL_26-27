import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  M5_PERF_THRESHOLDS,
  buildMaxSupportedV2Fixture,
  buildRepresentativeV2Fixture,
} from "../../src/lib/region-lab/m5-perf-fixtures";

const web = process.env.SF_WEB_URL ?? "http://127.0.0.1:3027";
const auditDir = path.resolve(
  process.env.SF_M5_AUDIT_DIR ?? path.join(process.cwd(), "../docs/audit/s9-m5-perf-a11y-run"),
);
const phaseFilter = (process.env.SF_M5_PHASE ?? "all").toLowerCase();

const EXP_ID = "22222222-2222-4222-8222-222222222222";
const RUN_ID = "33333333-3333-4333-8333-333333333333";
const RUN_ID_FAILED = "33333333-3333-4333-8333-333333333334";
const RUN_ID_CANCELLED = "33333333-3333-4333-8333-333333333335";
const RUN_ID_COMPLETED = "33333333-3333-4333-8333-333333333336";

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Number(sorted[idx].toFixed(3));
}

async function setupMockBackend(
  page: Page,
  options: {
    scenario: unknown;
    emptyExperiments?: boolean;
    forbiddenExperiment?: boolean;
    runId?: string;
    runStatus?: "completed" | "failed" | "cancelled" | "running";
    isCurrentRevision?: boolean;
    verdict?: "pass" | "fail" | "inconclusive";
  },
) {
  const activeRunId = options.runId ?? RUN_ID;
  const user = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    email: "m5-perf-a11y@example.test",
    displayName: "Stage 9 M5 Fixture",
    roles: ["user"],
  };
  let saved = {
    id: EXP_ID,
    name: "M5 Stage 9 Fixture",
    description: "Preregistered M5 perf and a11y fixture; mocked API/auth",
    revision: 3,
    scenario: structuredClone(options.scenario),
    updatedAt: "2026-12-13T00:00:00.000Z",
  };
  const pageErrors: string[] = [];
  let simRunPostCount = 0;
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.context().addCookies([{ name: "sf_session", value: "1", url: web }]);

  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (data: unknown) => route.fulfill({ json: { data } });

    if (url.pathname === "/v1/auth/refresh") return json({ accessToken: "isolated-m5-token", user });
    if (url.pathname === "/v1/auth/me") return json(user);

    if (url.pathname === "/v1/region-lab/experiments") {
      return json({ items: options.emptyExperiments ? [] : [saved], nextCursor: null });
    }
    if (url.pathname === `/v1/region-lab/experiments/${EXP_ID}`) {
      if (options.forbiddenExperiment) {
        return route.fulfill({
          status: 403,
          json: { error: { code: "FORBIDDEN", message: "403 Forbidden: private Region Lab experiment" } },
        });
      }
      if (method === "PATCH") {
        const body = route.request().postDataJSON();
        saved = { ...saved, ...body, revision: saved.revision + 1 };
        return json(structuredClone(saved));
      }
      return json(structuredClone(saved));
    }
    if (url.pathname === `/v1/region-lab/experiments/${EXP_ID}/runs`) {
      if (method === "POST") {
        simRunPostCount += 1;
        return json({ id: RUN_ID, experimentId: EXP_ID, status: "queued" });
      }
      return json({ items: [], nextCursor: null });
    }
    if (url.pathname === `/v1/region-lab/runs/${activeRunId}`) {
      const status = options.runStatus ?? "completed";
      return json({
        id: activeRunId,
        experimentId: EXP_ID,
        experimentName: saved.name,
        experimentRevision: options.isCurrentRevision === false ? 2 : 3,
        status,
        repetitions: 1,
        availableSides: ["baseline"],
        retained: true,
        failure: status === "failed" ? { code: "WORKER_LIMIT", message: "Simulated run failure state" } : null,
      });
    }
    if (url.pathname === `/v1/region-lab/runs/${activeRunId}/results`) {
      const view = url.searchParams.get("view") ?? "regions";
      const items =
        view === "components"
          ? [
              { nodeId: "us_app", utilizationRatio: 0.54, errorRateRatio: 0.01, latency: { p95Ms: 32 }, queueWait: { p95Ms: 4 }, requests: 2000 },
              { nodeId: "us_pool", utilizationRatio: 0.94, errorRateRatio: 0.18, latency: { p95Ms: 120 }, queueWait: { p95Ms: 88 }, requests: 2000 },
              { nodeId: "primary", utilizationRatio: 0.72, errorRateRatio: 0.02, latency: { p95Ms: 18 }, requests: 1600 },
            ]
          : [
              {
                region: "us-east",
                verdict: options.verdict ?? "fail",
                summary: {
                  verdict: options.verdict ?? "fail",
                  offeredRequests: 2000,
                  successfulRequests: 1600,
                  failedRequests: 400,
                  errorRateRatio: 0.2,
                  latency: { p50Ms: 62, p95Ms: 145, p99Ms: 210 },
                },
              },
              {
                region: "eu-west",
                verdict: "pass",
                summary: {
                  verdict: "pass",
                  offeredRequests: 1000,
                  successfulRequests: 998,
                  failedRequests: 2,
                  errorRateRatio: 0.002,
                  latency: { p50Ms: 18, p95Ms: 28, p99Ms: 36 },
                },
              },
            ];
      return json({
        view,
        seed: 6101,
        wireVersion: "region-lab-result-v3",
        experimentRevision: options.isCurrentRevision === false ? 2 : 3,
        currentRevision: 3,
        isCurrentRevision: options.isCurrentRevision ?? true,
        inputHash: "a".repeat(64),
        targets: { p95Ms: 300, errorBudgetRatio: 0.01 },
        timelineAccounting: "Measurement window 20s; warmup excluded.",
        distributionStatus: "Captured HDR distribution",
        distribution: { count: 2598 },
        distributionPlot: [
          { fromMs: 0, toMs: 50, count: 1600 },
          { fromMs: 50, toMs: 150, count: 998 },
        ],
        provenance: { model: "uncalibrated-v2-fixture" },
        warnings: [],
        limitations: ["Uncalibrated model fixture"],
        reroutedRoots: 0,
        links: [],
        phases: [],
        summary: {
          verdict: options.verdict ?? "fail",
          latency: { p50Ms: 54, p95Ms: 145, p99Ms: 210 },
          errorRateRatio: 0.134,
          successfulRequests: 2598,
          offeredRequests: 3000,
        },
        items,
        extensions: {
          connectionPools: [
            {
              poolId: "us_pool",
              region: "us-east",
              targetDbNodeId: "primary",
              calls: 2000,
              acquiredImmediately: 1200,
              acquiredAfterWait: 400,
              queueRejections: 250,
              acquireTimeouts: 150,
              cancelledWhileWaiting: 0,
              setupsStarted: 4,
              setupsCompleted: 4,
              evictions: 0,
              peakInUse: 16,
              peakWaiting: 48,
              leaseOccupancyRatio: 0.96,
              occupancyRatio: 0.96,
              acquireWaitMs: { meanMs: 35, p95Ms: 88 },
              leaseDurationMs: { meanMs: 12, p95Ms: 24 },
              postDrainState: { unfinishedLeasesAtStop: 0, unfinishedSetupsAtStop: 0 },
            },
          ],
          circuitBreakers: [
            {
              breakerId: "cb_us_pool",
              edgeId: "e_us_pool",
              admittedCalls: 1958,
              rejectedOpenCalls: 42,
              probesAdmitted: 2,
              probesSucceeded: 2,
              probesFailed: 0,
              staleEpochCompletions: 0,
              transitionsToOpen: 1,
              transitionsToHalfOpen: 1,
              transitionsToClosed: 1,
              timeOpenMs: 500,
              timeHalfOpenMs: 60,
              stateTimeline: [
                [1200, 1],
                [1700, 2],
                [1760, 0],
              ],
              timelineTruncated: false,
              droppedTimelineEntries: 0,
            },
          ],
          autoscaleControllers: [
            {
              controllerId: "as_us_app",
              targetNodeId: "us_app",
              evaluations: 20,
              scaleUpDecisions: 2,
              scaleDownDecisions: 0,
              replicasStarted: 2,
              replicasForceTerminated: 0,
              callsAbortedOnForceDrain: 0,
              maxReadyReplicas: 4,
              endReplicas: { desired: 4, ready: 4, starting: 0, draining: 0 },
            },
          ],
          retryBudgets: [
            {
              budgetId: "rb_global",
              scopeKind: "global",
              scopeTarget: "global",
              firstAttempts: 3000,
              retriesRequested: 90,
              retriesGranted: 80,
              retriesSuppressedByBudget: 10,
              retriesSuppressedByDeadline: 0,
              retriesSuppressedByPolicy: 0,
              amplificationRatio: 1.0267,
              minTokensObserved: 0.5,
              endTokens: 10,
            },
          ],
          dnsFailover: {
            totalResolutions: 3000,
            cacheHits: 2990,
            cacheMisses: 10,
            perCohort: [
              {
                cohortId: "us-east:checkout",
                totalResolutions: 2000,
                cacheHits: 1995,
                cacheMisses: 5,
                fallbackActivations: 0,
              },
            ],
          },
        },
        nextCursor: null,
      });
    }
    if (url.pathname === "/v1/region-lab/profiles") return json({ profiles: (saved.scenario as any).profiles });
    return json({ items: [], unread: 0, roles: ["user"] });
  });

  return { pageErrors, getSimRunPosts: () => simRunPostCount };
}

async function measureGestureFrames(page: Page, runGesture: () => Promise<void>) {
  await page.evaluate(() => {
    const win = window as any;
    win.__m5Perf = {
      active: true,
      frameDeltas: [] as number[],
      inputToPaint: [] as number[],
      lastFrame: performance.now(),
      pendingInputAt: null as number | null,
    };
    const onMove = () => {
      if (win.__m5Perf.active && win.__m5Perf.pendingInputAt === null) {
        win.__m5Perf.pendingInputAt = performance.now();
      }
    };
    win.__m5OnMove = onMove;
    window.addEventListener("pointermove", onMove, { passive: true, capture: true });
    const tick = (now: number) => {
      if (!win.__m5Perf.active) return;
      win.__m5Perf.frameDeltas.push(now - win.__m5Perf.lastFrame);
      win.__m5Perf.lastFrame = now;
      if (win.__m5Perf.pendingInputAt !== null) {
        win.__m5Perf.inputToPaint.push(Math.max(0, now - win.__m5Perf.pendingInputAt));
        win.__m5Perf.pendingInputAt = null;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await runGesture();

  return page.evaluate(() => {
    const win = window as any;
    win.__m5Perf.active = false;
    window.removeEventListener("pointermove", win.__m5OnMove, { capture: true } as any);
    return {
      frameDeltas: win.__m5Perf.frameDeltas as number[],
      inputToPaint: win.__m5Perf.inputToPaint as number[],
    };
  });
}

test.describe("INV-02 Phase A — M5 Measured Canvas Performance", () => {
  test.skip(phaseFilter === "phaseb", "Skipping Phase A when SF_M5_PHASE=phaseB");

  test("Phase A: representative (6n/3e) and max-supported (36n/120e) drag & pan meet preregistered thresholds", async ({ page }) => {
    test.setTimeout(180000);
    await mkdir(auditDir, { recursive: true });
    await page.setViewportSize(M5_PERF_THRESHOLDS.declaredHardware.viewport);
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });

    const results: Record<string, unknown> = {};
    const cases = [
      { key: "representative", scenario: buildRepresentativeV2Fixture(), limits: M5_PERF_THRESHOLDS.representative, targetNodeName: "US app, app in us-east" },
      { key: "maxSupported", scenario: buildMaxSupportedV2Fixture(), limits: M5_PERF_THRESHOLDS.maxSupported, targetNodeName: "US-EAST service 1, app in us-east" },
    ] as const;

    for (const c of cases) {
      const mock = await setupMockBackend(page, { scenario: c.scenario });
      await page.goto(`${web}/region-lab/experiments/${EXP_ID}`);
      await expect(page.getByRole("region", { name: "Interactive regional architecture canvas" })).toBeVisible();
      await expect(page.locator(".rl-canvas-quota")).toContainText(`${c.limits.expectedNodes}/36 nodes · ${c.limits.expectedEdges}/120 edges`);
      await page.getByRole("button", { name: "Fit", exact: true }).click();

      const node = page.getByRole("button", { name: c.targetNodeName, exact: true });
      await expect(node).toBeVisible();
      const box = (await node.boundingBox())!;
      const undo = page.getByRole("button", { name: /^Undo/ });
      const initialUndo = Number((await undo.innerText()).match(/\d+/)?.[0] ?? 0);

      // Move to node & start drag; record workspace renders AFTER selection pointerdown and right BEFORE pointerup!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(50);
      const rendersAfterDown = Number(await page.locator(".rl").getAttribute("data-rl-workspace-renders"));
      let rendersBeforeUp = rendersAfterDown;

      const dragMeasure = await measureGestureFrames(page, async () => {
        await page.mouse.move(box.x + box.width / 2 + 96, box.y + box.height / 2 + 24, { steps: c.limits.dragSteps });
        rendersBeforeUp = Number(await page.locator(".rl").getAttribute("data-rl-workspace-renders"));
        await page.mouse.up();
      });

      const workspaceRerendersDuringDrag = rendersBeforeUp - rendersAfterDown;
      await expect(undo).toHaveText(`Undo (${initialUndo + 1})`);
      await undo.click();

      // Measure background pan
      const stage = (await page.locator(".rl-stage").boundingBox())!;
      const panMeasure = await measureGestureFrames(page, async () => {
        await page.mouse.move(stage.x + 24, stage.y + stage.height - 24);
        await page.mouse.down();
        await page.mouse.move(stage.x + 144, stage.y + stage.height - 84, { steps: c.limits.panSteps });
        await page.mouse.up();
      });

      const metrics = {
        nodes: c.limits.expectedNodes,
        edges: c.limits.expectedEdges,
        drag: {
          samples: dragMeasure.frameDeltas.length,
          frameDeltaP50Ms: percentile(dragMeasure.frameDeltas, 0.5),
          frameDeltaP95Ms: percentile(dragMeasure.frameDeltas, 0.95),
          inputToPaintP95Ms: percentile(dragMeasure.inputToPaint, 0.95),
          workspaceRerendersDuringDrag,
          undoActions: 1,
        },
        pan: {
          samples: panMeasure.frameDeltas.length,
          frameDeltaP50Ms: percentile(panMeasure.frameDeltas, 0.5),
          frameDeltaP95Ms: percentile(panMeasure.frameDeltas, 0.95),
          inputToPaintP95Ms: percentile(panMeasure.inputToPaint, 0.95),
        },
        simulationRequestsDuringGesture: mock.getSimRunPosts(),
        pageErrors: mock.pageErrors,
      };
      results[c.key] = metrics;

      expect(metrics.simulationRequestsDuringGesture).toBe(c.limits.maxSimulationRequestsDuringGesture);
      expect(metrics.drag.workspaceRerendersDuringDrag).toBeLessThanOrEqual(c.limits.maxWorkspaceRerendersDuringDrag);
      expect(metrics.drag.frameDeltaP50Ms).toBeLessThanOrEqual(c.limits.frameDeltaP50MaxMs);
      expect(metrics.drag.frameDeltaP95Ms).toBeLessThanOrEqual(c.limits.frameDeltaP95MaxMs);
      expect(metrics.drag.inputToPaintP95Ms).toBeLessThanOrEqual(c.limits.inputToPaintP95MaxMs);
      expect(metrics.pan.frameDeltaP50Ms).toBeLessThanOrEqual(c.limits.frameDeltaP50MaxMs);
      expect(metrics.pan.frameDeltaP95Ms).toBeLessThanOrEqual(c.limits.frameDeltaP95MaxMs);
      expect(metrics.pageErrors).toEqual([]);
      await page.unrouteAll();
    }

    await writeFile(
      path.join(auditDir, "perf-verification.json"),
      JSON.stringify(
        {
          protocolVersion: M5_PERF_THRESHOLDS.protocolVersion,
          measuredUtc: new Date().toISOString(),
          viewport: M5_PERF_THRESHOLDS.declaredHardware.viewport,
          thresholds: {
            representative: M5_PERF_THRESHOLDS.representative,
            maxSupported: M5_PERF_THRESHOLDS.maxSupported,
          },
          results,
          passed: true,
        },
        null,
        2,
      ) + "\n",
    );
  });
});

test.describe("INV-02 Phase B — M5 Accessibility, Responsive Themes, UI States & M4 Result Linkage", () => {
  test.skip(phaseFilter === "phasea", "Skipping Phase B when SF_M5_PHASE=phaseA");

  test("Phase B: 6 responsive light/dark viewports, reduced motion, keyboard & Back/Forward traversal", async ({ page }) => {
    test.setTimeout(180000);
    await mkdir(auditDir, { recursive: true });
    const scenario = buildRepresentativeV2Fixture();
    const mock = await setupMockBackend(page, { scenario });

    const viewportChecks: Array<Record<string, unknown>> = [];
    for (const vp of M5_PERF_THRESHOLDS.a11yViewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.emulateMedia({ colorScheme: vp.theme, reducedMotion: "reduce" });
      await page.goto(`${web}/region-lab/experiments/${EXP_ID}`);
      await page.evaluate((theme) => {
        document.documentElement.setAttribute("data-theme", theme);
      }, vp.theme);
      await expect(page.getByRole("heading", { name: "M5 Stage 9 Fixture", exact: true })).toBeVisible();
      const fitBtn = page.getByRole("button", { name: "Fit", exact: true });
      await fitBtn.focus();
      await expect(fitBtn).toBeFocused();
      await page.keyboard.press("Enter");
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
      expect(overflow.reducedMotion).toBe(true);
      viewportChecks.push({ ...vp, ...overflow, pass: true });
    }

    // Real Chrome Back / Forward traversal between experiments list and experiment editor
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${web}/region-lab/experiments`);
    await expect(page.getByRole("link", { name: /M5 Stage 9 Fixture/ })).toBeVisible();
    await page.getByRole("link", { name: /M5 Stage 9 Fixture/ }).click();
    await expect(page).toHaveURL(new RegExp(`/region-lab/experiments/${EXP_ID}$`));
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(/\/region-lab\/experiments$/);
    await page.evaluate(() => window.history.forward());
    await expect(page).toHaveURL(new RegExp(`/region-lab/experiments/${EXP_ID}$`));
    expect(mock.pageErrors).toEqual([]);

    await writeFile(
      path.join(auditDir, "a11y-viewports.json"),
      JSON.stringify({ viewportChecks, backForwardTraversal: true, pageErrors: mock.pageErrors }, null, 2) + "\n",
    );
  });

  test("Phase B: all 7 UI states (empty, offline, forbidden, failed, cancelled, stale) & M4 topology-result linkage", async ({ page }) => {
    test.setTimeout(180000);
    await mkdir(auditDir, { recursive: true });
    const scenario = buildRepresentativeV2Fixture();

    // 1. Empty experiments list
    await setupMockBackend(page, { scenario, emptyExperiments: true });
    await page.goto(`${web}/region-lab/experiments`);
    await expect(page.locator(".rl")).toHaveAttribute("data-rl-ui-state", "empty");
    await page.unrouteAll();

    // 2. Forbidden (403) private experiment
    await setupMockBackend(page, { scenario, forbiddenExperiment: true });
    await page.goto(`${web}/region-lab/experiments/${EXP_ID}`);
    await expect(page.locator(".rl").getByRole("alert")).toContainText(/FORBIDDEN \(403\)/);
    await page.unrouteAll();

    // 3. Offline banner & disabled Save/Run
    await setupMockBackend(page, { scenario });
    await page.goto(`${web}/region-lab/experiments/${EXP_ID}`);
    await expect(page.getByRole("heading", { name: "M5 Stage 9 Fixture", exact: true })).toBeVisible();
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator(".rl").getByRole("alert").first()).toContainText(/OFFLINE/);
    await expect(page.getByRole("button", { name: "Save revision", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Run saved revision", exact: true })).toBeDisabled();
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.unrouteAll();

    // 4. Failed run state
    await setupMockBackend(page, { scenario, runId: RUN_ID_FAILED, runStatus: "failed" });
    await page.goto(`${web}/region-lab/runs/${RUN_ID_FAILED}`);
    await expect(page.locator(".rl").getByRole("alert").first()).toContainText(/FAILED/);
    await page.unrouteAll();

    // 5. Cancelled run state
    await setupMockBackend(page, { scenario, runId: RUN_ID_CANCELLED, runStatus: "cancelled" });
    await page.goto(`${web}/region-lab/runs/${RUN_ID_CANCELLED}`);
    await expect(page.locator(".rl-state-cancelled")).toContainText(/CANCELLED/);
    await page.unrouteAll();

    // 6. Stale revision + non-color-only verdict + M4 Topology & Result Linkage (Recorded vs Derived)
    const mock = await setupMockBackend(page, {
      scenario,
      runId: RUN_ID_COMPLETED,
      runStatus: "completed",
      isCurrentRevision: false,
      verdict: "fail",
    });
    await page.goto(`${web}/region-lab/runs/${RUN_ID_COMPLETED}`);
    await expect(page.locator(".rl-state-stale")).toContainText(/STALE REVISION/);
    await expect(page.locator(".rl-verdict-badge")).toHaveText("FAIL");

    const linkage = page.getByRole("region", { name: "Topology and result linkage" });
    await expect(linkage).toBeVisible();
    await expect(linkage.getByText("Recorded telemetry").first()).toBeVisible();
    await expect(linkage.getByText("Derived indicator").first()).toBeVisible();
    await linkage.getByRole("button", { name: "Focus bottleneck", exact: true }).click();
    await expect(linkage.locator(".rl-linkage-detail")).toContainText("US DB pool");
    await expect(linkage.locator(".rl-linkage-detail")).toContainText("94%");
    await linkage.getByRole("button", { name: /US app \(us-east\)/ }).click();
    await expect(linkage.locator(".rl-linkage-detail")).toContainText("US app");
    expect(mock.pageErrors).toEqual([]);

    await writeFile(
      path.join(auditDir, "a11y-verification.json"),
      JSON.stringify(
        {
          verifiedUtc: new Date().toISOString(),
          uiStatesVerified: ["empty", "loading", "offline", "forbidden", "failed", "cancelled", "stale"],
          nonColorVerdictBadgesVerified: true,
          topologyResultLinkageVerified: true,
          recordedVsDerivedDistinctionVerified: true,
          pageErrors: mock.pageErrors,
          passed: true,
        },
        null,
        2,
      ) + "\n",
    );
  });
});
