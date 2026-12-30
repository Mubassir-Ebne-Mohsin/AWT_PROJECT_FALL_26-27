import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags, ApiOkResponse, ApiExtraModels, getSchemaPath } from "@nestjs/swagger";
import { createZodDto } from "nestjs-zod";
import type { Request, Response } from "express";
import { CurrentUser } from "@/common/decorators";
import type { AuthUser } from "@/common/interfaces/auth-user.interface";
import { investigationModelCreateSchema, investigationModelReviewSchema, investigationModelRequestSchema } from "@/common/contracts/phase3/investigation-model-request.schema";
import { investigationRecordSchema } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { InvestigationModelService } from "./investigation-model.service";
export class InvestigationModelCreateDto extends createZodDto(investigationModelCreateSchema) {}
export class InvestigationModelReviewDto extends createZodDto(investigationModelReviewSchema) {}
export class InvestigationModelReceiptDto extends createZodDto(investigationModelRequestSchema) {}
export class InvestigationModelReviewedDto extends createZodDto(investigationRecordSchema) {}
@ApiExtraModels(InvestigationModelReceiptDto)
@ApiTags("experimental-ai-investigation-model") @ApiBearerAuth()
@Controller("ai/investigation-model")
export class InvestigationModelController {
 constructor(private readonly service: InvestigationModelService) {}
 @Get("readiness") @Header("Cache-Control", "no-store") readiness() { return this.service.readiness(); }
 @ApiOkResponse({ schema: { allOf: [{ $ref: getSchemaPath(InvestigationModelReceiptDto) }], nullable: true } }) @Get("requests/for-investigation/:id") @Header("Cache-Control", "no-store") latest(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) { return this.service.latest(user.id, id); }
 @ApiOkResponse({ type: InvestigationModelReceiptDto }) @Get("requests/:id") @Header("Cache-Control", "no-store") get(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) { return this.service.get(user.id, id); }
 @ApiOkResponse({ type: InvestigationModelReceiptDto }) @Post("requests") @HttpCode(200) @Header("Cache-Control", "no-store") async submit(@CurrentUser() user: AuthUser, @Body() dto: InvestigationModelCreateDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
  const abort = new AbortController(), close = () => { if (!res.writableFinished) abort.abort(); };
  res.on("close", close); if (req.socket.destroyed || res.destroyed) abort.abort();
  try { return await this.service.submit(user.id, dto, abort.signal); } finally { res.off("close", close); }
 }
 @ApiOkResponse({ type: InvestigationModelReviewedDto }) @Post("requests/:id/review") @HttpCode(200) @Header("Cache-Control", "no-store") review(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string, @Body() dto: InvestigationModelReviewDto) { return this.service.review(user.id, id, dto); }
}
