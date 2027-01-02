import { Global, Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";
import { appConfig } from "@/config";
import { UsersModule } from "@/modules/users/users.module";
import { AuthController } from "@/modules/auth/auth.controller";
import { AuthService } from "@/modules/auth/auth.service";
import { PersonalAccessToken } from "@/modules/auth/entities/personal-access-token.entity";
import { PatController } from "@/modules/auth/pat.controller";
import { PatService } from "@/modules/auth/pat.service";
import { TokenStore } from "@/modules/auth/token-store.service";

// Global so the app-wide AuthGuard can resolve JwtService, TokenStore, and PatService.
@Global()
@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([PersonalAccessToken]),
    // Default secret signs access tokens; refresh tokens pass their own secret.
    JwtModule.register({ secret: appConfig.env.JWT_ACCESS_SECRET }),
  ],
  controllers: [AuthController, PatController],
  providers: [AuthService, TokenStore, PatService],
  exports: [JwtModule, TokenStore, AuthService, PatService],
})
export class AuthModule {}
