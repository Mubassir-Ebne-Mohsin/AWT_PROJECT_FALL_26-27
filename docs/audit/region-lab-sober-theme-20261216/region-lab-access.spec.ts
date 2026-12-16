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


test('loading, unavailable and forbidden states remain readable',async({page})=>{
 const f=await fixture(page);let mode='loading',release:undefined|(()=>void);
 await page.route('**/v1/region-lab/experiments/'+id,async route=>{if(mode==='loading'){await new Promise<void>(r=>release=r);return route.fulfill({json:{data:f.saved()}});}return route.fulfill({status:mode==='permission'?403:500,json:{error:{code:mode==='permission'?'FORBIDDEN':'INTERNAL_ERROR',message:mode==='permission'?'Synthetic private experiment access denied':'Synthetic service unavailable'}}});});
 await page.goto(web+'/region-lab/experiments/'+id);await expect(page.getByText('Loading configuration…',{exact:true})).toBeVisible();await page.screenshot({path:path.join(audit,'loading-dark.png'),fullPage:true});release!();await expect(page.locator('.rl-stage')).toBeVisible();
 for(const theme of ['dark','light']){await page.locator('.rl-nav select').selectOption(theme);for(const next of ['error','permission']){mode=next;await page.reload();await expect(page.locator(next==='permission'?'.rl-state-forbidden':'.rl-state-error')).toBeVisible({timeout:20000});await page.screenshot({path:path.join(audit,next+'-'+theme+'.png'),fullPage:true});}}
 expect(f.failures).toEqual([]);await writeFile(path.join(audit,'access-states.json'),JSON.stringify({loading:true,error:true,permission:true,themes:2,mockedApi:true,pageErrors:f.failures},null,2));
});
