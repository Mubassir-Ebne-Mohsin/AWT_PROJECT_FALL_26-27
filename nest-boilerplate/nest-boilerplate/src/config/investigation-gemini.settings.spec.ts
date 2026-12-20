jest.mock("dotenv", () => ({ config: jest.fn() }));
jest.mock("@/config", () => ({ appConfig: { env: {} } }));
import { envSchema } from "./app.config";
import { investigationGeminiConfiguration as configure, INVESTIGATION_GEMINI_CONFIGURATION as TOKEN } from "./investigation-gemini.settings";
import { InvestigationModelService, INVESTIGATION_MODEL_SETTINGS, INVESTIGATION_MODEL_TRANSPORT } from "@/modules/ai/investigation/investigation-model.service";
import { AiModule } from "@/modules/ai/ai.module";
import { appConfig } from "@/config";
const base = { NODE_ENV: "test", DB_USER: "fixture", DB_PASSWORD: "fixture", DB_DATABASE: "fixture", JWT_ACCESS_SECRET: "fixture-access-secret-abcdefghijklmnopqrstuvwxyz", JWT_REFRESH_SECRET: "fixture-refresh-secret-abcdefghijklmnopqrstuvwxyz" };
const live = { AI_ENABLED: "true", AI_INVESTIGATION_ENABLED: "true", AI_INVESTIGATION_LIVE_ENABLED: "true", GEMINI_API_KEY: "synthetic-offline-key", GEMINI_INVESTIGATION_MODEL: "gemini-fixture" };
const parse = (extra = {}) => envSchema.parse({ ...base, ...extra });
function service(settings: { enabled: boolean; liveEnabled: boolean }) {
 const transaction = jest.fn(), generate = jest.fn(), load = jest.fn();
 return { value: new InvestigationModelService({ transaction }, { generate }, settings, { load }, () => new Date()), transaction, generate, load };
}
describe("Gemini source-only configuration", () => {
 it("defaults to no live access, credentials or model", () => {
  const env = parse(); expect([env.AI_ENABLED,env.AI_INVESTIGATION_ENABLED,env.AI_INVESTIGATION_LIVE_ENABLED]).toEqual([false,false,false]);
  expect(env.GEMINI_API_KEY).toBe(""); expect(env.GEMINI_INVESTIGATION_MODEL).toBe("");
  expect(() => configure({ ...env, AI_ENABLED:true, AI_INVESTIGATION_ENABLED:true, AI_INVESTIGATION_LIVE_ENABLED:true, GEMINI_API_KEY:undefined as unknown as string, GEMINI_INVESTIGATION_MODEL:"gemini-fixture" })).toThrow("INVESTIGATION_GEMINI_CONFIGURATION_INVALID");
  expect(configure(env)).toEqual({settings:{enabled:false,liveEnabled:false},provider:{enabled:false}});
 });
 it.each([0,1,2,3,4,5,6,7])("agrees on all gates for mask %i", mask => {
  const config = configure(parse({...live,AI_ENABLED:String(Boolean(mask&1)),AI_INVESTIGATION_ENABLED:String(Boolean(mask&2)),AI_INVESTIGATION_LIVE_ENABLED:String(Boolean(mask&4))}));
  expect(config.settings).toEqual({enabled:(mask&3)===3,liveEnabled:mask===7}); expect(config.provider.enabled).toBe(mask===7);
  expect(config.provider).toEqual(mask===7?{enabled:true,apiKey:live.GEMINI_API_KEY,model:live.GEMINI_INVESTIGATION_MODEL}:{enabled:false});
  expect([config,config.settings,config.provider].every(Object.isFrozen)).toBe(true);
 });
 it.each([{GEMINI_API_KEY:""},{GEMINI_API_KEY:" "},{GEMINI_API_KEY:"bad key"},{GEMINI_API_KEY:"secret\nvalue"},{GEMINI_INVESTIGATION_MODEL:""},{GEMINI_INVESTIGATION_MODEL:"models/gemini-fixture"},{GEMINI_INVESTIGATION_MODEL:"gemini-fixture?key=secret"}])("rejects invalid live credentials without echoing secrets: %j", bad => {
  const result=envSchema.safeParse({...base,...live,...bad}); expect(result.success).toBe(false);
  if(!result.success) expect(JSON.stringify(result.error.issues)).not.toContain(live.GEMINI_API_KEY);
  expect(()=>configure({AI_ENABLED:true,AI_INVESTIGATION_ENABLED:true,AI_INVESTIGATION_LIVE_ENABLED:true,GEMINI_API_KEY:live.GEMINI_API_KEY,GEMINI_INVESTIGATION_MODEL:live.GEMINI_INVESTIGATION_MODEL,...bad})).toThrow("INVESTIGATION_GEMINI_CONFIGURATION_INVALID");
 });
 it("manual readiness needs no credentials and disabled submit consumes no allowance", async()=>{
  const h=service(configure(parse({AI_ENABLED:"true",AI_INVESTIGATION_ENABLED:"true"})).settings);
  expect(h.value.readiness()).toMatchObject({reviewEnabled:true,liveModelEnabled:false,qualityQualified:false,reason:"LIVE_MODEL_DISABLED_UNTIL_SEPARATE_AUTHORIZATION"});
  await expect(h.value.submit("fixture",{})).rejects.toMatchObject({code:"UNAVAILABLE"});
  expect(h.transaction).not.toHaveBeenCalled();expect(h.generate).not.toHaveBeenCalled();expect(h.load).not.toHaveBeenCalled();
 });
 it("readiness never claims quality acceptance and closes on shutdown",()=>{
  const h=service(configure(parse(live)).settings);
  expect(h.value.readiness()).toMatchObject({reviewEnabled:true,liveModelEnabled:true,qualityQualified:false,reason:"LIVE_MODEL_EXPERIMENTAL_UNQUALIFIED"});
  expect(JSON.stringify(h.value.readiness())).not.toContain(live.GEMINI_API_KEY);
  h.value.onModuleDestroy();expect(h.value.readiness()).toMatchObject({reviewEnabled:false,liveModelEnabled:false,qualityQualified:false});
  expect(service({enabled:false,liveEnabled:true}).value.readiness().liveModelEnabled).toBe(false);
 });
 it("actual module factories share configuration and dispatch only through a mocked fetch",async()=>{
  const providers=Reflect.getMetadata("providers",AiModule) as Array<{provide?:symbol;inject?:symbol[];useFactory?:(...args:any[])=>any}>;
  const factory=(token:symbol)=>{const p=providers.find(v=>v.provide===token);expect(p?.useFactory).toEqual(expect.any(Function));return p!;};
  const c=factory(TOKEN),s=factory(INVESTIGATION_MODEL_SETTINGS),p=factory(INVESTIGATION_MODEL_TRANSPORT);
  expect(s.inject).toEqual([TOKEN]);expect(p.inject).toEqual([TOKEN]);Object.assign(appConfig.env,parse());const disabled=c.useFactory!();expect(s.useFactory!(disabled)).toBe(disabled.settings);
  const fetcher=jest.spyOn(globalThis,"fetch").mockRejectedValue(new Error("NETWORK_FORBIDDEN"));
  try{
   await expect(p.useFactory!(disabled).generate({system:"fixture",text:"fixture"},new AbortController().signal)).rejects.toThrow("INVESTIGATION_MODEL_DISABLED");expect(fetcher).not.toHaveBeenCalled();
   Object.assign(appConfig.env,parse(live));const enabled=c.useFactory!();expect(s.useFactory!(enabled).liveEnabled).toBe(true);
   await expect(p.useFactory!(enabled).generate({system:"fixture",text:"fixture"},new AbortController().signal)).rejects.toThrow("MODEL_RESPONSE_INVALID_OR_UNAVAILABLE");
   expect(fetcher).toHaveBeenCalledTimes(1);const [url,options]=fetcher.mock.calls[0];expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture:generateContent");expect((options?.headers as Record<string,string>)["x-goog-api-key"]).toBe(live.GEMINI_API_KEY);expect(options?.redirect).toBe("error");
  }finally{fetcher.mockRestore();Object.assign(appConfig.env,parse());}
 });
});
