import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Optional,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService, TokenExpiredError } from "@nestjs/jwt";
import { IS_PUBLIC_KEY } from "@/common/decorators/public.decorator";
import { AppException } from "@/common/errors";
import { IRequest } from "@/common/interfaces/request.interface";
import { AccessTokenPayload } from "@/modules/auth/auth.types";
import {
  isPatToken,
  PatService,
  requiredScopeForRequest,
} from "@/modules/auth/pat.service";
import { TokenStore } from "@/modules/auth/token-store.service";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly tokens: TokenStore,
    @Optional() private readonly pats?: PatService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<IRequest>();
    const [scheme, token] = (req.headers.authorization ?? "").split(" ");
    if (scheme?.toLowerCase() !== "bearer" || !token) {
      throw new AppException("UNAUTHENTICATED", "You are not signed in");
    }

    if (isPatToken(token)) {
      if (!this.pats) {
        throw new AppException("UNAUTHENTICATED", "Personal access tokens are unavailable");
      }
      const verified = await this.pats.verify(token);
      const rawPath = req.originalUrl || req.url || "/";
      const needed = requiredScopeForRequest(req.method || "GET", rawPath);
      if (needed === null) {
        throw new AppException(
          "FORBIDDEN",
          "Personal access tokens are not permitted on this endpoint",
        );
      }
      if (needed !== "*" && !verified.scopes.includes(needed)) {
        throw new AppException(
          "FORBIDDEN",
          `Personal access token is missing required scope: ${needed}`,
        );
      }
      req.user = verified.user;
      return true;
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch (e) {
      if (e instanceof TokenExpiredError) {
        throw new AppException("SESSION_EXPIRED", "Your session has expired");
      }
      throw new AppException("UNAUTHENTICATED", "Invalid access token");
    }

    if (
      payload.typ !== "access" ||
      (await this.tokens.isAccessRevoked(payload.jti)) ||
      (await this.tokens.isUserBlocked(payload.sub))
    ) {
      throw new AppException("UNAUTHENTICATED", "Invalid access token");
    }
    // P4: a password change ended every session issued before it.
    const endedAt = await this.tokens.sessionsEndedAt(payload.sub);
    if (endedAt !== null && (payload.iat ?? 0) <= endedAt) {
      throw new AppException("UNAUTHENTICATED", "Invalid access token");
    }

    req.user = { id: payload.sub, email: payload.email, role: payload.role };
    return true;
  }
}
