const {test}=require("node:test"),assert=require("node:assert/strict"),{randomBytes}=require("node:crypto");
const {validate}=require("./validate-environment.cjs");
const base=()=>Object.fromEntries([...["POSTGRES_ADMIN_PASSWORD","APP_DB_PASSWORD","MIGRATION_DB_PASSWORD","REDIS_PASSWORD","JWT_ACCESS_SECRET","JWT_REFRESH_SECRET"].map(k=>[k,randomBytes(32).toString("hex")]),["PUBLIC_HOST","stressforge.test"],["PUBLIC_ORIGIN","https://stressforge.test"]]);
test("deployment requires canonical HTTPS and distinct generated credentials",()=>assert.deepEqual(validate(base()),[]));
test("weak/reused credentials are refused without printing their value",()=>{const env=base();env.APP_DB_PASSWORD=env.POSTGRES_ADMIN_PASSWORD;env.REDIS_PASSWORD="replace-me";const issues=validate(env);assert.ok(issues.some(x=>x.includes("APP_DB_PASSWORD")));assert.ok(issues.some(x=>x.includes("REDIS_PASSWORD")));assert.ok(!issues.join().includes(env.APP_DB_PASSWORD));});
test("origin/host mismatch, wildcard, credentials and paths are refused",()=>{for(const origin of ["https://*.stressforge.test","http://stressforge.test","https://other.test","https://stressforge.test/","https://user:pass@stressforge.test","https://stressforge.test/x"]){assert.ok(validate({...base(),PUBLIC_ORIGIN:origin}).length);}});

test("matching wildcard host and origin are still refused",()=>assert.ok(validate({...base(),PUBLIC_HOST:"*.stressforge.test",PUBLIC_ORIGIN:"https://*.stressforge.test"}).length));
