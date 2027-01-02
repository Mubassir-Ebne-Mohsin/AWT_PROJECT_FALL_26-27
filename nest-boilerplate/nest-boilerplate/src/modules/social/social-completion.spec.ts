import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { configureApp } from "@/src/app.setup";
import { appConfig } from "@/config";
import { AllExceptionsFilter } from "@/common/filters/all-exceptions.filter";
import { ResponseEnvelopeInterceptor } from "@/common/interceptors/response-envelope.interceptor";
import { SocialController } from "@/modules/social/social.controller";
import { SocialFlowService } from "@/modules/social/social-flow.service";
import { SocialAccountService } from "@/modules/social/social-account.service";
import { AccountService } from "@/modules/account/account.service";
import { AuthService } from "@/modules/auth/auth.service";
import { UsersService } from "@/modules/users/users.service";
import { SocialStore, digest, secret } from "@/modules/social/social-store";
import { FakeRedisCacheService } from "../../../test/fake-redis";

const TRUSTED_ORIGIN = new URL(appConfig.env.FRONTEND_URL).origin;
const redis = new FakeRedisCacheService();
const store = new SocialStore(redis as never);

@Module({
  controllers: [SocialController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: SocialFlowService, useValue: { store } },
    { provide: SocialAccountService, useValue: {} },
    { provide: AccountService, useValue: {} },
    { provide: AuthService, useValue: {} },
    { provide: UsersService, useValue: {} },
  ],
})
class CompletionTestModule {}

describe("P1-003 OAuth completion POST and CSRF/binding enforcement", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(CompletionTestModule, { logger: false });
    configureApp(app);
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    redis.reset();
  });

  async function seedCompletion() {
    const browser = secret();
    const token = await store.put(
      "completion",
      { kind: "login", next: "/dashboard", binding: digest(browser) },
      60,
    );
    return { browser, token, cookies: [`sf_oauth_browser=${browser}`, `sf_oauth_complete=${token}`] };
  }

  it("rejects GET /v1/auth/oauth/completion without consuming the record", async () => {
    const seeded = await seedCompletion();
    await request(app.getHttpServer())
      .get("/v1/auth/oauth/completion")
      .set("Cookie", seeded.cookies)
      .expect(404);
    await expect(store.read("completion", seeded.token)).resolves.toMatchObject({ kind: "login" });
  });

  it("rejects foreign Origin and cross-site POST without consuming the record", async () => {
    const seeded = await seedCompletion();
    await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Origin", "https://attacker.example")
      .set("Cookie", seeded.cookies)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Sec-Fetch-Site", "cross-site")
      .set("Cookie", seeded.cookies)
      .send({})
      .expect(403);
    await expect(store.read("completion", seeded.token)).resolves.toMatchObject({ kind: "login" });
  });

  it("rejects mismatched or missing browser binding without consuming the record", async () => {
    const seeded = await seedCompletion();
    const otherBrowser = secret();
    await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Origin", TRUSTED_ORIGIN)
      .set("Cookie", [`sf_oauth_browser=${otherBrowser}`, `sf_oauth_complete=${seeded.token}`])
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Origin", TRUSTED_ORIGIN)
      .set("Cookie", [`sf_oauth_complete=${seeded.token}`])
      .send({})
      .expect(401);
    await expect(store.read("completion", seeded.token)).resolves.toMatchObject({ kind: "login" });
  });

  it("consumes once on valid trusted-origin POST, clears cookie, and rejects replay", async () => {
    const seeded = await seedCompletion();
    const first = await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Origin", TRUSTED_ORIGIN)
      .set("Cookie", seeded.cookies)
      .send({})
      .expect(200);
    expect(first.body.data).toEqual({ kind: "login", next: "/dashboard" });
    const setCookies = ([] as string[]).concat(first.headers["set-cookie"] ?? []);
    expect(setCookies.some((c) => c.startsWith("sf_oauth_complete=;") && c.includes("Path=/v1/auth"))).toBe(true);

    await request(app.getHttpServer())
      .post("/v1/auth/oauth/completion")
      .set("Origin", TRUSTED_ORIGIN)
      .set("Cookie", seeded.cookies)
      .send({})
      .expect(401);
  });

  it("gives GET /v1/auth/providers a higher throttle budget than AUTH_THROTTLE_LIMIT", () => {
    const limit = Reflect.getMetadata(
      "THROTTLER:LIMITdefault",
      SocialController.prototype.providers,
    );
    expect(limit).toBe(Math.max(appConfig.env.AUTH_THROTTLE_LIMIT, 30));
    expect(limit).toBeGreaterThanOrEqual(30);
  });
});
