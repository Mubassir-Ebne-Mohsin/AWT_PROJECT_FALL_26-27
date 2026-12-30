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

for(const theme of ['dark','light'] as const) test('sober palette and motion '+theme,async({page})=>{
 const f=await fixture(page);await page.emulateMedia({colorScheme:theme,reducedMotion:'no-preference'});await page.addInitScript(t=>localStorage.setItem('sf-theme',t),theme);
 await page.goto(web+'/region-lab/experiments/'+id);await expect(page.locator('.rl-stage')).toBeVisible();
 const themeSelect=page.locator('.rl-nav select');await themeSelect.selectOption(theme);await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
 const expected=theme==='dark'?'rgb(25, 25, 25)':'rgb(247, 245, 240)'; await expect(page.locator('.rl')).toHaveCSS('background-color',expected);
 await expect(page.locator('.rl-nav')).toHaveCSS('background-image','none');await expect(page.locator('.rl-nav')).toHaveCSS('backdrop-filter','none');
 const css=await page.evaluate(()=>Array.from(document.querySelectorAll('.rl *')).map(el=>({tag:el.tagName,cls:el.getAttribute('class'),animation:getComputedStyle(el).animationName,transition:getComputedStyle(el).transitionDuration})).filter(v=>v.animation!=='none'||v.transition.split(',').some(d=>parseFloat(d)!==0)));
 expect(css).toEqual([]);
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  await page.setViewportSize(viewport);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:path.join(audit,'editor-'+theme+'-'+viewport.width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});const node=page.locator('.rl-canvas-node').first();await node.click();await expect(node).toHaveClass(/selected/);await page.screenshot({path:path.join(audit,'selected-'+theme+'.png'),fullPage:true});
 const tab=page.getByRole('tab',{name:'Edit',exact:true});await tab.focus();await page.keyboard.press('ArrowRight');const keyboardTab=page.getByRole('tab',{name:'Workload & Outage',exact:true});await expect(keyboardTab).toBeFocused();expect(await keyboardTab.evaluate(e=>getComputedStyle(e).outlineStyle)).not.toBe('none');
 await page.goto(web+'/region-lab/experiments');await expect(page.getByRole('heading',{name:'Your experiments',exact:true})).toBeVisible();await page.screenshot({path:path.join(audit,'dashboard-'+theme+'.png'),fullPage:true});
 await page.getByRole('searchbox',{name:'Search experiments'}).fill('no such experiment');await page.screenshot({path:path.join(audit,'empty-'+theme+'.png'),fullPage:true});
 await page.goto(web+'/region-lab');await page.screenshot({path:path.join(audit,'intro-'+theme+'.png'),fullPage:true});expect(f.failures).toEqual([]);
 await writeFile(path.join(audit,'visual-'+theme+'.json'),JSON.stringify({theme,motionOff:css.length===0,overflow:false,keyboardFocus:true,nodeSelection:true,pageErrors:f.failures,mockedApi:true},null,2));
});
