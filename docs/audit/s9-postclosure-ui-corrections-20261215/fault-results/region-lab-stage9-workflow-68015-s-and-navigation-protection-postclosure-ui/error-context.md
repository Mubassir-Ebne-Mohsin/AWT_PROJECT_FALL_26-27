# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: region-lab-stage9-workflows.spec.ts >> S9-M4 real editor UI: pending DNS, save/reload, revision conflict, late-discard edits and navigation protection
- Location: tests\browser\region-lab-stage9-workflows.spec.ts:27:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('status').filter({ hasText: 'Saved as revision 2' })
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('status').filter({ hasText: 'Saved as revision 2' }) with timeout 15000ms
  - waiting for getByRole('status').filter({ hasText: 'Saved as revision 2' })

```

```yaml
- link "Skip to content":
  - /url: "#main"
- main:
  - link "REGION LAB by STRESSFORGE":
    - /url: /region-lab
  - navigation "Region Lab":
    - link "StressForge":
      - /url: /dashboard
    - link "Experiments":
      - /url: /region-lab/experiments
    - link "Guide":
      - /url: /region-lab#guide
    - combobox "Color theme":
      - option "Light"
      - option "Dark"
      - option "System" [selected]
  - alert: FAILED Saved as revision 2
  - heading "Stage 9 workflow fixture" [level=1]
  - paragraph: Revision 2 · schemaVersion 2 · uncalibrated assumptions · saved
  - button "Save revision" [disabled]
  - button "Run saved revision"
  - tablist "Experiment workspace sections":
    - tab "Edit"
    - tab "Workload & Outage"
    - tab "Policies (V2)" [selected]
    - tab "Runs"
    - tab "Scenario JSON"
  - tabpanel "Policies (V2)":
    - region "Modeled autoscaling controllers":
      - heading "Autoscaling controllers" [level=2]
      - paragraph: Uncalibrated busy-slot model. Controllers observe the past trailing window, honor cooldowns and readiness delays, and stop evaluating before drain. This is not CPU/RAM monitoring or Kubernetes HPA.
      - text: Deployment
      - combobox "Deployment":
        - option "US application · us-east" [selected]
        - option "Europe application · eu-west"
      - button "Add autoscaling controller"
      - paragraph: No controllers attached. Deployments keep their saved fixed replica counts.
    - region "DNS resolver policy":
      - heading "DNS-aware routing and failover" [level=2]
      - paragraph: A synthetic resolver model. DNS stays reachable during application outages. Cached answers can remain stale until TTL expiry; lookup time consumes the original request deadline. Apply the complete policy as one undoable edit.
      - checkbox "Enable DNS resolver model"
      - text: Enable DNS resolver model Health check interval (ms)
      - spinbutton "Health check interval (ms)": "5000"
      - text: Consecutive failed checks
      - spinbutton "Consecutive failed checks": "2"
      - text: Consecutive healthy checks
      - spinbutton "Consecutive healthy checks": "2"
      - text: Authoritative answer TTL (ms)
      - spinbutton "Authoritative answer TTL (ms)": "30000"
      - text: Lookup delay distribution
      - combobox "Lookup delay distribution":
        - option "Constant" [selected]
        - option "Exponential"
        - option "Lognormal"
      - text: Lookup delay (ms)
      - spinbutton "Lookup delay (ms)": "15"
      - heading "Resolver cohorts" [level=3]
      - paragraph: One to six per active region; shares total 10,000 basis points per region. Adding a cohort redistributes that region’s shares evenly.
      - button "Add us-east cohort"
      - button "Add eu-west cohort"
      - group "dns_us_east · us-east":
        - text: dns_us_east · us-east Cohort ID
        - textbox "Cohort ID": dns_us_east
        - text: Region
        - combobox "Region":
          - option "us-east" [selected]
          - option "eu-west"
        - text: Share (basis points)
        - spinbutton "Share (basis points)": "10000"
        - text: Initial cache
        - combobox "Initial cache":
          - option "Warm" [selected]
          - option "Cold"
        - text: Initial remaining TTL (ms)
        - spinbutton "Initial remaining TTL (ms)": "30000"
        - text: Resolver minimum TTL (ms)
        - spinbutton "Resolver minimum TTL (ms)": "1000"
        - text: Resolver maximum TTL (ms)
        - spinbutton "Resolver maximum TTL (ms)": "300000"
        - checkbox "Allow application fallback clocks when the cached entry is unavailable"
        - text: Allow application fallback clocks when the cached entry is unavailable
        - button "Remove cohort"
      - group "dns_eu_west · eu-west":
        - text: dns_eu_west · eu-west Cohort ID
        - textbox "Cohort ID": dns_eu_west
        - text: Region
        - combobox "Region":
          - option "us-east"
          - option "eu-west" [selected]
        - text: Share (basis points)
        - spinbutton "Share (basis points)": "10000"
        - text: Initial cache
        - combobox "Initial cache":
          - option "Warm" [selected]
          - option "Cold"
        - text: Initial remaining TTL (ms)
        - spinbutton "Initial remaining TTL (ms)": "30000"
        - text: Resolver minimum TTL (ms)
        - spinbutton "Resolver minimum TTL (ms)": "1000"
        - text: Resolver maximum TTL (ms)
        - spinbutton "Resolver maximum TTL (ms)": "300000"
        - checkbox "Allow application fallback clocks when the cached entry is unavailable"
        - text: Allow application fallback clocks when the cached entry is unavailable
        - button "Remove cohort"
      - button "Apply DNS policy"
      - button "Discard DNS edits" [disabled]
      - button "Remove DNS policy" [disabled]
    - region "Shared retry budgets":
      - heading "Shared retry budgets (M3c · uncalibrated model)" [level=2]
      - paragraph: Token-bucket retry caps across global, regional, or per-operation scopes. Overlapping budgets require all matching buckets to have ≥ 1 token (atomic all-or-nothing deduction); the most specific scope owns deterministic backoff jitter (operation > region > global).
      - button "Add retry budget (0/8)"
      - paragraph: No shared retry budgets configured. Add one to cap retry amplification and control retry jitter.
  - text: REGION LAB / explicit assumptions, reproducible experiments.
  - link "Model boundaries":
    - /url: /region-lab#guide
