jest.mock("dotenv", () => ({ config: jest.fn() }));
import { envSchema } from "./app.config";
import { chatSettings } from "./chat.settings";
import { investigationGeminiConfiguration } from "./investigation-gemini.settings";

const base = { NODE_ENV: "test", DB_USER: "fixture", DB_PASSWORD: "fixture", DB_DATABASE: "fixture", JWT_ACCESS_SECRET: "fixture-access-secret-abcdefghijklmnopqrstuvwxyz", JWT_REFRESH_SECRET: "fixture-refresh-secret-abcdefghijklmnopqrstuvwxyz" };
const parse = (extra = {}) => envSchema.parse({ ...base, ...extra });
const chat = { AI_ENABLED: "true", AI_CHAT_ENABLED: "true", AI_CHAT_LIVE_ENABLED: "true",
  GEMINI_API_KEY: "synthetic-offline-key", GEMINI_CHAT_MODEL: "gemini-chat-fixture" };

describe("chat configuration (offline)", () => {
  it("defaults to disabled with no model", () => {
    const env = parse();
    expect([env.AI_CHAT_ENABLED, env.AI_CHAT_LIVE_ENABLED, env.GEMINI_CHAT_MODEL]).toEqual([false, false, ""]);
    expect(chatSettings(env)).toEqual({ enabled: false, liveEnabled: false, model: null });
  });

  it("defaults to bounded daily chat allowances and only permits lowering them", () => {
    const env = parse();
    expect([env.AI_CHAT_USER_DAILY_LIMIT, env.AI_CHAT_PROJECT_DAILY_LIMIT]).toEqual([8, 24]);
    expect(parse({ AI_CHAT_USER_DAILY_LIMIT: "1", AI_CHAT_PROJECT_DAILY_LIMIT: "3" }))
      .toMatchObject({ AI_CHAT_USER_DAILY_LIMIT: 1, AI_CHAT_PROJECT_DAILY_LIMIT: 3 });
    for (const [key, max] of [["AI_CHAT_USER_DAILY_LIMIT", 8], ["AI_CHAT_PROJECT_DAILY_LIMIT", 24]] as const) {
      for (const value of [0, 1.5, max + 1]) expect(() => parse({ [key]: String(value) })).toThrow();
    }
  });

  it.each(["AI_ENABLED", "AI_CHAT_ENABLED", "AI_CHAT_LIVE_ENABLED"])("requires %s for live chat", (flag) => {
    const env = parse({ ...chat, [flag]: "false", GEMINI_API_KEY: "", GEMINI_CHAT_MODEL: "" });
    expect(chatSettings(env)).toEqual({ enabled: flag === "AI_CHAT_LIVE_ENABLED", liveEnabled: false, model: null });
  });

  it("does not activate Investigation or expose credentials in chat settings", () => {
    const env = parse(chat);
    expect(chatSettings(env)).toEqual({ enabled: true, liveEnabled: true, model: chat.GEMINI_CHAT_MODEL });
    expect(investigationGeminiConfiguration(env).settings).toEqual({ enabled: false, liveEnabled: false });
  });

  it("does not inherit Investigation's model or live permission", () => {
    const investigation = { AI_ENABLED: "true", AI_INVESTIGATION_ENABLED: "true", AI_INVESTIGATION_LIVE_ENABLED: "true",
      GEMINI_INVESTIGATION_MODEL: "gemini-investigation-fixture", GEMINI_API_KEY: chat.GEMINI_API_KEY };
    const env = parse(investigation);
    expect(chatSettings(env).liveEnabled).toBe(false);
    expect(() => parse({ ...investigation, AI_CHAT_ENABLED: "true", AI_CHAT_LIVE_ENABLED: "true" })).toThrow();
    const both = parse({ ...investigation, ...chat });
    expect(investigationGeminiConfiguration(both)).toEqual(investigationGeminiConfiguration(env));
    expect(chatSettings(both).model).toBe(chat.GEMINI_CHAT_MODEL);
  });

  it.each([{ GEMINI_API_KEY: "" }, { GEMINI_CHAT_MODEL: "" }, { GEMINI_CHAT_MODEL: "gemini-x?key=secret" },
    { AI_CHAT_ENABLED: "yes" }, { AI_CHAT_LIVE_ENABLED: "1" }])("rejects invalid live configuration %#", (patch) => {
    const result = envSchema.safeParse({ ...base, ...chat, ...patch });
    expect(result.success).toBe(false);
    if (!result.success) expect(JSON.stringify(result.error.issues)).not.toContain(chat.GEMINI_API_KEY);
  });
});
