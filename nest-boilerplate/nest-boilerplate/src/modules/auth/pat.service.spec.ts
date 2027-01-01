import { randomUUID } from "node:crypto";
import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { Repository } from "typeorm";
import { Role } from "@/common/enums/role.enum";
import { AuthGuard } from "@/common/guard/auth.guard";
import { PersonalAccessToken } from "@/modules/auth/entities/personal-access-token.entity";
import { PatService, requiredScopeForRequest } from "@/modules/auth/pat.service";
import { TokenStore } from "@/modules/auth/token-store.service";
import { User } from "@/modules/users/entities/user.entity";
import { UsersService } from "@/modules/users/users.service";
import { FakeRedisCacheService } from "../../../test/fake-redis";

describe("PatService & AuthGuard scoped PATs", () => {
  let rows: Map<string, PersonalAccessToken>;
  let user: User;
  let patService: PatService;
  let tokens: TokenStore;

  const repoStub = {
    create: (input: Partial<PersonalAccessToken>) =>
      ({
        id: randomUUID(),
        createdAt: new Date(),
        ...input,
      }) as PersonalAccessToken,
    save: async (row: PersonalAccessToken) => {
      rows.set(row.id, row);
      return row;
    },
    find: async ({ where }: { where: { userId: string } }) =>
      [...rows.values()].filter((r) => r.userId === where.userId),
    findOne: async ({ where }: { where: Partial<PersonalAccessToken> }) =>
      [...rows.values()].find(
        (r) =>
          (where.prefix === undefined || r.prefix === where.prefix) &&
          (where.id === undefined || r.id === where.id) &&
          (where.userId === undefined || r.userId === where.userId),
      ) ?? null,
    update: async () => ({ affected: 1 }),
    createQueryBuilder: () => ({
      where() {
        return this;
      },
      andWhere() {
        return this;
      },
      getCount: async () => [...rows.values()].filter((r) => r.revokedAt === null).length,
    }),
  } as unknown as Repository<PersonalAccessToken>;

  const usersStub = {
    findById: async (id: string) => (id === user.id ? user : null),
  } as unknown as UsersService;

  beforeEach(() => {
    rows = new Map();
    user = {
      id: "user-1",
      email: "dev@stressforge.local",
      role: Role.USER,
      accountStatus: "active",
      displayName: "Dev",
      username: "dev",
      passwordHash: null,
      sessionsRevokedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as User;
    tokens = new TokenStore(new FakeRedisCacheService() as any);
    patService = new PatService(repoStub, usersStub, tokens);
  });

  it("maps routes to strict scopes and hard-blocks /auth/tokens, /admin, and /ai", () => {
    expect(requiredScopeForRequest("GET", "/v1/designs")).toBe("designs:read");
    expect(requiredScopeForRequest("GET", "/v1/simulation/catalog")).toBe("designs:read");
    expect(requiredScopeForRequest("POST", "/v1/designs/123/duplicate")).toBe("designs:write");
    expect(requiredScopeForRequest("POST", "/v1/simulation/preview")).toBe("simulation:run");
    expect(requiredScopeForRequest("POST", "/v1/designs/123/simulate")).toBe("simulation:run");
    expect(requiredScopeForRequest("GET", "/v1/region-lab/experiments")).toBe("region-lab:read");
    expect(requiredScopeForRequest("POST", "/v1/region-lab/experiments/123/runs")).toBe("region-lab:write");
    expect(requiredScopeForRequest("GET", "/v1/auth/me")).toBe("*");

    expect(requiredScopeForRequest("POST", "/v1/auth/tokens")).toBeNull();
    expect(requiredScopeForRequest("POST", "/v1/auth/password")).toBeNull();
    expect(requiredScopeForRequest("POST", "/v1/ai/chat")).toBeNull();
    expect(requiredScopeForRequest("GET", "/v1/admin/users")).toBeNull();
  });

  it("creates argon2-hashed sf_pat_ token, verifies in AuthGuard, enforces scopes, and blocks after revoke", async () => {
    const created = await patService.create(user.id, {
      name: "Codex Local",
      scopes: ["designs:read", "simulation:run"],
      expiresInDays: 30,
    });

    expect(created.token.startsWith("sf_pat_")).toBe(true);
    const stored = rows.get(created.id)!;
    expect(stored.tokenHash).not.toContain(created.token);

    const reflector = {
      getAllAndOverride: () => false,
    } as unknown as Reflector;
    const guard = new AuthGuard(reflector, new JwtService({ secret: "unused" }), tokens, patService);

    const makeCtx = (method: string, originalUrl: string, authHeader: string) => {
      const req: Record<string, unknown> = {
        method,
        originalUrl,
        headers: { authorization: authHeader },
      };
      const ctx = {
        getHandler: () => () => undefined,
        getClass: () => class {},
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext;
      return { ctx, req };
    };

    // Allowed: designs:read
    const okRead = makeCtx("GET", "/v1/designs", `Bearer ${created.token}`);
    await expect(guard.canActivate(okRead.ctx)).resolves.toBe(true);
    expect((okRead.req.user as { id: string }).id).toBe(user.id);

    // Allowed: simulation:run
    const okSim = makeCtx("POST", "/v1/simulation/preview", `Bearer ${created.token}`);
    await expect(guard.canActivate(okSim.ctx)).resolves.toBe(true);

    // Denied: missing designs:write scope
    const missingScope = makeCtx("PATCH", "/v1/designs/abc", `Bearer ${created.token}`);
    await expect(guard.canActivate(missingScope.ctx)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Denied: AI endpoint strictly blocked for all PATs
    const aiBlocked = makeCtx("POST", "/v1/ai/chat", `Bearer ${created.token}`);
    await expect(guard.canActivate(aiBlocked.ctx)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Denied: PAT cannot mint more PATs
    const patEscalation = makeCtx("POST", "/v1/auth/tokens", `Bearer ${created.token}`);
    await expect(guard.canActivate(patEscalation.ctx)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Revoke and verify immediate rejection
    await patService.revoke(user.id, created.id);
    const afterRevoke = makeCtx("GET", "/v1/designs", `Bearer ${created.token}`);
    await expect(guard.canActivate(afterRevoke.ctx)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
