import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { JwtService, TokenExpiredError } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { appConfig } from "@/config";
import { AppException } from "@/common/errors";
import { User } from "@/modules/users/entities/user.entity";
import { UsersService } from "@/modules/users/users.service";
import { TokenStore } from "@/modules/auth/token-store.service";
import {
  AccessTokenPayload,
  RefreshTokenPayload,
} from "@/modules/auth/auth.types";
import { LoginDto, RegisterDto } from "@/modules/auth/dto/auth.dto";
import { passwordChangeSchema } from "@/common/contracts/phase3/account.schema";

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: User;
}

const { env } = appConfig;

// Verified when the email is unknown so both failure paths cost the same time
// and return the same message (no account enumeration through login).
const DUMMY_HASH_PROMISE = argon2.hash("not-a-real-password");
const BAD_CREDENTIALS = "Incorrect email or password";

const secondsLeft = (exp: number) => exp - Math.floor(Date.now() / 1000);

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly tokens: TokenStore,
  ) {}

  async register(dto: RegisterDto): Promise<IssuedSession> {
    if (await this.users.findByEmail(dto.email)) {
      throw new AppException("VALIDATION_FAILED", "Validation failed", {
        fields: [
          { path: "email", message: "This email is already registered" },
        ],
      });
    }
    const user = await this.users.create({
      email: dto.email,
      displayName: dto.displayName,
      ...(dto.username ? { username: dto.username } : {}),
      passwordHash: await argon2.hash(dto.password),
    });
    return this.issue(user, randomUUID());
  }

  async login(dto: LoginDto): Promise<IssuedSession> {
    const user = await this.users.findByEmail(dto.email);
    const hash = user?.passwordHash ?? (await DUMMY_HASH_PROMISE);
    const ok = await argon2.verify(hash, dto.password);
    if (!user || !user.passwordHash || !ok)
      throw new AppException("UNAUTHENTICATED", BAD_CREDENTIALS);
    // Said only after the password is right, so it cannot be used to find out which emails have accounts.
    if (user.accountStatus === "suspended") {
      throw new AppException("FORBIDDEN", "This account is suspended. Contact an administrator.", { reason: "ACCOUNT_SUSPENDED" });
    }
    return this.issue(user, randomUUID());
  }

  /**
   * P4: change the password of the signed-in account. The current password must be right; every other session ends
   * (refresh tokens through sessions_revoked_at, access tokens through the Redis marker); and this device gets a
   * brand-new session (issue() dates it after the cut-off, so the cut-off does not end it).
   */
  async changePassword(userId: string, raw: unknown): Promise<IssuedSession> {
    const parsed = passwordChangeSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AppException("VALIDATION_FAILED", "Validation failed", {
        fields: parsed.error.issues.map((i) => ({ path: String(i.path[0] ?? "newPassword"), message: i.message })),
      });
    }
    const user = await this.users.findById(userId);
    if (!user) throw new AppException("UNAUTHENTICATED", "You are not signed in");
    const bad = (path: string, message: string) => new AppException("VALIDATION_FAILED", "Validation failed", { fields: [{ path, message }] });
    if (!user.passwordHash || !(await argon2.verify(user.passwordHash, parsed.data.currentPassword))) throw bad("currentPassword", "Incorrect password");
    if (parsed.data.currentPassword === parsed.data.newPassword) throw bad("newPassword", "Choose a password you are not already using");
    const passwordHash = await argon2.hash(parsed.data.newPassword);
    const now = new Date();
    const cutoff = Math.floor(now.getTime() / 1000);
    await this.users.setPassword(userId, passwordHash, now);
    await this.tokens.endSessions(userId, cutoff, Math.max(env.JWT_ACCESS_TTL_SECONDS, 1));
    const fresh = await this.users.findById(userId);
    return this.issue(fresh ?? user, randomUUID());
  }

  /** Read-only family binding for a browser's OAuth transaction; normal refresh rotation keeps the family. */
  async socialSessionFamily(token: string | undefined, owner: string): Promise<string> {
    if (!token) throw new AppException("UNAUTHENTICATED", "Sign in again before managing login methods");
    const p = await this.verifyRefresh(token), user = await this.users.findById(owner);
    const cutoff = user?.sessionsRevokedAt ? Math.floor(new Date(user.sessionsRevokedAt).getTime()/1000) : null;
    if (p.sub !== owner || !user || user.accountStatus !== "active" || (cutoff !== null && (p.iat ?? 0) <= cutoff) || (await this.tokens.isFamilyRevoked(p.fam)) || (await this.tokens.isRefreshSpent(p.jti)))
      throw new AppException("UNAUTHENTICATED", "Sign in again before managing login methods");
    return p.fam;
  }

  /** Rotates the refresh token: the presented one is spent and a new pair is issued. */
  async refresh(refreshToken: string | undefined): Promise<IssuedSession> {
    if (!refreshToken) {
      throw new AppException("UNAUTHENTICATED", "You are not signed in");
    }
    const payload = await this.verifyRefresh(refreshToken);
    const ttl = secondsLeft(payload.exp);

    if (await this.tokens.isFamilyRevoked(payload.fam)) {
      throw new AppException("SESSION_EXPIRED", "Your session has expired");
    }
    // Do fallible database work before spending the credential. Otherwise a
    // recoverable database outage turns the next retry into a replay revocation.
    const user = await this.users.findById(payload.sub);
    if (!user)
      throw new AppException("UNAUTHENTICATED", "You are not signed in");
    // A suspended account, or a session started before an Admin ended all sessions, must sign in again.
    const endedAt = user.sessionsRevokedAt ? Math.floor(new Date(user.sessionsRevokedAt).getTime() / 1000) : null;
    if (user.accountStatus === "suspended" || (endedAt !== null && (payload.iat ?? 0) <= endedAt)) {
      throw new AppException("SESSION_EXPIRED", "Your session has expired");
    }
    if (!(await this.tokens.consumeRefresh(payload.jti, ttl))) {
      // A spent token came back: assume it was stolen and kill the whole chain.
      await this.tokens.revokeFamily(payload.fam, ttl);
      throw new AppException("SESSION_EXPIRED", "Your session has expired");
    }

    return this.issue(user, payload.fam, payload.exp);
  }

  /** Invalid credentials are harmless; failed revocation writes must remain retryable. */
  async logout(refreshToken?: string, accessToken?: string): Promise<void> {
    let refresh: RefreshTokenPayload | undefined;
    let access: AccessTokenPayload | undefined;
    if (refreshToken) {
      try {
        const payload = await this.jwt.verifyAsync<RefreshTokenPayload>(
          refreshToken,
          {
            secret: env.JWT_REFRESH_SECRET,
          },
        );
        if (payload.typ === "refresh") refresh = payload;
      } catch {
        /* An expired or malformed token has nothing left to revoke. */
      }
    }
    if (accessToken) {
      try {
        const payload =
          await this.jwt.verifyAsync<AccessTokenPayload>(accessToken);
        if (payload.typ === "access") access = payload;
      } catch {
        /* Already expired or invalid. */
      }
    }
    try {
      await Promise.all([
        refresh &&
          this.tokens.revokeFamily(refresh.fam, secondsLeft(refresh.exp)),
        access && this.tokens.revokeAccess(access.jti, secondsLeft(access.exp)),
      ]);
    } catch {
      throw new AppException(
        "UNAVAILABLE",
        "Sign out could not be confirmed. Please retry.",
      );
    }
  }

  private async verifyRefresh(token: string): Promise<RefreshTokenPayload> {
    try {
      const p = await this.jwt.verifyAsync<RefreshTokenPayload>(token, {
        secret: env.JWT_REFRESH_SECRET,
      });
      if (
        p.typ !== "refresh" ||
        p.ver !== 1 ||
        !p.sub ||
        !p.jti ||
        !p.fam ||
        !Number.isFinite(p.exp)
      ) {
        throw new Error("Invalid refresh claims");
      }
      return p;
    } catch (e) {
      if (e instanceof TokenExpiredError) {
        throw new AppException("SESSION_EXPIRED", "Your session has expired");
      }
      throw new AppException("UNAUTHENTICATED", "Invalid refresh token");
    }
  }

  async issue(
    user: User,
    family: string,
    // A family has an absolute lifetime. Rotation changes ids, never its deadline,
    // so no descendant can outlive a replay/logout revocation marker.
    refreshExpiresAt = Math.floor(Date.now() / 1000) +
      env.JWT_REFRESH_TTL_SECONDS,
  ): Promise<IssuedSession> {
    // Never future-date iat: another revocation in that second could miss it.
    // Wait at most one normal second, then re-check the account before issuing.
    const revokedAt = user.sessionsRevokedAt ? new Date(user.sessionsRevokedAt).getTime() : null;
    const delay = revokedAt === null ? 0 : (Math.floor(revokedAt / 1000) + 1) * 1000 - Date.now();
    if (delay > 2000) throw new AppException("UNAVAILABLE", "Session clock is out of sync. Please retry shortly.");
    if (delay > 0) {
      await new Promise<void>(resolve => setTimeout(resolve, delay));
      const fresh = await this.users.findById(user.id);
      if (!fresh || fresh.accountStatus === "suspended" ||
        (fresh.sessionsRevokedAt ? new Date(fresh.sessionsRevokedAt).getTime() : null) !== revokedAt)
        throw new AppException("SESSION_EXPIRED", "Your session has expired. Sign in again.");
      if (Date.now() <= (Math.floor(revokedAt! / 1000) + 1) * 1000 - 1)
        throw new AppException("UNAVAILABLE", "Session clock is out of sync. Please retry shortly.");
      user = fresh;
    }
    const accessPayload: Omit<AccessTokenPayload, "exp"> = {
      typ: "access",
      sub: user.id,
      email: user.email,
      role: user.role,
      jti: randomUUID(),
    };
    const refreshPayload: RefreshTokenPayload = {
      ver: 1,
      typ: "refresh",
      sub: user.id,
      jti: randomUUID(),
      fam: family,
      exp: refreshExpiresAt,
    };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(accessPayload, {
        expiresIn: env.JWT_ACCESS_TTL_SECONDS,
      }),
      this.jwt.signAsync(refreshPayload, {
        secret: env.JWT_REFRESH_SECRET,
      }),
    ]);
    return {
      accessToken,
      expiresIn: env.JWT_ACCESS_TTL_SECONDS,
      refreshToken,
      refreshExpiresIn: Math.max(0, secondsLeft(refreshExpiresAt)),
      user,
    };
  }
}
