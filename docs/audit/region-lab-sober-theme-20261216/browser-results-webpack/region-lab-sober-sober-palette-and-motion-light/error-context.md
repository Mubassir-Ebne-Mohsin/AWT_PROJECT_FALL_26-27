# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: region-lab-sober.spec.ts >> sober palette and motion light
- Location: tests\browser\region-lab-sober.spec.ts:28:51

# Error details

```
Error: expect(received).not.toBe(expected) // Object.is equality

Expected: not "none"
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - link "Skip to content" [ref=e2] [cursor=pointer]:
    - /url: "#main"
  - generic [ref=e3]:
    - main [ref=e5]:
      - generic [ref=e6]:
        - generic [ref=e7]:
          - link "REGION LAB by STRESSFORGE" [ref=e8] [cursor=pointer]:
            - /url: /region-lab
            - generic [aria-hidden] [ref=e9]: ◈
            - text: REGION LAB
            - generic [ref=e10]: by STRESSFORGE
          - navigation "Region Lab" [ref=e11]:
            - link "StressForge" [ref=e12] [cursor=pointer]:
              - /url: /dashboard
            - link "Experiments" [ref=e16] [cursor=pointer]:
              - /url: /region-lab/experiments
            - link "Guide" [ref=e17] [cursor=pointer]:
              - /url: /region-lab#guide
            - combobox "Color theme" [ref=e18] [cursor=pointer]:
              - option "Light" [selected]
              - option "Dark"
              - option "System"
        - generic [ref=e19]:
          - generic [ref=e20]:
            - generic [ref=e21]:
              - heading "Stage 9 workflow fixture" [level=1] [ref=e22]
              - paragraph [ref=e23]: Revision 1 · schemaVersion 1 · uncalibrated assumptions · saved
            - generic [ref=e24]:
              - button "Save revision" [disabled] [ref=e25]
              - button "Run saved revision" [ref=e26] [cursor=pointer]
          - tablist "Experiment workspace sections" [ref=e27]:
            - tab "Edit" [active] [selected] [ref=e28] [cursor=pointer]
            - tab "Workload & Outage" [ref=e30] [cursor=pointer]
            - tab "Policies (V2)" [ref=e32] [cursor=pointer]
            - tab "Runs" [ref=e34] [cursor=pointer]
            - tab "Scenario JSON" [ref=e36] [cursor=pointer]
          - tabpanel "Edit" [ref=e38]:
            - region "Interactive regional architecture canvas" [ref=e39]:
              - toolbar "Canvas controls" [ref=e40]:
                - generic [ref=e41]:
                  - button "Select" [pressed] [ref=e42] [cursor=pointer]
                  - button "Connect request" [ref=e43] [cursor=pointer]
                - generic [ref=e44]:
                  - button "Undo" [disabled] [ref=e45]
                  - button "Redo" [disabled] [ref=e46]
                - generic [ref=e47]:
                  - button "Duplicate" [disabled] [ref=e48]
                  - button "Delete" [disabled] [ref=e49]
                - generic [ref=e50]:
                  - button "Routing arrows" [pressed] [ref=e51] [cursor=pointer]
                  - button "Replica links" [pressed] [ref=e52] [cursor=pointer]
                  - button "Load flow (L)" [pressed] [ref=e53] [cursor=pointer]
                - generic [ref=e54]:
                  - button "Zoom out" [ref=e55] [cursor=pointer]: −
                  - button "115%" [ref=e56] [cursor=pointer]
                  - button "Zoom in" [ref=e57] [cursor=pointer]: +
                  - button "Fit" [ref=e58] [cursor=pointer]
                  - button "Focus selected" [ref=e59] [cursor=pointer]
                - generic [ref=e60]:
                  - button "Hide components" [expanded] [ref=e61] [cursor=pointer]
                  - generic [ref=e62]:
                    - text: Palette width
                    - slider "Palette width" [ref=e63]: "244"
                - generic [ref=e64]: 5/36 nodes · 2/120 edges
              - generic [ref=e65]:
                - complementary "Component palette" [ref=e66]:
                  - generic [ref=e67]:
                    - generic [ref=e68]:
                      - text: Target region
                      - combobox "Target region" [ref=e69]:
                        - option "us-east" [selected]
                        - option "eu-west"
                        - option "ap-south (activate)"
                    - paragraph [ref=e70]: 12 types · Click or drag onto a lane.
                  - generic [ref=e71]:
                    - generic [ref=e72]:
                      - heading "Entry" [level=4] [ref=e73]
                      - button "Client origin Auto-created per active region" [disabled] [ref=e74]:
                        - generic [aria-hidden] [ref=e75]: ◎
                        - generic [ref=e76]:
                          - generic [ref=e77]: Client origin
                          - generic [ref=e78]: Auto-created per active region
                    - generic [ref=e79]:
                      - heading "Edge" [level=4] [ref=e80]
                      - button "CDN cdn" [ref=e81] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e82]: ◈
                        - generic [ref=e83]:
                          - generic [ref=e84]: CDN
                          - generic [ref=e85]: cdn
                    - generic [ref=e86]:
                      - heading "Routing" [level=4] [ref=e87]
                      - button "Load balancer lb" [ref=e88] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e89]: ⇄
                        - generic [ref=e90]:
                          - generic [ref=e91]: Load balancer
                          - generic [ref=e92]: lb
                      - button "API gateway gateway" [ref=e93] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e94]: ⛨
                        - generic [ref=e95]:
                          - generic [ref=e96]: API gateway
                          - generic [ref=e97]: gateway
                    - generic [ref=e98]:
                      - heading "Compute" [level=4] [ref=e99]
                      - button "Application app" [ref=e100] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e101]: ◇
                        - generic [ref=e102]:
                          - generic [ref=e103]: Application
                          - generic [ref=e104]: app
                      - button "Worker worker" [ref=e105] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e106]: ⚙
                        - generic [ref=e107]:
                          - generic [ref=e108]: Worker
                          - generic [ref=e109]: worker
                    - generic [ref=e110]:
                      - heading "Data" [level=4] [ref=e111]
                      - button "Cache cache" [ref=e112] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e113]: ⚡
                        - generic [ref=e114]:
                          - generic [ref=e115]: Cache
                          - generic [ref=e116]: cache
                      - button "Queue queue" [ref=e117] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e118]: ☰
                        - generic [ref=e119]:
                          - generic [ref=e120]: Queue
                          - generic [ref=e121]: queue
                      - button "Primary DB Single primary DB per scenario" [disabled] [ref=e122]:
                        - generic [aria-hidden] [ref=e123]: ▤
                        - generic [ref=e124]:
                          - generic [ref=e125]: Primary DB
                          - generic [ref=e126]: Single primary DB per scenario
                      - button "Read replica replica" [ref=e127] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e128]: ▥
                        - generic [ref=e129]:
                          - generic [ref=e130]: Read replica
                          - generic [ref=e131]: replica
                      - button "Object storage storage" [ref=e132] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e133]: ⬡
                        - generic [ref=e134]:
                          - generic [ref=e135]: Object storage
                          - generic [ref=e136]: storage
                      - button "External API external" [ref=e137] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e138]: ↗
                        - generic [ref=e139]:
                          - generic [ref=e140]: External API
                          - generic [ref=e141]: external
                  - generic "Stage 9 M3a connection pools, M3b circuit breakers, and M3c retry budgets" [ref=e142]:
                    - heading "Resources & policies (V2 · M3a–M3c)" [level=4] [ref=e143]
                    - generic [ref=e144]:
                      - paragraph [ref=e145]:
                        - text: Draft is on
                        - code [ref=e146]: schemaVersion 1
                        - text: . Upgrade explicitly to add M3a connection pools, M3b edge circuit breakers, and M3c shared retry budgets.
                      - button "Upgrade draft to V2 Enables M3a pools, M3b breakers & M3c budgets" [ref=e147] [cursor=pointer]:
                        - generic [aria-hidden] [ref=e148]: ↑
                        - generic [ref=e149]:
                          - generic [ref=e150]: Upgrade draft to V2
                          - generic [ref=e151]: Enables M3a pools, M3b breakers & M3c budgets
                  - generic "Planned Stage 9 M3 extensions" [ref=e152]:
                    - heading "Planned extensions (M3)" [level=4] [ref=e153]
                - application "Regional topology stage. Drag background to pan, wheel to zoom, drag components to reposition or move between regions." [ref=e154]:
                  - generic:
                    - generic:
                      - generic:
                        - strong: us-east
                        - generic: 3 components
                    - generic:
                      - generic:
                        - strong: eu-west
                        - generic: 2 components
                    - generic:
                      - generic:
                        - strong: ap-south
                        - generic: Inactive — drop a component to activate
                    - img [aria-hidden]:
                      - generic [ref=e155] [cursor=pointer]: 50/s
                      - generic [ref=e156] [cursor=pointer]: 50/s
                    - button "US clients, client in us-east" [pressed] [ref=e160]:
                      - generic [aria-hidden] [ref=e161]: ◎
                      - generic [ref=e162]:
                        - generic "US clients" [ref=e163]
                        - generic [ref=e164]: client
                    - button "Europe clients, client in eu-west" [ref=e165]:
                      - generic [aria-hidden] [ref=e166]: ◎
                      - generic [ref=e167]:
                        - generic "Europe clients" [ref=e168]
                        - generic [ref=e169]: client
                    - button "US application, app in us-east" [ref=e170]:
                      - generic [aria-hidden] [ref=e171]: ◇
                      - generic [ref=e172]:
                        - generic "US application" [ref=e173]
                        - generic [ref=e174]: app · 2×
                        - generic [ref=e175]: custom
                    - button "Europe application, app in eu-west" [ref=e177]:
                      - generic [aria-hidden] [ref=e178]: ◇
                      - generic [ref=e179]:
                        - generic "Europe application" [ref=e180]
                        - generic [ref=e181]: app · 2×
                        - generic [ref=e182]: custom
                    - button "Primary database, db in us-east" [ref=e184]:
                      - generic [aria-hidden] [ref=e185]: ▤
                      - generic [ref=e186]:
                        - generic "Primary database" [ref=e187]
                        - generic [ref=e188]: db · single
                        - generic [ref=e189]: custom
                - group [ref=e192]:
                  - generic "Component and connection properties" [ref=e193] [cursor=pointer]
                  - region "Component and connection properties" [ref=e195]:
                    - generic [ref=e196]:
                      - heading "Inspector" [level=2] [ref=e197]
                      - generic [ref=e198]: client
                    - generic [ref=e199]:
                      - text: Deployment
                      - combobox "Deployment" [ref=e200]:
                        - option "Choose a component"
                        - option "US clients · us-east (client)" [selected]
                        - option "Europe clients · eu-west (client)"
                        - option "US application · us-east (app)"
                        - option "Europe application · eu-west (app)"
                        - option "Primary database · us-east (db)"
                    - generic [ref=e201]:
                      - generic [ref=e202]:
                        - code [ref=e203]: us_clients
                        - generic [ref=e204]: (0, 0)
                      - generic [ref=e205]:
                        - text: Label
                        - textbox "Label Visual label only — does not alter simulation results." [ref=e206]: US clients
                        - generic [ref=e207]: Visual label only — does not alter simulation results.
                      - generic [ref=e208]:
                        - text: Region
                        - combobox "Region Client nodes are pinned to their origin region." [disabled] [ref=e209]:
                          - option "us-east" [selected]
                          - option "eu-west"
                          - option "ap-south (activate region)"
                        - generic [ref=e210]: Client nodes are pinned to their origin region.
                      - generic [ref=e211]:
                        - button "Duplicate" [disabled] [ref=e212]
                        - button "Delete component" [ref=e213] [cursor=pointer]
              - region "Illustrative baseline traffic load preview" [ref=e214]:
                - generic [ref=e215]:
                  - generic [ref=e216]: TOTAL BASELINE TRAFFIC
                  - slider "Total baseline traffic (requests per second)" [ref=e217] [cursor=pointer]: "100"
                  - strong [ref=e218]: 100 rps
                - generic [ref=e219]: LOAD FLOW ON
                - generic [ref=e220]: Illustrative flow from configured baseline load — not measured traffic.
              - generic [ref=e221]:
                - generic [ref=e222]: Sync request
                - generic [ref=e224]: Async (queue)
                - generic [ref=e226]: Client routing
                - generic [ref=e228]: Replica link
                - generic [ref=e230]: Circuit breaker
                - generic [ref=e232]: Drag to pan · Wheel to zoom · F fit · L load flow · Del delete · Ctrl+Z undo
              - status [ref=e233]
        - generic [ref=e234]:
          - text: REGION LAB / explicit assumptions, reproducible experiments.
          - link "Model boundaries" [ref=e235] [cursor=pointer]:
            - /url: /region-lab#guide
    - region "Notifications alt+T"
  - button "Open Next.js Dev Tools" [ref=e241] [cursor=pointer]
  - alert [ref=e245]
```

