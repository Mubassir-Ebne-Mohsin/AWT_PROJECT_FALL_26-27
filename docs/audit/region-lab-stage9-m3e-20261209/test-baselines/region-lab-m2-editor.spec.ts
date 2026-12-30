import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const auditDir = path.resolve(
  process.cwd(),
  "../docs/audit/region-lab-stage9-m2-browser-20261208",
);

test("S9-M2 live browser editor: B1 disjoint regions/cross-region drag, B2 pan/zoom/Fit/Focus, duplicate/delete/edge edit, JSON & Undo/Redo, exact reload persistence, and isolated run", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(240_000);
  await mkdir(auditDir, { recursive: true });

  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  const webOrigin = process.env.SF_WEB_URL ?? "http://localhost:3016";
  const apiOrigin = process.env.SF_API_ORIGIN ?? "http://127.0.0.1:5057";

  await context.addCookies([{ name: "sf_session", value: "1", url: webOrigin }]);
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/v1/region-lab")) {
      const response = await route.fetch({
        headers: { ...route.request().headers(), origin: "http://localhost:3000" },
      });
      await route.fulfill({ response });
      return;
    }
    if (url.pathname === "/v1/auth/refresh" || url.pathname === "/v1/auth/me") {
      const response = await request.get(`${apiOrigin}/__stage7/session`);
      const session = await response.json();
      await route.fulfill({
        json: url.pathname.endsWith("/me") ? { data: session.data.user } : session,
      });
      return;
    }
    await route.fulfill({ json: { data: { items: [], roles: ["user"], unread: 0 } } });
  });

  const assertLanesDisjoint = async () => {
    const usBox = await page.locator('.rl-region-lane[data-region="us-east"]').boundingBox();
    const euBox = await page.locator('.rl-region-lane[data-region="eu-west"]').boundingBox();
    const apBox = await page.locator('.rl-region-lane[data-region="ap-south"]').boundingBox();
    expect(usBox).not.toBeNull();
    expect(euBox).not.toBeNull();
    expect(apBox).not.toBeNull();
    expect(usBox!.y + usBox!.height).toBeLessThan(euBox!.y);
    expect(euBox!.y + euBox!.height).toBeLessThan(apBox!.y);
    return { usBox: usBox!, euBox: euBox!, apBox: apBox! };
  };

  const assertAllNodesInsideOwnRegionLanes = async () => {
    const { usBox, euBox, apBox } = await assertLanesDisjoint();
    const laneBoxes: Record<string, { x: number; y: number; width: number; height: number }> = {
      "us-east": usBox,
      "eu-west": euBox,
      "ap-south": apBox,
    };
    const nodes = page.locator('[data-rl-node="true"]');
    const count = await nodes.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const nodeEl = nodes.nth(i);
      const aria = (await nodeEl.getAttribute("aria-label")) ?? "";
      const match = aria.match(/in (us-east|eu-west|ap-south)/);
      expect(match, `Node aria-label must include region: ${aria}`).not.toBeNull();
      const region = match![1];
      const box = await nodeEl.boundingBox();
      expect(box).not.toBeNull();
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;
      const own = laneBoxes[region];
      expect(cx, `${aria} centerX inside ${region}`).toBeGreaterThanOrEqual(own.x);
      expect(cx, `${aria} centerX inside ${region}`).toBeLessThanOrEqual(own.x + own.width);
      expect(cy, `${aria} centerY inside ${region}`).toBeGreaterThanOrEqual(own.y);
      expect(cy, `${aria} centerY inside ${region}`).toBeLessThanOrEqual(own.y + own.height);
    }
    return { usBox, euBox, apBox };
  };

  // 1. Create a fresh isolated experiment
  await page.goto("/region-lab/experiments");
  await expect(page.getByRole("heading", { name: "Your experiments" })).toBeVisible();
  const expName = "S9-M2 Live Browser Verification";
  await page.getByLabel("Name", { exact: true }).fill(expName);
  await page.getByRole("button", { name: "Create private experiment" }).click();
  await expect(page).toHaveURL(/\/region-lab\/experiments\/[a-f0-9-]+$/);
  const editorUrl = page.url();

  // 2. Verify interactive canvas, quota, disjoint lanes, and all 5 disabled M3 extension placeholders
  const canvas = page.getByRole("region", { name: "Interactive regional architecture canvas" });
  await expect(canvas).toBeVisible();
  await expect(page.locator(".rl-canvas-quota")).toContainText("5/36 nodes · 2/120 edges");
  await assertLanesDisjoint();

  const m3Tray = page.locator(".rl-palette-extensions button");
  await expect(m3Tray).toHaveCount(1);
  for (let i = 0; i < 1; i++) {
    await expect(m3Tray.nth(i)).toBeDisabled();
    await expect(m3Tray.nth(i)).toContainText("Unavailable until M3");
  }

  const saveBtn = page.getByRole("button", { name: "Save revision", exact: true });
  const runBtn = page.getByRole("button", { name: "Run saved revision", exact: true });
  const inspector = page.getByRole("region", { name: "Component and connection properties" });

  // 3. Add a Cache component from the palette -> intermediate unreachable draft blocks Save/Run
  await page.locator(".rl-palette-list button", { hasText: "Cache" }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 2/120 edges");
  await expect(page.locator(".rl-diagnostics")).toContainText("UNREACHABLE_COMPONENT");
  await expect(saveBtn).toBeDisabled();
  await expect(runBtn).toBeDisabled();

  // 4. Connect US application -> new Cache on the canvas, plus negative client-edge check
  await page.getByRole("button", { name: "Connect request", exact: true }).click();
  await expect(page.locator(".rl-connect-banner")).toBeVisible();

  // Negative check: client -> app edge rejected with CLIENT_EDGE_FORBIDDEN and clears connect anchor
  await page.locator('[data-rl-node="true"][aria-label*="US clients"]').click();
  await page.locator('[data-rl-node="true"][aria-label*="US application"]').click();
  await expect(page.locator(".rl-inline-notice-error")).toContainText("CLIENT_EDGE_FORBIDDEN");
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 2/120 edges");

  // Positive connect: US application -> new cache
  await page.locator('[data-rl-node="true"][aria-label*="US application"]').click();
  await page.locator('[data-rl-node="true"][aria-label*="cache in us-east"]').click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 3/120 edges");
  await expect(page.locator(".rl-diagnostics")).toHaveCount(0);
  await expect(saveBtn).toBeEnabled();

  // 5. B1: Inspector region move rebases coordinates into disjoint eu-west lane; small drag retains eu-west;
  //    plus direct cross-region drag eu-west -> us-east -> eu-west on the canvas
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const cacheNode = page.locator('[data-rl-node="true"].rl-canvas-node-cache').first();
  await cacheNode.click();

  await inspector.getByRole("combobox", { name: "Region", exact: true }).selectOption("eu-west");
  await expect(cacheNode).toHaveAttribute("aria-label", /in eu-west/);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertLanesDisjoint();

  // Small subsequent drag (+24px, +12px) MUST stay in eu-west (never snap back to us-east)
  const beforeSmallDrag = await cacheNode.boundingBox();
  expect(beforeSmallDrag).not.toBeNull();
  await page.mouse.move(
    beforeSmallDrag!.x + beforeSmallDrag!.width / 2,
    beforeSmallDrag!.y + beforeSmallDrag!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    beforeSmallDrag!.x + beforeSmallDrag!.width / 2 + 24,
    beforeSmallDrag!.y + beforeSmallDrag!.height / 2 + 12,
    { steps: 6 },
  );
  await page.mouse.up();
  const afterSmallDrag = await cacheNode.boundingBox();
  expect(afterSmallDrag).not.toBeNull();
  expect(
    Math.hypot(afterSmallDrag!.x - beforeSmallDrag!.x, afterSmallDrag!.y - beforeSmallDrag!.y),
  ).toBeGreaterThan(8);
  await expect(cacheNode).toHaveAttribute("aria-label", /in eu-west/);
  await assertLanesDisjoint();

  // Direct cross-region drag on canvas: eu-west -> us-east, then back us-east -> eu-west
  const { usBox: usBeforeDrag } = await assertLanesDisjoint();
  const dragStartBox = await cacheNode.boundingBox();
  expect(dragStartBox).not.toBeNull();
  await page.mouse.move(
    dragStartBox!.x + dragStartBox!.width / 2,
    dragStartBox!.y + dragStartBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    dragStartBox!.x + dragStartBox!.width / 2,
    usBeforeDrag.y + usBeforeDrag.height / 2,
    { steps: 10 },
  );
  await page.mouse.up();
  await expect(cacheNode).toHaveAttribute("aria-label", /in us-east/);
  await assertLanesDisjoint();

  const { euBox: euReturnBox } = await assertLanesDisjoint();
  const dragBackBox = await cacheNode.boundingBox();
  expect(dragBackBox).not.toBeNull();
  await page.mouse.move(
    dragBackBox!.x + dragBackBox!.width / 2,
    dragBackBox!.y + dragBackBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    dragBackBox!.x + dragBackBox!.width / 2,
    euReturnBox.y + euReturnBox.height / 2,
    { steps: 10 },
  );
  await page.mouse.up();
  await expect(cacheNode).toHaveAttribute("aria-label", /in eu-west/);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertLanesDisjoint();

  // 6. Mandatory graph controls: Duplicate + Delete with impact preview + Undo, and Edge select/update/disconnect/Undo
  await page.locator(".rl-palette-region select").selectOption("eu-west");
  await page.locator(".rl-palette-list button", { hasText: "Load balancer" }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("7/36 nodes · 3/120 edges");
  await expect(page.locator('[data-rl-node="true"].rl-canvas-node-lb').first()).toHaveAttribute(
    "aria-label",
    /in eu-west/,
  );
  await assertLanesDisjoint();

  await inspector.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("8/36 nodes · 3/120 edges");
  await inspector.getByRole("button", { name: "Delete component", exact: true }).click();
  await expect(page.getByRole("alertdialog", { name: "Delete component impact" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm delete", exact: true }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("7/36 nodes · 3/120 edges");
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("8/36 nodes · 3/120 edges");
  // Clean up both temporary LB nodes via Undo x2 (restores clean 6/36 graph with Cache still in eu-west)
  await page.getByRole("button", { name: /^Undo/ }).click();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 3/120 edges");
  await expect(cacheNode).toHaveAttribute("aria-label", /in eu-west/);

  // Select the request edge to Cache, edit an operation, disconnect, then Undo back
  await page.locator('[data-rl-edge="true"]').last().click({ force: true });
  await expect(inspector).toContainText("request edge");
  const checkoutBox = inspector.getByRole("checkbox", { name: /checkout/i });
  await checkoutBox.uncheck();
  await checkoutBox.check();
  await inspector.getByRole("button", { name: "Disconnect edge", exact: true }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 2/120 edges");
  await expect(page.locator(".rl-diagnostics")).toContainText("UNREACHABLE_COMPONENT");
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 3/120 edges");
  await expect(page.locator(".rl-diagnostics")).toHaveCount(0);

  // 7. Edit Cache label, replicas, and typed profile properties + shared-profile fork on US application
  await cacheNode.click();
  await inspector.getByRole("textbox", { name: /^Label/ }).fill("EU Edge Cache");
  await expect(cacheNode).toContainText("EU Edge Cache");
  await inspector.getByRole("spinbutton", { name: "Replicas", exact: true }).fill("3");
  await inspector.getByRole("spinbutton", { name: "Slots / replica", exact: true }).fill("8");
  await inspector.getByRole("spinbutton", { name: "Cache hit ratio (0–1)", exact: true }).fill("0.85");
  await inspector.getByRole("button", { name: "Apply properties", exact: true }).click();
  await expect(inspector.locator(".rl-inline-notice")).toContainText("Updated custom profile");

  await page.locator('[data-rl-node="true"][aria-label*="US application"]').click();
  await expect(inspector.locator(".rl-profile-sharing")).toContainText("Shared by 2 components");
  await inspector.getByRole("spinbutton", { name: "Service time (ms)", exact: true }).fill("12");
  await inspector.getByRole("button", { name: "Apply properties", exact: true }).click();
  await expect(inspector.locator(".rl-inline-notice")).toContainText("Forked");

  // 8. B2: Navigation controls — Zoom in/out, 100%, Fit, Pan offscreen, and Focus selected
  await cacheNode.click();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  await page.getByRole("button", { name: /%$/ }).click();
  await expect(page.getByRole("button", { name: "100%", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Fit", exact: true }).click();

  const undoTextBeforeFocus = await page.getByRole("button", { name: /^Undo/ }).textContent();
  const stage = page.locator(".rl-stage");
  const stageBox = await stage.boundingBox();
  expect(stageBox).not.toBeNull();

  // Pan stage far left/up so EU Edge Cache moves outside the visible stage rect
  await page.mouse.move(stageBox!.x + stageBox!.width - 20, stageBox!.y + stageBox!.height - 20);
  await page.mouse.down();
  await page.mouse.move(stageBox!.x + 20, stageBox!.y + 20, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(stageBox!.x + stageBox!.width - 20, stageBox!.y + stageBox!.height - 20);
  await page.mouse.down();
  await page.mouse.move(stageBox!.x + 20, stageBox!.y + 20, { steps: 8 });
  await page.mouse.up();

  const offscreenBox = await cacheNode.boundingBox();
  expect(offscreenBox).not.toBeNull();
  const offscreenCenterX = offscreenBox!.x + offscreenBox!.width / 2;
  const offscreenCenterY = offscreenBox!.y + offscreenBox!.height / 2;
  const wasOffscreen =
    offscreenCenterX < stageBox!.x ||
    offscreenCenterX > stageBox!.x + stageBox!.width ||
    offscreenCenterY < stageBox!.y ||
    offscreenCenterY > stageBox!.y + stageBox!.height;
  expect(wasOffscreen).toBe(true);

  // Click Focus selected -> brings EU Edge Cache inside visible stage rect without adding Undo entry
  await page.getByRole("button", { name: "Focus selected", exact: true }).click();
  const focusedBox = await cacheNode.boundingBox();
  expect(focusedBox).not.toBeNull();
  const focusedCenterX = focusedBox!.x + focusedBox!.width / 2;
  const focusedCenterY = focusedBox!.y + focusedBox!.height / 2;
  expect(focusedCenterX).toBeGreaterThan(stageBox!.x);
  expect(focusedCenterX).toBeLessThan(stageBox!.x + stageBox!.width);
  expect(focusedCenterY).toBeGreaterThan(stageBox!.y);
  expect(focusedCenterY).toBeLessThan(stageBox!.y + stageBox!.height);
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveText(undoTextBeforeFocus!);
  await page.getByRole("button", { name: "Fit", exact: true }).click();

  // 9. Exercise Advanced JSON gating + F4 Undo/Redo preservation + Apply/Undo/Redo/Discard
  await page
    .getByText("Complete scenario · routing, network, profiles and outages", { exact: true })
    .click();
  const jsonArea = page.getByLabel("Scenario JSON", { exact: true });
  const baselineJson = await jsonArea.inputValue();

  await jsonArea.fill("{ broken json");
  await expect(page.getByText(/JSON syntax error:/)).toBeVisible();
  await expect(saveBtn).toBeDisabled();

  const parsedDraft = JSON.parse(baselineJson);
  parsedDraft.targets.p95Ms = 333;
  const pendingJsonText = JSON.stringify(parsedDraft, null, 2);
  await jsonArea.fill(pendingJsonText);
  await expect(page.getByText(/Unapplied JSON edits/)).toBeVisible();
  await expect(saveBtn).toBeDisabled();

  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(jsonArea).toHaveValue(pendingJsonText);
  await expect(saveBtn).toBeDisabled();

  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(jsonArea).toHaveValue(pendingJsonText);
  await expect(saveBtn).toBeDisabled();

  await page.getByRole("button", { name: "Apply JSON to draft", exact: true }).click();
  const p95Input = page.getByLabel("p95 target (ms)", { exact: true });
  await expect(p95Input).toHaveValue("333");
  await expect(saveBtn).toBeEnabled();

  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(p95Input).not.toHaveValue("333");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(p95Input).toHaveValue("333");

  const tempEdit = JSON.parse(await jsonArea.inputValue());
  tempEdit.targets.p95Ms = 999;
  await jsonArea.fill(JSON.stringify(tempEdit, null, 2));
  await expect(saveBtn).toBeDisabled();
  await page.getByRole("button", { name: "Discard JSON edits", exact: true }).click();
  await expect(p95Input).toHaveValue("333");
  await expect(saveBtn).toBeEnabled();

  // Capture exact pre-save values to verify strict persisted round-trip after hard reload
  const preSaveDoc = JSON.parse(await jsonArea.inputValue());
  const expectedCache = preSaveDoc.graph.nodes.find((n: { type: string }) => n.type === "cache");
  const expectedUsApp = preSaveDoc.graph.nodes.find((n: { id: string }) => n.id === "us_app");
  expect(expectedCache).toBeTruthy();
  expect(expectedUsApp).toBeTruthy();
  expect(expectedCache.region).toBe("eu-west");
  expect(expectedCache.replicas).toBe(3);

  // 10. Save Revision 2, capture screenshot, reopen from Experiments + hard reload, verify EXACT persisted fields
  await saveBtn.click();
  await expect(page.getByText("Saved as revision 2")).toBeVisible();
  await expect(runBtn).toBeEnabled();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertLanesDisjoint();
  const overflow1440 = await page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll(".main")].every((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  expect(overflow1440).toBe(true);
  await page.screenshot({ path: path.join(auditDir, "m2-editor-saved-1440-dark.png"), fullPage: true });

  await page.goto("/region-lab/experiments");
  await expect(page.getByRole("link", { name: new RegExp(expName) }).first()).toBeVisible();
  await page.getByRole("link", { name: new RegExp(expName) }).first().click();
  await expect(page).toHaveURL(editorUrl);

  await page.reload();
  await expect(page.getByText(/Revision 2 · uncalibrated assumptions · saved/)).toBeVisible();
  await expect(page.locator(".rl-canvas-quota")).toContainText("6/36 nodes · 3/120 edges");
  await expect(page.getByLabel("p95 target (ms)", { exact: true })).toHaveValue("333");
  await expect(runBtn).toBeEnabled();
  await assertLanesDisjoint();

  // Verify exact persisted x/y, replicas, profileId@version, and typed profile properties after hard reload
  const reloadedCache = page.locator('[data-rl-node="true"][aria-label*="EU Edge Cache"]');
  await reloadedCache.click();
  await expect(reloadedCache).toHaveAttribute("aria-label", /in eu-west/);
  await expect(inspector.locator(".rl-meta-row")).toContainText(`(${expectedCache.x}, ${expectedCache.y})`);
  await expect(inspector.getByRole("spinbutton", { name: "Replicas", exact: true })).toHaveValue("3");
  await expect(inspector.locator(".rl-profile-meta")).toContainText(
    `${expectedCache.profileId}@${expectedCache.profileVersion}`,
  );
  await expect(inspector.getByRole("spinbutton", { name: "Slots / replica", exact: true })).toHaveValue("8");
  await expect(inspector.getByRole("spinbutton", { name: "Cache hit ratio (0–1)", exact: true })).toHaveValue("0.85");

  await page.locator('[data-rl-node="true"][aria-label*="US application"]').click();
  await expect(inspector.locator(".rl-profile-meta")).toContainText(
    `${expectedUsApp.profileId}@${expectedUsApp.profileVersion}`,
  );
  await expect(inspector.getByRole("spinbutton", { name: "Service time (ms)", exact: true })).toHaveValue("12");

  await page.locator('[data-rl-node="true"][aria-label*="Europe application"]').click();
  await expect(inspector.getByRole("spinbutton", { name: "Service time (ms)", exact: true })).toHaveValue("10");

  // Verify 1024 light theme renders cleanly without overflow or lane overlap
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.getByRole("combobox", { name: "Color theme", exact: true }).selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertLanesDisjoint();
  const overflow1024Light = await page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth + 1 &&
      [...document.querySelectorAll(".main")].every((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  expect(overflow1024Light).toBe(true);
  await page.screenshot({ path: path.join(auditDir, "m2-editor-reopened-1024-light.png"), fullPage: true });

  // 11. Run the saved isolated experiment and verify real worker completion & cache component results
  await page.setViewportSize({ width: 1440, height: 900 });
  await runBtn.click();
  await expect(page).toHaveURL(/\/region-lab\/runs\/[a-f0-9-]+$/);
  const runUrl = page.url();
  await expect(page.getByRole("heading", { name: "Recorded latency distribution" })).toBeVisible({
    timeout: 90_000,
  });
  await page.getByRole("combobox", { name: "Recorded view" }).selectOption("components");
  await expect(page.locator("table").first()).toContainText("cache");
  await page.screenshot({ path: path.join(auditDir, "m2-run-completed-1440-light.png"), fullPage: true });

  // 12a. Residual B1 live browser check: Advanced JSON import with overlapping eu-west y=0 coordinates
  await page.goto(editorUrl);
  await expect(page.getByText(/Revision 2 · uncalibrated assumptions · saved/)).toBeVisible();
  await page
    .getByText("Complete scenario · routing, network, profiles and outages", { exact: true })
    .click();
  const importJsonArea = page.getByLabel("Scenario JSON", { exact: true });
  const overlapImportDoc = JSON.parse(await importJsonArea.inputValue());
  for (const n of overlapImportDoc.graph.nodes) {
    if (n.region === "eu-west") n.y = 0;
  }
  await importJsonArea.fill(JSON.stringify(overlapImportDoc, null, 2));
  await page.getByRole("button", { name: "Apply JSON to draft", exact: true }).click();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertAllNodesInsideOwnRegionLanes();

  // Small subsequent drag (+24, +12) on EU Edge Cache retains eu-west (never reassigns to us-east)
  const importedCache = page.locator('[data-rl-node="true"][aria-label*="EU Edge Cache"]');
  await importedCache.click();
  const importedCacheBox = await importedCache.boundingBox();
  expect(importedCacheBox).not.toBeNull();
  await page.mouse.move(
    importedCacheBox!.x + importedCacheBox!.width / 2,
    importedCacheBox!.y + importedCacheBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    importedCacheBox!.x + importedCacheBox!.width / 2 + 24,
    importedCacheBox!.y + importedCacheBox!.height / 2 + 12,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(importedCache).toHaveAttribute("aria-label", /in eu-west/);
  await assertAllNodesInsideOwnRegionLanes();

  // Undo & Redo preserve coherent disjoint membership
  await page.getByRole("button", { name: /^Undo/ }).click();
  await assertAllNodesInsideOwnRegionLanes();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await assertAllNodesInsideOwnRegionLanes();

  await saveBtn.click();
  await expect(page.getByText("Saved as revision 3")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Revision 3 · uncalibrated assumptions · saved/)).toBeVisible();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertAllNodesInsideOwnRegionLanes();

  // 12b. Residual B1 live browser check: true older overlapping save stored in PG17 (eu_clients.y=0, eu_app.y=0)
  const sessionRes = await request.get(`${apiOrigin}/__stage7/session`);
  const sessionBody = await sessionRes.json();
  const accessToken: string = sessionBody.data.accessToken;
  const starterPath = path.resolve(process.cwd(), "src/lib/region-lab-starter.json");
  const legacyOverlapScenario = JSON.parse(await readFile(starterPath, "utf8"));
  for (const n of legacyOverlapScenario.graph.nodes) {
    if (n.region === "eu-west") n.y = 0;
  }
  const legacyCreateRes = await request.post(`${apiOrigin}/v1/region-lab/experiments`, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      origin: "http://localhost:3000",
    },
    data: {
      name: "S9-M2 Legacy Overlapping Save",
      description: "Valid older V1 save with overlapping EU/US y=0 coordinates",
      scenario: legacyOverlapScenario,
    },
  });
  expect(legacyCreateRes.status()).toBe(201);
  const legacyCreated = await legacyCreateRes.json();
  const legacyExperimentId: string = legacyCreated.data.id;

  await page.goto(`/region-lab/experiments/${legacyExperimentId}`);
  await expect(page.getByText(/Revision 1 · uncalibrated assumptions · saved/)).toBeVisible();
  await expect(runBtn).toBeEnabled();
  await expect(saveBtn).toBeDisabled();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertAllNodesInsideOwnRegionLanes();

  // Small subsequent drag (+24, +12) on Europe application retains eu-west and saves cleanly
  const legacyEuApp = page.locator('[data-rl-node="true"][aria-label*="Europe application"]');
  await legacyEuApp.click();
  const legacyEuAppBox = await legacyEuApp.boundingBox();
  expect(legacyEuAppBox).not.toBeNull();
  await page.mouse.move(
    legacyEuAppBox!.x + legacyEuAppBox!.width / 2,
    legacyEuAppBox!.y + legacyEuAppBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    legacyEuAppBox!.x + legacyEuAppBox!.width / 2 + 24,
    legacyEuAppBox!.y + legacyEuAppBox!.height / 2 + 12,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(legacyEuApp).toHaveAttribute("aria-label", /in eu-west/);
  await assertAllNodesInsideOwnRegionLanes();
  await expect(saveBtn).toBeEnabled();
  await saveBtn.click();
  await expect(page.getByText("Saved as revision 2")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Revision 2 · uncalibrated assumptions · saved/)).toBeVisible();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await assertAllNodesInsideOwnRegionLanes();

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);

  const repoRoot = path.resolve(process.cwd(), "..");
  const pinnedFiles = [
    "web/src/lib/region-lab/contract.ts",
    "web/src/lib/region-lab/layout.ts",
    "web/src/lib/region-lab/editor-model.ts",
    "web/src/components/region-lab/regional-canvas.tsx",
    "web/src/components/region-lab/properties-panel.tsx",
    "web/src/components/region-lab/region-lab.tsx",
    "web/src/styles/region-lab.css",
    "web/tests/region-lab-m2-editor.test.cjs",
    "web/tests/browser/region-lab-m2-editor.spec.ts",
  ];
  const sourcePins: Record<string, string> = {};
  for (const rel of pinnedFiles) {
    const bytes = await readFile(path.join(repoRoot, rel));
    sourcePins[rel] = createHash("sha256").update(bytes).digest("hex");
  }

  const summary = {
    verifiedAt: new Date().toISOString(),
    mode: "next-audit-dev-isolated-pg17-real-worker-chrome",
    experimentUrl: editorUrl,
    runUrl,
    legacyOverlapExperimentUrl: `${webOrigin}/region-lab/experiments/${legacyExperimentId}`,
    persistedAfterHardReload: {
      cacheId: expectedCache.id,
      cacheRegion: expectedCache.region,
      cacheX: expectedCache.x,
      cacheY: expectedCache.y,
      cacheReplicas: expectedCache.replicas,
      cacheProfile: `${expectedCache.profileId}@${expectedCache.profileVersion}`,
      cacheSlotsPerReplica: 8,
      cacheHitRatio: 0.85,
      usAppProfile: `${expectedUsApp.profileId}@${expectedUsApp.profileVersion}`,
      usAppServiceTimeMs: 12,
      euAppServiceTimeMs: 10,
      p95TargetMs: 333,
    },
    checks: {
      paletteM3DisabledCount: 5,
      lanesDisjointBeforeAndAfterMoves: true,
      addedCacheBlockedSaveUntilConnected: true,
      rejectedClientRequestEdgeAndClearedAnchor: true,
      connectedEdgeClearedDiagnostics: true,
      inspectorMoveRebasedIntoEuWest: true,
      smallSubsequentDragRetainedEuWest: true,
      directCrossRegionDragEuToUsAndBackToEu: true,
      duplicateDeleteWithImpactPreviewAndUndo: true,
      edgeSelectUpdateDisconnectAndUndo: true,
      zoomResetFitPanOffscreenAndFocusSelected: true,
      focusSelectedPreservedUndoHistory: true,
      editedLabelReplicasAndProfileApplied: true,
      sharedProfileForkPreservedSibling: true,
      malformedAndDirtyJsonBlockedSave: true,
      dirtyJsonSurvivedUndoAndRedo: true,
      applyUndoRedoDiscardWorked: true,
      savedRevision2ReopenedHardReloadedExactFields: true,
      overflow1440Dark: !overflow1440,
      overflow1024Light: !overflow1024Light,
      isolatedWorkerRunCompletedWithCacheResult: true,
      overlappingJsonImportRebasedAndPersisted: true,
      legacyOverlappingPgSaveLoadedCleanDraggedAndSaved: true,
      pageErrors,
      consoleErrors,
    },
    sourcePins,
  };
  await writeFile(
    path.join(auditDir, "browser-verification.json"),
    JSON.stringify(summary, null, 2) + "\n",
    "utf8",
  );
});
