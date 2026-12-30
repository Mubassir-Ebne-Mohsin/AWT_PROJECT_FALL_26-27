/** Pure configuration: never reads process.env, discovers models or dispatches requests. */
export const INVESTIGATION_GEMINI_CONFIGURATION = Symbol("INVESTIGATION_GEMINI_CONFIGURATION");
export type InvestigationGeminiEnvironment = {
 AI_ENABLED: boolean; AI_INVESTIGATION_ENABLED: boolean; AI_INVESTIGATION_LIVE_ENABLED: boolean;
 GEMINI_API_KEY: string; GEMINI_INVESTIGATION_MODEL: string;
};
export function validInvestigationGeminiCredentials(apiKey: string, model: string): boolean {
 return typeof apiKey === "string" && typeof model === "string" && /^[\x21-\x7e]{1,256}$/.test(apiKey) && /^gemini-[a-z0-9.-]{1,80}$/.test(model);
}
export function investigationGeminiConfiguration(env: InvestigationGeminiEnvironment) {
 const enabled = env.AI_ENABLED === true && env.AI_INVESTIGATION_ENABLED === true;
 const liveEnabled = enabled && env.AI_INVESTIGATION_LIVE_ENABLED === true;
 if (liveEnabled && !validInvestigationGeminiCredentials(env.GEMINI_API_KEY, env.GEMINI_INVESTIGATION_MODEL)) {
  throw new Error("INVESTIGATION_GEMINI_CONFIGURATION_INVALID");
 }
 return Object.freeze({
  settings: Object.freeze({ enabled, liveEnabled }),
  provider: Object.freeze(liveEnabled
   ? { enabled: true, apiKey: env.GEMINI_API_KEY, model: env.GEMINI_INVESTIGATION_MODEL }
   : { enabled: false }),
 });
}
