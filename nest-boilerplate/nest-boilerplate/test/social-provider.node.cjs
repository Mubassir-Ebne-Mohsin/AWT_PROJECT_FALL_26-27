const {test,before,after}=require("node:test");const assert=require("node:assert/strict");
Object.assign(process.env,{NODE_ENV:"test",DB_USER:"unit",DB_PASSWORD:"unit",DB_DATABASE:"unit",JWT_ACCESS_SECRET:"unit-access-secret-at-least-32-characters",JWT_REFRESH_SECRET:"unit-refresh-secret-at-least-32-characters",GOOGLE_AUTH_ENABLED:"true",GOOGLE_CLIENT_ID:"google-unit",GOOGLE_CLIENT_SECRET:"not-a-real-secret",GOOGLE_REDIRECT_URI:"http://localhost:5001/v1/auth/google/callback",GITHUB_AUTH_ENABLED:"true",GITHUB_CLIENT_ID:"github-unit",GITHUB_CLIENT_SECRET:"not-a-real-secret",GITHUB_REDIRECT_URI:"http://localhost:5001/v1/auth/github/callback",AI_ENABLED:"false"});
const {ProviderClient}=require("../src/modules/social/provider-client.ts");const {safeReturn,providerOf}=require("../src/modules/social/social.types.ts");
let jose,keys,keyset,client;const original=global.fetch;let token="",mode="normal",calls=[];const t={provider:"google",state:"bound-state",verifier:"a".repeat(64),nonce:"bound-nonce"};
before(async()=>{jose=await import("jose");keys=await jose.generateKeyPair("RS256");const jwk=await jose.exportJWK(keys.publicKey);jwk.kid="unit";keyset=jose.createLocalJWKSet({keys:[jwk]});client=new ProviderClient();client.googleKeys=keyset;
 global.fetch=async(url,opts)=>{calls.push({url:String(url),body:String(opts?.body??""),headers:Object.fromEntries(new Headers(opts?.headers).entries())});if(mode==="timeout")throw new DOMException("timeout","TimeoutError");if(String(url).includes("token")||String(url).includes("access_token")){if(mode==="gh-token-error")return Response.json({error:"incorrect_client_credentials",error_description:"sensitive-description"});return Response.json({access_token:"transient-unit-token",token_type:"Bearer",...(String(url).includes("google")?{id_token:token}:{} )});}if(String(url)==="https://api.github.com/user"){if(mode==="gh-user-503")return new Response("unavailable",{status:503});if(mode==="gh-user-429")return new Response("rate-limited",{status:429});if(mode==="gh-blank-name")return Response.json({id:123,name:"   ",login:"renamable-handle"});if(mode==="gh-omitted-name")return Response.json({id:123,login:"renamable-handle"});return Response.json({id:123,name:"Developer",login:"renamable-handle"});}if(String(url).startsWith("https://api.github.com/user/emails")){if(mode==="gh-emails-503")return new Response("unavailable",{status:503});if(mode==="gh-emails-429")return new Response("rate-limited",{status:429});if(mode==="gh-bad-secondary-email")return Response.json([{email:"not-an-email",verified:false,primary:false},{email:"private@example.test",verified:true,primary:true}]);if(mode==="gh-bad-primary-email")return Response.json([{email:"not-an-email",verified:true,primary:true}]);return Response.json(mode==="missing"?[]:[{email:"private@example.test",verified:true,primary:true}]);}throw Error("Unexpected outbound request");};
});after(()=>{global.fetch=original;});
async function sign(over={},other=false){const k=other?(await jose.generateKeyPair("RS256")).privateKey:keys.privateKey;return new jose.SignJWT({sub:"stable-google-subject",iss:"https://accounts.google.com",aud:"google-unit",iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300,nonce:t.nonce,email:"verified@example.test",email_verified:true,name:"Tester",...over}).setProtectedHeader({alg:"RS256",kid:"unit"}).sign(k);}

