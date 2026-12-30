import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto } from "nestjs-zod";
import type { Request, Response } from "express";
import { CurrentUser } from "@/common/decorators";
import type { AuthUser } from "@/common/interfaces/auth-user.interface";
import { investigationCreateSchema, investigationPlanRequestSchema, investigationExecuteSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { InvestigationService } from "./investigation.service";
export class InvestigationCreateDto extends createZodDto(investigationCreateSchema) {}
export class InvestigationPlanDto extends createZodDto(investigationPlanRequestSchema) {}
export class InvestigationExecuteDto extends createZodDto(investigationExecuteSchema) {}
@ApiTags("experimental-ai-investigation")
@ApiBearerAuth()
@Controller("ai/investigations")
export class InvestigationController {
  constructor(private readonly service: InvestigationService) {}
  @Post() @HttpCode(200) create(@CurrentUser() user: AuthUser, @Body() dto: InvestigationCreateDto) { return this.service.create(user.id, dto); }
  @Get() list(@CurrentUser() user: AuthUser) { return this.service.list(user.id); }
  @Get(":id") get(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) { return this.service.get(user.id, id); }
  @Post(":id/plan") @HttpCode(200) plan(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string, @Body() dto: InvestigationPlanDto) { return this.service.savePlan(user.id, id, dto); }
  @Post(":id/cancel") @HttpCode(200) cancel(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) { return this.service.cancel(user.id, id); }
  @Post(":id/execute") @HttpCode(200) async execute(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: InvestigationExecuteDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const abort = new AbortController();
    const close = () => { if (!res.writableFinished) abort.abort(); };
    res.on("close", close); if (req.socket.destroyed || res.destroyed) abort.abort();
    try { return await this.service.execute(user.id, id, dto, abort.signal); }
    finally { res.off("close", close); }
  }
}
