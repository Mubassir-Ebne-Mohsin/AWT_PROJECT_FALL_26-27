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

for(const theme of ['dark','light'] as const)test('compact challenge detail layout '+theme,async({page,context},info)=>{
 const f=await fixture(page,context,true);await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});await page.goto('/challenges/'+challenges[4].id);await expect(page.getByRole('heading',{name:challenges[4].title,exact:true})).toBeVisible();await page.getByRole('combobox',{name:'Color theme'}).selectOption(theme);
 for(let i=1;i<=3;i++)await page.getByRole('button',{name:'Reveal hint '+i,exact:true}).click();await expect(page.getByText('All three hints are open.')).toBeVisible();
 const metrics=[];for(const viewport of [{width:1920,height:1000},{width:1440,height:900},{width:1024,height:900},{width:390,height:844},{width:320,height:780}]){await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);const start=page.getByRole('button',{name:'Start or resume private attempt',exact:true});await expect(start).toBeInViewport();const b=await start.boundingBox(),mission=await page.locator('.challenge-mission').boundingBox(),arch=await page.locator('.challenge-architecture').boundingBox(),brief=await page.locator('.challenge-brief').boundingBox();expect(b!.y).toBeLessThan(mission!.y);if(viewport.width>=1440)expect(Math.abs(mission!.y-arch!.y)).toBeLessThan(2);else if(viewport.width<=850)expect(arch!.y).toBeGreaterThan(mission!.y);metrics.push({viewport,start:b,mission,architecture:arch,brief});await page.screenshot({path:info.outputPath('challenge-'+theme+'-'+viewport.width+'.png'),fullPage:true});}
 await page.setViewportSize({width:1440,height:900});await page.getByRole('button',{name:'Start or resume private attempt',exact:true}).focus();await expect(page.getByRole('button',{name:'Start or resume private attempt',exact:true})).toBeFocused();await expect(page.getByRole('link',{name:'My progress',exact:true})).toHaveAttribute('href','/progress');const hiddenAction=await page.addStyleTag({content:'.challenge-detail-actions {display:none!important}'});let hiddenDetected=false;try{await expect(page.getByRole('button',{name:'Start or resume private attempt',exact:true})).toBeVisible({timeout:300});}catch{hiddenDetected=true;}expect(hiddenDetected).toBe(true);await hiddenAction.evaluate(el=>el.parentNode?.removeChild(el));await expect(page.getByRole('button',{name:'Start or resume private attempt',exact:true})).toBeVisible();expect(f.errors).toEqual([]);const fs=await import('node:fs/promises');await fs.writeFile(info.outputPath('layout-metrics.json'),JSON.stringify({theme,metrics,pageErrors:f.errors,allHintsVisible:true},null,2));
});
test('start action keeps busy and error feedback near the heading',async({page,context})=>{
 await fixture(page,context,true);let release:undefined|(()=>void);await page.route('**/v1/challenges/*/attempt',async route=>{await new Promise<void>(r=>release=r);await route.fulfill({status:503,json:{error:{code:'UNAVAILABLE',message:'Synthetic attempt service error'}}});});await page.goto('/challenges/'+challenges[0].id);const start=page.getByRole('button',{name:'Start or resume private attempt',exact:true});await start.click();await expect(page.getByRole('button',{name:'Opening…',exact:true})).toBeDisabled();release!();await expect(page.getByRole('alert').filter({hasText:'The attempt could not be opened'})).toBeVisible();await expect(start).toBeEnabled();
});
