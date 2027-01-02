import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "@/common/decorators";
import { AuthUser } from "@/common/interfaces/auth-user.interface";
import { PatScope } from "@/modules/auth/entities/personal-access-token.entity";
import { PatService } from "@/modules/auth/pat.service";

interface CreateTokenBody {
  name?: string;
  scopes?: PatScope[];
  expiresInDays?: number | null;
}

@ApiTags("auth")
@ApiBearerAuth()
@Controller("auth/tokens")
export class PatController {
  constructor(private readonly pats: PatService) {}

  @Post()
  async create(
    @CurrentUser() current: AuthUser,
    @Body() body: CreateTokenBody,
  ) {
    return this.pats.create(current.id, {
      name: String(body?.name ?? ""),
      scopes: Array.isArray(body?.scopes) ? body.scopes : [],
      expiresInDays: body?.expiresInDays ?? null,
    });
  }

  @Get()
  async list(@CurrentUser() current: AuthUser) {
    return this.pats.listForUser(current.id);
  }

  @Delete(":id")
  @HttpCode(200)
  async revoke(
    @CurrentUser() current: AuthUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ) {
    return this.pats.revoke(current.id, id);
  }
}
