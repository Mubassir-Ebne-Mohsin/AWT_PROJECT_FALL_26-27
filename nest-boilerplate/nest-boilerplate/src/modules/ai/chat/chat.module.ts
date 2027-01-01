import { Module } from "@nestjs/common";
import { appConfig } from "@/config";
import { chatSettings } from "@/config/chat.settings";
import { ChatController } from "./chat.controller";
import { ChatQuota } from "./chat-quota";
import { CHAT_SETTINGS, CHAT_TRANSPORT, ChatService, type ChatSettings } from "./chat.service";
import { createGeminiChatTransport } from "./gemini-chat.transport";

@Module({
  controllers: [ChatController],
  providers: [
    ChatService,
    ChatQuota,
    {
      provide: CHAT_SETTINGS,
      useFactory: (): ChatSettings => ({
        ...chatSettings(appConfig.env),
        userLimit: appConfig.env.AI_CHAT_USER_DAILY_LIMIT,
        projectLimit: appConfig.env.AI_CHAT_PROJECT_DAILY_LIMIT,
      }),
    },
    // Fail-closed: returns null unless AI_ENABLED, AI_CHAT_ENABLED, AI_CHAT_LIVE_ENABLED,
    // and valid server-only Gemini credentials/model are all enabled.
    {
      provide: CHAT_TRANSPORT,
      useFactory: () => createGeminiChatTransport(appConfig.env),
    },
  ],
})
export class ChatModule {}
