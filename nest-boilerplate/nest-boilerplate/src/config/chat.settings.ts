/** Server-only readiness. The master switch and both chat opt-ins are independent of Investigation. */
export function chatSettings(env: {
  AI_ENABLED: boolean;
  AI_CHAT_ENABLED: boolean;
  AI_CHAT_LIVE_ENABLED: boolean;
  GEMINI_CHAT_MODEL: string;
}) {
  const enabled = env.AI_ENABLED === true && env.AI_CHAT_ENABLED === true;
  const liveEnabled = enabled && env.AI_CHAT_LIVE_ENABLED === true;
  return { enabled, liveEnabled, model: liveEnabled ? env.GEMINI_CHAT_MODEL : null };
}