- region "Notifications alt+T"
- alert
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
  27 | test('S9-M4 real editor UI: pending DNS, save/reload, revision conflict, late-discard edits and navigation protection',async({page})=>{
  28 |  test.setTimeout(180000);await mkdir(audit,{recursive:true});const f=await fixture(page);
  29 |  await page.goto(web+'/region-lab');await page.goto(web+`/region-lab/experiments/${id}`);
  30 |  await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();
  31 |  await expect(page.getByRole('region',{name:'Interactive regional architecture canvas'})).toBeVisible();
  32 |  await page.getByRole('tab',{name:'Policies (V2)'}).click();await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();
  33 |  const save=page.getByRole('button',{name:'Save revision',exact:true}),run=page.getByRole('button',{name:'Run saved revision',exact:true});
> 34 |  await expect(save).toBeEnabled();await save.click();await expect(run).toBeEnabled();expect(f.saved().scenario.schemaVersion).toBe(2);await expect(page.getByRole('status').filter({hasText:'Saved as revision 2'})).toBeVisible();await expect(page.locator('.rl-state-banner').filter({hasText:'Saved as revision 2'})).toHaveCount(0);
     |                                                                                                                                                                                                                      ^ Error: expect(locator).toBeVisible() failed
  35 |  await page.getByRole('tab',{name:'Policies (V2)'}).click();
  36 |  const dns=page.getByRole('region',{name:'DNS resolver policy'}),enabled=dns.getByLabel('Enable DNS resolver model');
  37 |  await enabled.check();await expect(save).toBeDisabled();await expect(run).toBeDisabled();await expect(dns.getByText(/Unapplied DNS edits/)).toBeVisible();
  38 |  await dns.getByRole('button',{name:'Discard DNS edits',exact:true}).click();await expect(enabled).not.toBeChecked();await expect(run).toBeEnabled();
  39 |  await enabled.check();await dns.getByRole('button',{name:'Apply DNS policy',exact:true}).click();await expect(save).toBeEnabled();await save.click();await expect(run).toBeEnabled();expect(f.saved().scenario.extensions.dnsFailover.enabled).toBe(true);
  40 |  await page.reload();await page.getByRole('tab',{name:'Policies (V2)'}).click();await expect(enabled).toBeChecked();await expect(run).toBeEnabled();
  41 |  await page.getByRole('tab',{name:'Workload & Outage'}).click();
  42 |  const name=page.getByLabel('Name',{exact:true});await name.fill('Local title kept');f.conflict();await save.click();await expect(page.getByRole('heading',{name:'A newer saved revision exists'})).toBeVisible();await expect(name).toHaveValue('Local title kept');
  43 |  await page.getByRole('button',{name:'Load latest, keep local edits',exact:true}).click();await expect(page.getByText(/Your local edits were kept/)).toBeVisible();await expect(name).toHaveValue('Local title kept');await save.click();await expect(run).toBeEnabled();expect(f.saved().name).toBe('Local title kept');
  44 |  await name.fill('Discard candidate');f.hold();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Discard local changes',exact:true}).click();await expect.poll(()=>f.waiting()).toBe(true);await name.fill('Edited while reload was pending');f.release();await expect(page.getByText(/Your local edits were kept/)).toBeVisible();await expect(name).toHaveValue('Edited while reload was pending');
  45 |  page.once('dialog',d=>d.dismiss());await page.getByRole('link',{name:'Experiments',exact:true}).click();await expect(page).toHaveURL(new RegExp(`/region-lab/experiments/${id}$`));await expect(name).toHaveValue('Edited while reload was pending');
  46 |  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Discard local changes',exact:true}).click();await expect(name).toHaveValue('Local title kept');await expect(run).toBeEnabled();
  47 |  await page.screenshot({path:path.join(audit,'workflow-desktop-dark.png'),fullPage:true});expect(f.failures).toEqual([]);
  48 |  await writeFile(path.join(audit,'workflow-result.json'),JSON.stringify({scope:'Real browser UI with isolated mocked API/auth; not production security acceptance',savedRevision:f.saved().revision,patches:f.patches(),dns:f.saved().scenario.extensions.dnsFailover,pendingDnsBlockedSaveRun:true,conflictKeptLocal:true,lateReloadKeptNewEdits:true,discardExplicit:true,linkGuardPassed:true,pageErrors:f.failures},null,2));
  49 | });
  50 | for(const target of [{name:'mobile-light',width:390,height:844,theme:'light' as const},{name:'tablet-dark',width:768,height:1024,theme:'dark' as const}])test(`S9-M5 ${target.name}: reachable canvas and DNS controls, responsive page, reduced motion and keyboard focus`,async({page})=>{
  51 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.setViewportSize({width:target.width,height:target.height});await page.emulateMedia({colorScheme:target.theme,reducedMotion:'reduce'});await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();await page.getByRole('tab',{name:'Policies (V2)'}).click();await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();await page.getByRole('tab',{name:'Policies (V2)'}).click();const dns=page.getByRole('region',{name:'DNS resolver policy'});await dns.getByLabel('Enable DNS resolver model').check();await dns.getByLabel('Health check interval (ms)',{exact:true}).fill('500');await dns.getByRole('button',{name:'Apply DNS policy',exact:true}).click();await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Save revision',exact:true}).click();await expect(page.getByRole('button',{name:'Run saved revision',exact:true})).toBeEnabled();
  52 |  await page.getByRole('tab',{name:'Edit',exact:true}).click();await page.getByRole('button',{name:'Fit',exact:true}).focus();await expect(page.getByRole('button',{name:'Fit',exact:true})).toBeFocused();await page.keyboard.press('Enter');expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  53 |  const overflow=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth}));expect(overflow.page).toBeLessThanOrEqual(overflow.viewport+1);expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,target.name+'.png'),fullPage:true});await writeFile(path.join(audit,target.name+'.json'),JSON.stringify({viewport:target,overflow,pageErrors:f.failures,reducedMotion:true,keyboardFit:true,scope:'Functional responsive UI; frame/input timing acceptance not measured'},null,2));
  54 | });
  55 | 
  56 | test('S9-M5 panel controls and coalesced node drag preserve the last point and one undo action',async({page})=>{
  57 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();const save=page.getByRole('button',{name:'Save revision',exact:true}),run=page.getByRole('button',{name:'Run saved revision',exact:true});await expect(run).toBeEnabled();
  58 |  const stage=page.locator('.rl-stage');const initial=await stage.boundingBox();await page.getByRole('button',{name:'Hide components',exact:true}).click();await expect(page.getByRole('complementary',{name:'Component palette'})).not.toBeVisible();expect((await stage.boundingBox())!.width).toBeGreaterThan(initial!.width);await expect(run).toBeEnabled();await expect(save).toBeDisabled();
  59 |  await page.getByRole('button',{name:'Show components',exact:true}).click();await expect(page.getByRole('complementary',{name:'Component palette'})).toBeVisible();const width=page.getByRole('slider',{name:'Palette width'});await width.focus();await page.keyboard.press('ArrowRight');await expect(width).toHaveValue('248');await expect(run).toBeEnabled();
  60 |  const summary=page.locator('summary').filter({hasText:'Component and connection properties'});await summary.click();await expect(page.locator('.rl-properties-scroll')).not.toBeVisible();await summary.click();await expect(page.locator('.rl-properties-scroll')).toBeVisible();
  61 |  await page.getByRole('button',{name:'Fit',exact:true}).click();const app=f.saved().scenario.graph.nodes.find((n:{id:string;label:string;type:string;region:string})=>n.id==="us_app");const node=page.getByRole("button",{name:app.label+", "+app.type+" in "+app.region,exact:true});await expect(node).toBeVisible();const before=await node.boundingBox();const undo=page.getByRole('button',{name:/^Undo/});const count=Number((await undo.innerText()).match(/\d+/)?.[0]??0);
  62 |  await page.mouse.move(before!.x+before!.width/2,before!.y+before!.height/2);await page.mouse.down();await page.mouse.move(before!.x+before!.width/2+72,before!.y+before!.height/2,{steps:40});await page.mouse.up();await expect(undo).toHaveText(`Undo (${count+1})`);const after=await node.boundingBox();expect(after!.x-before!.x).toBeGreaterThan(55);expect(after!.x-before!.x).toBeLessThan(90);await expect(save).toBeEnabled();await undo.click();await expect(run).toBeEnabled();expect(Math.abs((await node.boundingBox())!.x-before!.x)).toBeLessThan(2);expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,'panels-and-drag.png'),fullPage:true});await writeFile(path.join(audit,'panels-and-drag.json'),JSON.stringify({paletteCollapse:true,keyboardResize:true,propertiesCollapse:true,drag:{samples:40,deltaX:after!.x-before!.x,undoActions:1},pageErrors:f.failures},null,2));
  63 | });
  64 | test.describe('S9-M5 touch alternatives',()=>{test.use({hasTouch:true});test('tap-based component addition and panel controls work at mobile width',async({page})=>{
  65 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.setViewportSize({width:390,height:844});await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();await page.getByRole('button',{name:'Hide components',exact:true}).tap();await expect(page.getByRole('button',{name:'Show components',exact:true})).toBeVisible();await page.getByRole('button',{name:'Show components',exact:true}).tap();await page.getByTitle('Add Application (app)',{exact:true}).tap();await expect(page.locator('.rl-canvas-quota')).toContainText('6/36 nodes');await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Save revision',exact:true})).toHaveAttribute('title',/unreachable/);await page.getByRole('button',{name:'Fit',exact:true}).tap();await page.getByRole('button',{name:'Connect request',exact:true}).tap();const app=f.saved().scenario.graph.nodes.find((n:{id:string;label:string;type:string;region:string})=>n.id==='us_app');await page.getByRole('button',{name:app.label+', '+app.type+' in '+app.region,exact:true}).tap();await page.getByRole('button',{name:'US-EAST app, app in us-east',exact:true}).tap();await expect(page.locator('.rl-canvas-quota')).toContainText('6/36 nodes · 3/120 edges');await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeEnabled();expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,'touch-controls.png'),fullPage:true});
  66 | });});
  67 | 
  68 | 
  69 | test('post-closure studio tabs preserve drafts, expose one panel and support keyboard navigation',async({page})=>{
  70 |  await mkdir(audit,{recursive:true});const f=await fixture(page);await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});await page.goto(web+'/region-lab/experiments/'+id);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();await page.getByRole('tab',{name:'Policies (V2)'}).click();await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();
  71 |  await page.getByRole('tab',{name:'Edit',exact:true}).click();const tabs=page.getByRole('tablist',{name:'Experiment workspace sections'}),edit=tabs.getByRole('tab',{name:'Edit',exact:true});await expect(tabs.getByRole('tab')).toHaveCount(5);await edit.focus();await page.keyboard.press('ArrowRight');const workload=tabs.getByRole('tab',{name:'Workload & Outage'});await expect(workload).toBeFocused();await expect(workload).toHaveAttribute('aria-selected','true');await expect(page.getByRole('tabpanel')).toHaveCount(1);const name=page.getByLabel('Name',{exact:true});await name.fill('Draft survives tab changes');await workload.focus();await page.keyboard.press('ArrowRight');const policies=tabs.getByRole('tab',{name:'Policies (V2)'});await expect(policies).toBeFocused();const enable=page.getByRole('region',{name:'DNS resolver policy'}).getByLabel('Enable DNS resolver model');await enable.check();await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeDisabled();await edit.click();await expect(page.getByRole('region',{name:'Interactive regional architecture canvas'})).toBeVisible();await policies.click();await expect(enable).toBeChecked();await expect(page.getByText('Unapplied DNS edits',{exact:false})).toBeVisible();await page.getByRole('button',{name:'Discard DNS edits',exact:true}).click();await workload.click();await expect(name).toHaveValue('Draft survives tab changes');await edit.click();await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeEnabled();const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));expect(overflow.scroll).toBeLessThanOrEqual(overflow.width+1);expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,'studio-tabs-desktop-light.png'),fullPage:true});await writeFile(path.join(audit,'studio-tabs.json'),JSON.stringify({keyboardTabs:true,draftSurvives:true,pendingPolicySurvives:true,oneExposedPanel:true,overflow,pageErrors:f.failures},null,2));
  72 | });
  73 | 
  74 | 
  75 | test('post-closure dashboard renders accessible topology cards and filters without stale content',async({page})=>{
  76 |  const f=await fixture(page);await page.goto(web+'/region-lab/experiments');await expect(page.getByRole('heading',{name:'Your experiments',exact:true})).toBeVisible();const preview=page.getByRole('img',{name:/Regional topology for Stage 9 workflow fixture:/});await expect(preview).toBeVisible();expect(await preview.locator('path').count()).toBeGreaterThan(0);const search=page.getByRole('searchbox',{name:'Search experiments'});await search.fill('no matching design');await expect(preview).toHaveCount(0);await search.fill('Stage 9');await expect(preview).toBeVisible();await page.getByRole('combobox',{name:'Sort experiments'}).selectOption('name');for(const width of [1440,768,390]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}await page.screenshot({path:path.join(audit,'dashboard-mobile.png'),fullPage:true});expect(f.failures).toEqual([]);
  77 | });
  78 | 
```