# Test source

```ts
  1  | import { test, expect, type Page } from "@playwright/test";
  2  | import { readFile, mkdir, writeFile } from "node:fs/promises";
  3  | import path from "node:path";
  4  | const audit=path.resolve(process.env.SF_UI_AUDIT_DIR??path.resolve(process.cwd(),"../docs/audit/region-lab-stage9-m4-m5-browser-20261209/run3"));
  5  | const web=process.env.SF_WEB_URL??"http://127.0.0.1:3026";
  6  | const id="11111111-1111-4111-8111-111111111111";
  7  | async function fixture(page:Page){
  8  |  const seed=JSON.parse(await readFile(path.resolve(process.cwd(),"src/lib/region-lab-starter.json"),"utf8"));
  9  |  const user={id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",email:"stage9-browser@example.test",displayName:"Stage 9 browser fixture",roles:["user"]};
  10 |  let saved={id,name:"Stage 9 workflow fixture",description:"Isolated mocked-API browser verification; not production auth",revision:1,scenario:seed,updatedAt:"2026-12-09T00:00:00.000Z"},conflict=false,hold=false,release:undefined|(()=>void),patches=0;
  11 |  const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|hydrated|server.rendered/i.test(m.text()))failures.push('Hydration: '+m.text());});
  12 |  await page.context().addCookies([{name:"sf_session",value:"1",url:web}]);
  13 |  await page.route('**/v1/**',async route=>{const url=new URL(route.request().url()),method=route.request().method();const json=(data:unknown)=>route.fulfill({json:{data}});
  14 |   if(url.pathname==='/v1/auth/refresh')return json({accessToken:'isolated-ui-fixture-token',user});
  15 |   if(url.pathname==='/v1/auth/me')return json(user);
  16 |   if(url.pathname===`/v1/region-lab/experiments/${id}`){
  17 |    if(method==='GET'){if(hold){hold=false;await new Promise<void>(r=>release=r);}return json(structuredClone(saved));}
  18 |    if(method==='PATCH'){const body=route.request().postDataJSON();if(conflict){conflict=false;saved={...saved,revision:saved.revision+1,name:'Remote revision title'};return route.fulfill({status:409,json:{error:{code:'CONFLICT',message:'Saved revision changed',details:{reason:'REGION_REVISION_CONFLICT'}}}});}if(body.expectedRevision!==saved.revision)return route.fulfill({status:409,json:{error:{code:'CONFLICT',message:'Wrong expected revision'}}});saved={...saved,...body,revision:saved.revision+1};patches++;return json(structuredClone(saved));}
  19 |   }
  20 |   if(url.pathname==='/v1/region-lab/experiments')return json({items:[saved],nextCursor:null});
  21 |   if(url.pathname.endsWith('/runs'))return json({items:[],nextCursor:null});
  22 |   if(url.pathname==='/v1/region-lab/profiles')return json({profiles:seed.profiles});
  23 |   return json({items:[],unread:0,roles:['user']});
  24 |  });
  25 |  return {saved:()=>saved,conflict:()=>{conflict=true},hold:()=>{hold=true},release:()=>{expect(release).toBeDefined();release!();release=undefined},waiting:()=>release!==undefined,patches:()=>patches,failures};
  26 | }
  27 | 
  28 | for(const theme of ['dark','light'] as const) test('sober palette and motion '+theme,async({page})=>{
  29 |  const f=await fixture(page);await page.emulateMedia({colorScheme:theme,reducedMotion:'no-preference'});await page.addInitScript(t=>localStorage.setItem('sf-theme',t),theme);
  30 |  await page.goto(web+'/region-lab/experiments/'+id);await expect(page.locator('.rl-stage')).toBeVisible();
  31 |  const themeSelect=page.locator('.rl-nav select');await themeSelect.selectOption(theme);await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  32 |  const expected=theme==='dark'?'rgb(25, 25, 25)':'rgb(247, 245, 240)'; await expect(page.locator('.rl')).toHaveCSS('background-color',expected);
  33 |  await expect(page.locator('.rl-nav')).toHaveCSS('background-image','none');await expect(page.locator('.rl-nav')).toHaveCSS('backdrop-filter','none');
  34 |  const css=await page.evaluate(()=>Array.from(document.querySelectorAll('.rl *')).map(el=>({tag:el.tagName,cls:el.getAttribute('class'),animation:getComputedStyle(el).animationName,transition:getComputedStyle(el).transitionDuration})).filter(v=>v.animation!=='none'||v.transition.split(',').some(d=>parseFloat(d)!==0)));
  35 |  expect(css).toEqual([]);
  36 |  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  37 |   await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  38 |   await page.screenshot({path:path.join(audit,'editor-'+theme+'-'+viewport.width+'.png'),fullPage:true});
  39 |  }
  40 |  await page.setViewportSize({width:1440,height:1000});const node=page.locator('.rl-canvas-node').first();await node.click();await expect(node).toHaveClass(/selected/);await page.screenshot({path:path.join(audit,'selected-'+theme+'.png'),fullPage:true});
> 41 |  const tab=page.getByRole('tab',{name:'Edit',exact:true});await tab.focus();await expect(tab).toBeFocused();expect(await tab.evaluate(e=>getComputedStyle(e).outlineStyle)).not.toBe('none');
     |                                                                                                                                                                                 ^ Error: expect(received).not.toBe(expected) // Object.is equality
  42 |  await page.goto(web+'/region-lab/experiments');await expect(page.getByRole('heading',{name:'Your experiments',exact:true})).toBeVisible();await page.screenshot({path:path.join(audit,'dashboard-'+theme+'.png'),fullPage:true});
  43 |  await page.getByRole('searchbox',{name:'Search experiments'}).fill('no such experiment');await page.screenshot({path:path.join(audit,'empty-'+theme+'.png'),fullPage:true});
  44 |  await page.goto(web+'/region-lab');await page.screenshot({path:path.join(audit,'intro-'+theme+'.png'),fullPage:true});expect(f.failures).toEqual([]);
  45 |  await writeFile(path.join(audit,'visual-'+theme+'.json'),JSON.stringify({theme,motionOff:css.length===0,overflow:false,keyboardFocus:true,nodeSelection:true,pageErrors:f.failures,mockedApi:true},null,2));
  46 | });
  47 | 
```