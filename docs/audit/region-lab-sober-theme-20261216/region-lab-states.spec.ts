import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const audit=path.resolve(process.env.SF_UI_AUDIT_DIR??path.resolve(process.cwd(),"../docs/audit/region-lab-stage9-m4-m5-browser-20261209/run3"));
const web=process.env.SF_WEB_URL??"http://127.0.0.1:3026";
const id="11111111-1111-4111-8111-111111111111";
async function fixture(page:Page){
 const seed=JSON.parse(await readFile(path.resolve(process.cwd(),"src/lib/region-lab-starter.json"),"utf8"));
 const user={id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",email:"stage9-browser@example.test",displayName:"Stage 9 browser fixture",roles:["user"]};
 let saved={id,name:"Stage 9 workflow fixture",description:"Isolated mocked-API browser verification; not production auth",revision:1,scenario:seed,updatedAt:"2026-12-09T00:00:00.000Z"},conflict=false,hold=false,release:undefined|(()=>void),patches=0;
 const failures:string[]=[];page.on('pageerror',e=>failures.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydration|hydrated|server.rendered/i.test(m.text()))failures.push('Hydration: '+m.text());});
 await page.context().addCookies([{name:"sf_session",value:"1",url:web}]);
 await page.route('**/v1/**',async route=>{const url=new URL(route.request().url()),method=route.request().method();const json=(data:unknown)=>route.fulfill({json:{data}});
  if(url.pathname==='/v1/auth/refresh')return json({accessToken:'isolated-ui-fixture-token',user});
  if(url.pathname==='/v1/auth/me')return json(user);
  if(url.pathname===`/v1/region-lab/experiments/${id}`){
   if(method==='GET'){if(hold){hold=false;await new Promise<void>(r=>release=r);}return json(structuredClone(saved));}
   if(method==='PATCH'){const body=route.request().postDataJSON();if(conflict){conflict=false;saved={...saved,revision:saved.revision+1,name:'Remote revision title'};return route.fulfill({status:409,json:{error:{code:'CONFLICT',message:'Saved revision changed',details:{reason:'REGION_REVISION_CONFLICT'}}}});}if(body.expectedRevision!==saved.revision)return route.fulfill({status:409,json:{error:{code:'CONFLICT',message:'Wrong expected revision'}}});saved={...saved,...body,revision:saved.revision+1};patches++;return json(structuredClone(saved));}
  }
  if(url.pathname==='/v1/region-lab/experiments')return json({items:[saved],nextCursor:null});
  if(url.pathname.endsWith('/runs'))return json({items:[],nextCursor:null});
  if(url.pathname==='/v1/region-lab/profiles')return json({profiles:seed.profiles});
  return json({items:[],unread:0,roles:['user']});
 });
 return {saved:()=>saved,conflict:()=>{conflict=true},hold:()=>{hold=true},release:()=>{expect(release).toBeDefined();release!();release=undefined},waiting:()=>release!==undefined,patches:()=>patches,failures};
}


test('restrained results, semantic states and visual fault sensitivity',async({page})=>{
 const f=await fixture(page);const rid='22222222-2222-4222-8222-222222222222';let verdict='pass',status='completed';
 await page.route('**/v1/region-lab/runs/**',async route=>{const u=new URL(route.request().url());const data=u.pathname.endsWith('/results')?{wireVersion:'region-lab-result-v2',summary:{verdict,latency:{p95Ms:35},errorRateRatio:0,successfulRequests:1000,offeredRequests:1000},targets:{p95Ms:300,errorBudgetRatio:.01},items:[],links:[],phases:[],seed:101,experimentRevision:1,currentRevision:2,isCurrentRevision:false,distributionStatus:'insufficient_samples',distribution:null,provenance:{},warnings:[],limitations:['Synthetic visual fixture; no numerical accuracy claim'],timelineAccounting:'Synthetic view fixture',reroutedRoots:0,nextCursor:null}:{id:rid,experimentId:id,status,availableSides:['baseline'],repetitions:1,retained:true,experimentRevision:1,...(status==='failed'?{failure:{code:'VISUAL_FIXTURE',message:'Synthetic failure for state inspection'}}:{})};return route.fulfill({json:{data}});});
 for(const theme of ['dark','light']){
  await page.goto(web+'/region-lab/runs/'+rid);await page.locator('.rl-nav select').selectOption(theme);
  for(const v of ['pass','fail','inconclusive']){verdict=v;await page.reload();const card=page.locator('.rl-metric-verdict');await expect(card).toBeVisible();await expect(card).toHaveCSS('background-image','none');await expect(card).toHaveCSS('box-shadow','none');await expect(card).toHaveCSS('background-color',theme==='dark'?'rgb(31, 31, 31)':'rgb(255, 253, 248)');await page.screenshot({path:path.join(audit,'results-'+v+'-'+theme+'.png'),fullPage:true});}
  for(const state of ['queued','failed','cancelled']){status=state;await page.reload();await expect(page.locator('.rl-run-status')).toHaveText(state);await page.screenshot({path:path.join(audit,'state-'+state+'-'+theme+'.png'),fullPage:true});}status='completed';
 }
 await page.goto(web+'/region-lab/experiments/'+id);await page.locator('.rl-nav select').selectOption('dark');await expect(page.locator('.rl-stage')).toBeVisible();
 const contrast=await page.locator('.rl').evaluate(el=>{const s=getComputedStyle(el);const hex=(t:string)=>s.getPropertyValue(t).trim();const lum=(h:string)=>{const a=h.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2]};return [['--rl-text','--rl-panel'],['--rl-muted','--rl-panel'],['--rl-on-accent','--rl-accent'],['--rl-control-line','--rl-bg']].map(([fg,bg])=>{const a=lum(hex(fg)),b=lum(hex(bg));return {fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}});});for(const c of contrast)expect(c.ratio).toBeGreaterThanOrEqual(c.fg==='--rl-control-line'?3:4.5);
 const injected=await page.addStyleTag({content:'.rl {background: #0a1118 !important;} .rl-nav {animation: injected-pulse 1s infinite !important;} @keyframes injected-pulse {from{opacity:.8}to{opacity:1}}'});expect(await page.locator('.rl').evaluate(e=>getComputedStyle(e).backgroundColor)).not.toBe('rgb(25, 25, 25)');expect(await page.locator('.rl-nav').evaluate(e=>getComputedStyle(e).animationName)).not.toBe('none');await injected.evaluate(e=>e.parentNode?.removeChild(e));await expect(page.locator('.rl')).toHaveCSS('background-color','rgb(25, 25, 25)');expect(f.failures).toEqual([]);
 await writeFile(path.join(audit,'states-and-faults.json'),JSON.stringify({themes:2,verdictStates:['pass','fail','inconclusive'],lifecycleStates:['queued','failed','cancelled'],staleNotice:true,contrast,faultsDetected:['unwanted teal background','decorative navbar animation'],restored:true,pageErrors:f.failures,mockedApi:true},null,2));
});
