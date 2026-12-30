import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import challenges from "../fixtures/foundation-challenges.json";
const attemptId = "90000000-0000-4000-8000-000000000001",
  designId = "90000000-0000-4000-8000-000000000002",
  uid = "90000000-0000-4000-8000-000000000003";
async function fixture(
  page: Page,
  context: BrowserContext,
  signedIn = true,
  instructor = false,
) {
  await context.clearCookies();
  const origin = new URL(process.env.SF_WEB_URL ?? "http://localhost:3000")
    .origin;
  if (signedIn)
    await context.addCookies([{ name: "sf_session", value: "1", url: origin }]);
  let reverseCatalog = false, newlyPublished = false, failCatalog = false,
    failProgress = false,
    secondAccount = false,
    completed = false, rejectRules = false;
  const errors: string[] = [],
    requests: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/v1/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      p = url.pathname;
    requests.push(p);
    if (signedIn && (p === "/v1/challenges" || p.startsWith("/v1/challenges/"))) expect(req.headers()["authorization"]).toBe("Bearer controlled-test-token");
    let data: unknown = {};
    if (p === "/v1/challenges") {
      if (failCatalog) {
        return route.fulfill({
          status: 503,
          json: {
            error: { code: "UNAVAILABLE", message: "Controlled outage" },
          },
        });
      }
      const catalogOrder = reverseCatalog ? [...challenges].reverse() : challenges;
      data = newlyPublished ? [{ ...challenges[0], id: "80000000-0000-4000-8000-000000000001", title: "Newly published university challenge" }, ...catalogOrder] : catalogOrder;
    } else if (p.startsWith("/v1/challenges/") && p.endsWith("/attempt"))
      data = {
        id: attemptId,
        challengeId: challenges[0].id,
        designId,
        createdAt: "2026-11-26T00:00:00Z",
      };
    else if (p.startsWith("/v1/challenges/"))
      data = challenges.find((c) => c.id === p.split("/").at(-1));
    else if (p.endsWith("/auth/refresh") || p.endsWith("/auth/me")) {
      const user = {
        id: secondAccount ? uid.replace(/3$/, "4") : uid,
        email: "builder@example.test",
        displayName: secondAccount ? "Second builder" : "Practice builder",
        role: "user",
      };
      data = p.endsWith("/refresh")
        ? { accessToken: "controlled-test-token", expiresIn: 900, user }
        : user;
    } else if (p.endsWith("/auth/providers"))
      data = { google: false, github: false };
    else if (p.endsWith("/account/roles"))
      data = { roles: instructor ? ["user", "instructor"] : ["user"] };
    else if (p === "/v1/instructor/challenges") data = [];
    else if (p.startsWith("/v1/designs") || p.startsWith("/v1/library/designs"))
      return route.fulfill({
        json: { data: [], meta: { page: 1, total: 0, limit: 20 } },
      });
    else if (p === "/v1/progress/challenges") {
      if (failProgress)
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "UNAVAILABLE",
              message: "Controlled progress outage",
            },
          },
        });
      const items = secondAccount
        ? []
        : [
            {
              attemptId,
              challengeId: challenges[0].id,
              designId,
              title: challenges[0].title,
              archived: false,
              goal: challenges[0].goal,
              passed: completed,
              best: null,
              submissions: [],
            },
          ];
      data = {
        attempted: items.length,
        passed: completed && !secondAccount ? 1 : 0,
        items,
      };
    } else if (p.endsWith("/submissions") && req.method() === "POST") {
      if (rejectRules) return route.fulfill({status:422,json:{error:{code:"VALIDATION_FAILED",message:"This design is outside the challenge rules",details:{reason:"EXERCISE_RULES",issues:[{message:"App servers permits at most 3 replicas"}]}}}});
      completed = true;
      return route.fulfill({
        status: 202,
        json: {
          data: {
            id: "submission",
            attemptId,
            requestId: req.postDataJSON().requestId,
            designRevision: 1,
            status: "pending",
            passes: null,
            p95: null,
            errorRate: null,
            engineVersion: null,
            createdAt: "2026-11-26T00:00:00Z",
            completedAt: null,
          },
        },
      });
    } else if (p.startsWith("/v1/attempts/"))
      data = {
        attempt: {
          id: attemptId,
          challengeId: challenges[0].id,
          designId,
          createdAt: "2026-11-26T00:00:00Z",
        },
        challenge: {
          title: challenges[0].title,
          archived: false,
          goal: challenges[0].goal,
        },
        submissions: completed
          ? [
              {
                id: "submission",
                attemptId,
                requestId: "request",
                designRevision: 1,
                status: "completed",
                passes: true,
                p95: 42.72,
                errorRate: 0,
                engineVersion: "reference-port-v1",
                rulesVersion: 1,
                modelVerdict: "pass",
                createdAt: "2026-11-26T00:00:00Z",
                completedAt: "2026-11-26T00:00:01Z",
              },
            ]
          : [],
        feedback: [],
      };
    return route.fulfill({ json: { data } });
  });
  return {
    errors,
    requests,
    reverseCatalog: () => { reverseCatalog = true; },
    publishNew: () => { newlyPublished = true; },
    withdraw: () => { newlyPublished = false; },
    rejectRules: () => { rejectRules = true; },
    failCatalog: () => {
      failCatalog = true;
    },
    restoreCatalog: () => { failCatalog = false; },
    failProgress: (v: boolean) => {
      failProgress = v;
    },
    second: () => {
      secondAccount = true;
    },
  };
}


test('brief pending, permission and legacy empty states keep the new layout safe',async({page,context},info)=>{
 const f=await fixture(page,context,true);let mode='loading',release:undefined|(()=>void);await page.route('**/v1/challenges/'+challenges[4].id,async route=>{if(mode==='loading')await new Promise<void>(r=>release=r);if(mode==='permission')return route.fulfill({status:403,json:{error:{code:'FORBIDDEN',message:'Synthetic private access denied'}}});const c=mode==='empty'?{...challenges[4],learning:undefined,rules:undefined,preview:null}:challenges[4];return route.fulfill({json:{data:c}});});await page.goto('/challenges/'+challenges[4].id);await expect.poll(()=>release!==undefined).toBe(true);await expect(page.locator('.challenge-brief')).toHaveCount(0);await expect(page.locator('.challenge-detail-heading')).toBeVisible();await page.screenshot({path:info.outputPath('loading.png'),fullPage:true});mode='normal';release!();await expect(page.locator('.challenge-mission')).toBeVisible();mode='permission';await page.reload();await expect(page.getByRole('alert')).toBeVisible();await expect(page.locator('.challenge-brief')).toHaveCount(0);await page.screenshot({path:info.outputPath('permission.png'),fullPage:true});mode='empty';await page.reload();await expect(page.getByText('Diagram preview unavailable',{exact:false})).toBeVisible();await expect(page.getByText(/Improve the architecture within the supported model/)).toBeVisible();await expect(page.getByRole('button',{name:'Start or resume private attempt',exact:true})).toBeEnabled();await page.screenshot({path:info.outputPath('legacy-empty.png'),fullPage:true});expect(f.errors).toEqual([]);
});