test("authorization URLs contain state, S256 PKCE and nonce without secrets or excessive scopes",async()=>{for(const p of ["google","github"]){const url=new URL(await client.authorize({...t,provider:p}));assert.equal(url.searchParams.get("state"),t.state);assert.equal(url.searchParams.get("code_challenge_method"),"S256");assert.ok(url.searchParams.get("code_challenge"));assert.ok(!url.toString().includes("not-a-real-secret"));if(p==="google")assert.equal(url.searchParams.get("nonce"),t.nonce);else assert.ok(!url.searchParams.get("scope").includes("repo"));}});
test("Google ID token is signature-, issuer-, audience-, nonce- and expiry-validated",async()=>{mode="normal";token=await sign();const i=await client.exchange(t,{state:t.state,code:"unit-code"});assert.equal(i.subject,"stable-google-subject");assert.equal(i.verified,true);for(const over of [{nonce:"wrong"},{aud:"other-client"},{iss:"https://evil.example"},{exp:1},{azp:"other-client"}]){token=await sign(over);await assert.rejects(client.exchange(t,{state:t.state,code:"unit-code"}),e=>e.code==="UNAUTHENTICATED");}token=await sign({},true);await assert.rejects(client.exchange(t,{state:t.state,code:"unit-code"}),e=>e.code==="UNAUTHENTICATED");});
test("wrong OAuth state fails before token exchange and PKCE verifier is sent in exchange",async()=>{calls=[];await assert.rejects(client.exchange(t,{state:"wrong",code:"unit-code"}));assert.equal(calls.length,0);token=await sign();await client.exchange(t,{state:t.state,code:"unit-code"});assert.ok(calls[0].body.includes("code_verifier="+t.verifier));});
test("GitHub uses immutable subject and verified primary private email, never the handle",async()=>{mode="normal";const i=await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"});assert.equal(i.subject,"123");assert.equal(i.email,"private@example.test");assert.equal(i.verified,true);mode="missing";const missing=await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"});assert.equal(missing.email,null);assert.equal(missing.verified,false);});
test("provider timeouts are unavailable, unsupported providers and redirect tricks are rejected",async()=>{mode="timeout";await assert.rejects(client.exchange(t,{state:t.state,code:"unit-code"}),e=>e.code==="UNAVAILABLE");mode="normal";assert.throws(()=>providerOf("evil"));for(const raw of ["//evil.example","/\\evil.example","/%2f%2fevil.example","/auth/complete","/login","/register","/%00evil"]){assert.equal(safeReturn(raw),"/dashboard",raw);}assert.equal(safeReturn("/designs?sort=name"),"/designs?sort=name");});

test("GitHub callback issuer is checked before exchanging any authorization code",async()=>{
 mode="normal";
 for(const iss of ["https://evil.example","https://github.com","",["https://github.com/login/oauth","https://evil.example"]]){
   calls=[];
   await assert.rejects(client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code",iss}),e=>e.code==="UNAUTHENTICATED");
   assert.equal(calls.length,0);
 }
 const i=await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code",iss:"https://github.com/login/oauth"});
 assert.equal(i.subject,"123");
});

test("GitHub API requests include explicit User-Agent header",async()=>{
 mode="normal";calls=[];
 await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"});
 const userCall=calls.find(c=>c.url==="https://api.github.com/user");
 const emailCall=calls.find(c=>c.url.startsWith("https://api.github.com/user/emails"));
 assert.ok(userCall,"expected GitHub /user call");
 assert.ok(emailCall,"expected GitHub /user/emails call");
 assert.equal(userCall.headers["user-agent"],"StressForge");
 assert.equal(emailCall.headers["user-agent"],"StressForge");
});

test("GitHub ignores malformed secondary emails and fails closed on malformed primary email",async()=>{
 mode="gh-bad-secondary-email";
 const ok=await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"});
 assert.equal(ok.subject,"123");
 assert.equal(ok.email,"private@example.test");
 assert.equal(ok.verified,true);
 mode="gh-bad-primary-email";
 const bad=await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"});
 assert.equal(bad.email,null);
 assert.equal(bad.verified,false);
});

test("GitHub profile falls back to login when name is blank or omitted",async()=>{
 mode="gh-blank-name";
 assert.equal((await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"})).name,"renamable-handle");
 mode="gh-omitted-name";
 assert.equal((await client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"})).name,"renamable-handle");
});

test("GitHub API 503 and 429 responses classify as UNAVAILABLE",async()=>{
 for(const m of ["gh-user-503","gh-user-429","gh-emails-503","gh-emails-429"]){
  mode=m;
  await assert.rejects(client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"}),e=>e.code==="UNAVAILABLE",m);
 }
});

test("OAuth exchange logs sanitized diagnostics without leaking secrets or descriptions",async()=>{
 mode="gh-token-error";
 const logs=[];
 const origWarn=client.logger.warn;
 client.logger.warn=(msg)=>logs.push(String(msg));
 try{
  await assert.rejects(client.exchange({...t,provider:"github"},{state:t.state,code:"unit-code"}),e=>e.code==="UNAUTHENTICATED");
 }finally{
  client.logger.warn=origWarn;
 }
 assert.equal(logs.length,1);
 const line=logs[0];
 assert.match(line,/provider=github/);
 assert.match(line,/stage=token_exchange/);
 assert.match(line,/oauth_error=incorrect_client_credentials/);
 for(const secret of ["not-a-real-secret","unit-code",t.verifier,"transient-unit-token","sensitive-description"]){
  assert.ok(!line.includes(secret),`diagnostic log leaked ${secret}`);
 }
});
