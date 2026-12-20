'use strict';
const assert=require('node:assert/strict');
async function verify(request=fetch){
 const origin='http://127.0.0.1:3000';const page=await request(origin+'/login',{signal:AbortSignal.timeout(30000)});assert.equal(page.status,200,'FRONTEND_NOT_SERVING');const html=await page.text();assert.ok(!html.includes('Error evaluating Node.js code'),'BUILD_OVERLAY');
 const paths=[...new Set([...html.matchAll(/href="([^"<>]+\.css(?:\?[^"<>]*)?)"/g)].map(m=>m[1].replaceAll('&amp;','&')).filter(p=>p.startsWith('/_next/')))];assert.ok(paths.length>0&&paths.length<=32,'STYLESHEET_LIST_INVALID');let found=false;const styles=[];
 for(const path of paths){const response=await request(origin+path,{signal:AbortSignal.timeout(15000)});assert.equal(response.status,200,'STYLESHEET_HTTP_FAILED');const css=await response.text();const investigation=css.includes('.investigation-columns')&&css.includes('.investigation-heading')&&css.includes('.investigation-steps');styles.push({path,status:response.status,investigation});found ||= investigation;}
 assert.equal(found,true,'INVESTIGATION_STYLES_NOT_DELIVERED');return {verified:true,status:200,investigationStylesDelivered:true,styles};
}
module.exports={verify};if(require.main===module)verify().then(r=>{require('node:fs').writeFileSync(require('node:path').join(__dirname,'running-verification.json'),JSON.stringify(r,null,2),{flag:'wx'});console.log(JSON.stringify({verified:r.verified,status:r.status,investigationStylesDelivered:r.investigationStylesDelivered,styles:r.styles.length}));}).catch(e=>{console.error(e.message);process.exitCode=2;});
