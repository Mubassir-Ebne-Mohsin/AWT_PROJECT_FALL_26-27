# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: region-lab-stage9-workflows.spec.ts >> S9-M5 touch alternatives >> tap-based component addition and panel controls work at mobile width
- Location: tests\browser\region-lab-stage9-workflows.spec.ts:62:77

# Error details

```
Error: expect(locator).toBeEnabled() failed

Locator:  getByRole('button', { name: 'Save revision', exact: true })
Expected: enabled
Received: disabled
Timeout:  15000ms

Call log:
  - Expect "toBeEnabled" getByRole('button', { name: 'Save revision', exact: true }) with timeout 15000ms
  - waiting for getByRole('button', { name: 'Save revision', exact: true })
    33 × locator resolved to <button disabled title="Draft has 1 validation issue(s): Component "US-EAST app" (us_app_2) is unreachable from any route entry; connect it before saving or running.">Save revision</button>
       - unexpected value "disabled"

```

```yaml
- button "Save revision" [disabled]
```

# Test source

```ts
  1  | import { test, expect, type Page } from "@playwright/test";
  2  | import { readFile, mkdir, writeFile } from "node:fs/promises";
  3  | import path from "node:path";
  4  | const audit=path.resolve(process.cwd(),"../docs/audit/region-lab-stage9-m4-m5-browser-20261209/run2");
  5  | const web=process.env.SF_WEB_URL??"http://127.0.0.1:3026";
  6  | const id="11111111-1111-4111-8111-111111111111";
  7  | async function fixture(page:Page){
  8  |  const seed=JSON.parse(await readFile(path.resolve(process.cwd(),"src/lib/region-lab-starter.json"),"utf8"));
  9  |  const user={id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",email:"stage9-browser@example.test",displayName:"Stage 9 browser fixture",roles:["user"]};
  10 |  let saved={id,name:"Stage 9 workflow fixture",description:"Isolated mocked-API browser verification; not production auth",revision:1,scenario:seed,updatedAt:"2026-12-09T00:00:00.000Z"},conflict=false,hold=false,release:undefined|(()=>void),patches=0;
  11 |  const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));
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
  32 |  await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();
  33 |  const save=page.getByRole('button',{name:'Save revision',exact:true}),run=page.getByRole('button',{name:'Run saved revision',exact:true});
  34 |  await expect(save).toBeEnabled();await save.click();await expect(run).toBeEnabled();expect(f.saved().scenario.schemaVersion).toBe(2);
  35 |  const dns=page.getByRole('region',{name:'DNS resolver policy'}),enabled=dns.getByLabel('Enable DNS resolver model');
  36 |  await enabled.check();await expect(save).toBeDisabled();await expect(run).toBeDisabled();await expect(dns.getByText(/Unapplied DNS edits/)).toBeVisible();
  37 |  await dns.getByRole('button',{name:'Discard DNS edits',exact:true}).click();await expect(enabled).not.toBeChecked();await expect(run).toBeEnabled();
  38 |  await enabled.check();await dns.getByRole('button',{name:'Apply DNS policy',exact:true}).click();await expect(save).toBeEnabled();await save.click();await expect(run).toBeEnabled();expect(f.saved().scenario.extensions.dnsFailover.enabled).toBe(true);
  39 |  await page.reload();await expect(enabled).toBeChecked();await expect(run).toBeEnabled();
  40 |  const name=page.getByLabel('Name',{exact:true});await name.fill('Local title kept');f.conflict();await save.click();await expect(page.getByRole('heading',{name:'A newer saved revision exists'})).toBeVisible();await expect(name).toHaveValue('Local title kept');
  41 |  await page.getByRole('button',{name:'Load latest, keep local edits',exact:true}).click();await expect(page.getByText(/Your local edits were kept/)).toBeVisible();await expect(name).toHaveValue('Local title kept');await save.click();await expect(run).toBeEnabled();expect(f.saved().name).toBe('Local title kept');
  42 |  await name.fill('Discard candidate');f.hold();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Discard local changes',exact:true}).click();await expect.poll(()=>f.waiting()).toBe(true);await name.fill('Edited while reload was pending');f.release();await expect(page.getByText(/Your local edits were kept/)).toBeVisible();await expect(name).toHaveValue('Edited while reload was pending');
  43 |  page.once('dialog',d=>d.dismiss());await page.getByRole('link',{name:'Experiments',exact:true}).click();await expect(page).toHaveURL(new RegExp(`/region-lab/experiments/${id}$`));await expect(name).toHaveValue('Edited while reload was pending');
  44 |  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Discard local changes',exact:true}).click();await expect(name).toHaveValue('Local title kept');await expect(run).toBeEnabled();
  45 |  await page.screenshot({path:path.join(audit,'workflow-desktop-dark.png'),fullPage:true});expect(f.failures).toEqual([]);
  46 |  await writeFile(path.join(audit,'workflow-result.json'),JSON.stringify({scope:'Real browser UI with isolated mocked API/auth; not production security acceptance',savedRevision:f.saved().revision,patches:f.patches(),dns:f.saved().scenario.extensions.dnsFailover,pendingDnsBlockedSaveRun:true,conflictKeptLocal:true,lateReloadKeptNewEdits:true,discardExplicit:true,linkGuardPassed:true,pageErrors:f.failures},null,2));
  47 | });
  48 | for(const target of [{name:'mobile-light',width:390,height:844,theme:'light' as const},{name:'tablet-dark',width:768,height:1024,theme:'dark' as const}])test(`S9-M5 ${target.name}: reachable canvas and DNS controls, responsive page, reduced motion and keyboard focus`,async({page})=>{
  49 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.setViewportSize({width:target.width,height:target.height});await page.emulateMedia({colorScheme:target.theme,reducedMotion:'reduce'});await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();const dns=page.getByRole('region',{name:'DNS resolver policy'});await dns.getByLabel('Enable DNS resolver model').check();await dns.getByLabel('Health check interval (ms)',{exact:true}).fill('500');await dns.getByRole('button',{name:'Apply DNS policy',exact:true}).click();await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Save revision',exact:true}).click();await expect(page.getByRole('button',{name:'Run saved revision',exact:true})).toBeEnabled();
  50 |  await page.getByRole('button',{name:'Fit',exact:true}).focus();await expect(page.getByRole('button',{name:'Fit',exact:true})).toBeFocused();await page.keyboard.press('Enter');expect(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  51 |  const overflow=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth}));expect(overflow.page).toBeLessThanOrEqual(overflow.viewport+1);expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,target.name+'.png'),fullPage:true});await writeFile(path.join(audit,target.name+'.json'),JSON.stringify({viewport:target,overflow,pageErrors:f.failures,reducedMotion:true,keyboardFit:true,scope:'Functional responsive UI; frame/input timing acceptance not measured'},null,2));
  52 | });
  53 | 
  54 | test('S9-M5 panel controls and coalesced node drag preserve the last point and one undo action',async({page})=>{
  55 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();const save=page.getByRole('button',{name:'Save revision',exact:true}),run=page.getByRole('button',{name:'Run saved revision',exact:true});await expect(run).toBeEnabled();
  56 |  const stage=page.locator('.rl-stage');const initial=await stage.boundingBox();await page.getByRole('button',{name:'Hide components',exact:true}).click();await expect(page.getByRole('complementary',{name:'Component palette'})).not.toBeVisible();expect((await stage.boundingBox())!.width).toBeGreaterThan(initial!.width);await expect(run).toBeEnabled();await expect(save).toBeDisabled();
  57 |  await page.getByRole('button',{name:'Show components',exact:true}).click();await expect(page.getByRole('complementary',{name:'Component palette'})).toBeVisible();const width=page.getByRole('slider',{name:'Palette width'});await width.focus();await page.keyboard.press('ArrowRight');await expect(width).toHaveValue('248');await expect(run).toBeEnabled();
  58 |  const summary=page.locator('summary').filter({hasText:'Component and connection properties'});await summary.click();await expect(page.locator('.rl-properties-scroll')).not.toBeVisible();await summary.click();await expect(page.locator('.rl-properties-scroll')).toBeVisible();
  59 |  await page.getByRole('button',{name:'Fit',exact:true}).click();const node=page.locator('.rl-canvas-node[data-node-id="us_app"]');await expect(node).toBeVisible();const before=await node.boundingBox();const undo=page.getByRole('button',{name:/^Undo/});const count=Number((await undo.innerText()).match(/\d+/)?.[0]??0);
  60 |  await page.mouse.move(before!.x+before!.width/2,before!.y+before!.height/2);await page.mouse.down();await page.mouse.move(before!.x+before!.width/2+72,before!.y+before!.height/2,{steps:40});await page.mouse.up();await expect(undo).toHaveText(`Undo (${count+1})`);const after=await node.boundingBox();expect(after!.x-before!.x).toBeGreaterThan(55);expect(after!.x-before!.x).toBeLessThan(90);await expect(save).toBeEnabled();await undo.click();await expect(run).toBeEnabled();expect(Math.abs((await node.boundingBox())!.x-before!.x)).toBeLessThan(2);expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,'panels-and-drag.png'),fullPage:true});await writeFile(path.join(audit,'panels-and-drag.json'),JSON.stringify({paletteCollapse:true,keyboardResize:true,propertiesCollapse:true,drag:{samples:40,deltaX:after!.x-before!.x,undoActions:1},pageErrors:f.failures},null,2));
  61 | });
  62 | test.describe('S9-M5 touch alternatives',()=>{test.use({hasTouch:true});test('tap-based component addition and panel controls work at mobile width',async({page})=>{
> 63 |  test.setTimeout(120000);await mkdir(audit,{recursive:true});const f=await fixture(page);await page.setViewportSize({width:390,height:844});await page.goto(web+`/region-lab/experiments/${id}`);await expect(page.getByRole('heading',{name:'Stage 9 workflow fixture',exact:true})).toBeVisible();await page.getByRole('button',{name:'Hide components',exact:true}).tap();await expect(page.getByRole('button',{name:'Show components',exact:true})).toBeVisible();await page.getByRole('button',{name:'Show components',exact:true}).tap();await page.getByTitle('Add Application (app)',{exact:true}).tap();await expect(page.locator('.rl-canvas-quota')).toContainText('6/36 nodes');await expect(page.getByRole('button',{name:'Save revision',exact:true})).toBeEnabled();expect(f.failures).toEqual([]);await page.screenshot({path:path.join(audit,'touch-controls.png'),fullPage:true});
     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      ^ Error: expect(locator).toBeEnabled() failed
  64 | });});
  65 | 
```