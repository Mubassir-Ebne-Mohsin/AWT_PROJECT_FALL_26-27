import { Body, Controller, Get, Header, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { createZodDto } from "nestjs-zod";
import { CurrentUser } from "@/common/decorators";
import { chatRequestSchema } from "@/common/contracts/phase3/ai-chat.schema";
import type { AuthUser } from "@/common/interfaces/auth-user.interface";
import { ChatService } from "./chat.service";

export class ChatRequestDto extends createZodDto(chatRequestSchema) {}

@ApiTags("experimental-ai")
@ApiBearerAuth()
@Controller("ai/chat")
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get("status")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  status() {
    return this.chat.status();
  }

  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async ask(@CurrentUser() user: AuthUser, @Body() body: ChatRequestDto,
    @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const abort = new AbortController();
    const close = () => { if (!res.writableFinished) abort.abort(); };
    res.once("close", close);
    if (req.socket.destroyed || res.destroyed) abort.abort();
    try {
      return await this.chat.ask(user.id, body, abort.signal);
    } finally {
      res.off("close", close);
    }
  }
}
