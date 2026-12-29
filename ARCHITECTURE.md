# Tovam Backend — Architecture & Developer Guide

This document explains the structure, module connections, AI memory & summarization techniques, function calling (tool use) pipeline, and database persistence model of `tovam-backend`.

---

## 1. Tech Stack

- **Framework:** NestJS (TypeScript)
- **Database:** PostgreSQL (Neon) with TypeORM (`synchronize: false`, managed via migrations)
- **Auth:** JWT (`Passport` + `JwtAuthGuard`) & RBAC (`PermissionsGuard` + `RolesModule`)
- **Real-time:** WebSockets (`NotificationsGateway`) & Server-Sent Events (`AiController` streaming)
- **LLM Integration:** Custom multi-provider HTTP client (`src/modules/ai/providers/llm-client.ts`) supporting OpenAI-compatible, Anthropic, and Gemini formats.

---

## 2. Project Structure & Key Symbols

```text
src/
├── main.ts                                      # App bootstrap, global ValidationPipe, Swagger, CORS
├── app.module.ts                                # Root module: ConfigModule, TypeOrmModule, feature modules
├── health/
│   ├── health.module.ts
│   └── health.controller.ts                     # GET /health
├── database/
│   ├── data-source.ts                           # TypeORM CLI DataSource for migrations
│   ├── migrations/                              # Schema migrations (1765200000000..1765227000000)
│   └── seeds/seed-users.ts                      # Initial user/role seeding
└── modules/
    ├── ai/                                      # Core LLM orchestration, streaming, & tool execution
    │   ├── ai.module.ts
    │   ├── ai.controller.ts                     # chat, chatStream, refreshSummary, transcribeAudio
    │   ├── ai-providers.controller.ts           # AiProvidersController, AiProviderConfigsController
    │   ├── ai.service.ts                        # executeChat, buildSystemPrompt, executeTool, maybeRefreshSummary
    │   ├── ai-config.service.ts                 # Provider/model CRUD, decryption, priority/fallback queue
    │   ├── ai-provider-discovery.service.ts     # Fetches available models from provider APIs
    │   ├── ai-provider.registry.ts              # Built-in provider metadata & defaults
    │   ├── providers/llm-client.ts              # callLlmProvider, callLlmProviderStream
    │   ├── entities/
    │   │   ├── ai-provider-config.entity.ts     # Encrypted API keys, baseUrl, apiFormat
    │   │   └── ai-model.entity.ts               # Model name, priority, capabilities, quota snapshot
    │   ├── guards/rate-limit.guard.ts
    │   └── utils/                               # secret-crypto.util.ts, rate-limit.util.ts, url-security.util.ts
    ├── conversations/                           # Chat history & rolling summaries
    │   ├── conversations.module.ts
    │   ├── conversations.controller.ts
    │   ├── conversations.service.ts             # create, findOne, addMessage, getRecentMessages, getSummary, upsertSummary, getMessagesForSummarization
    │   └── entities/
    │       ├── conversation.entity.ts           # Conversation metadata & bound aiModelId/aiProviderConfigId
    │       ├── message.entity.ts                # Individual messages (user, assistant, tool)
    │       └── conversation-summary.entity.ts   # Rolling summary + coversUntilMessageId watermark
    ├── users/                                   # Users & persistent long-term user memories
    │   ├── users.module.ts
    │   ├── users.controller.ts
    │   ├── user-memories.controller.ts
    │   ├── users.service.ts
    │   ├── user-memories.service.ts             # findAll, findActiveForPrompt, create, update, remove
    │   └── entities/
    │       ├── user.entity.ts
    │       └── user-memory.entity.ts            # Persistent facts/preferences with importance & isActive
    ├── auth/                                    # JWT authentication & permission guards
    │   ├── auth.module.ts
    │   ├── auth.controller.ts
    │   ├── auth.service.ts
    │   ├── strategies/jwt.strategy.ts
    │   └── guards/                              # jwt-auth.guard.ts, permissions.guard.ts
    ├── roles/                                   # RBAC roles & role_permissions
    ├── tasks/                                   # User tasks CRUD (exposed to AI via tools)
    │   ├── tasks.service.ts                     # findAll, create, update, remove
    │   └── entities/task.entity.ts
    ├── expenses/                                # Expenses & multi-currency exchange rates (exposed to AI via tools)
    │   ├── expenses.service.ts                  # findAll, create, remove, findAllTypes, createType, removeType
    │   ├── exchange-rates.service.ts
    │   └── entities/                            # expense.entity.ts, exchange-rate.entity.ts
    ├── notifications/                           # Reminders & WebSocket gateway (notifications.gateway.ts)
    ├── settings/                                # Key-value user settings (user-setting.entity.ts)
    ├── lookups/                                 # App-wide lookup values (app-lookup.entity.ts)
    └── api-logs/                                # Outbound LLM request/response audit logs (api-log.entity.ts)
```

---

## 3. Module Connections

`AiModule` (`src/modules/ai/ai.module.ts`) is the central orchestrator. It imports:
- `ConversationsModule` → reads/writes `Conversation`, `Message`, and `ConversationSummary`.
- `UsersModule` → reads `UserMemory` via `UserMemoriesService`.
- `TasksModule` & `ExpensesModule` → executes user-requested actions during AI function calling.
- `ApiLogsModule` → records every LLM HTTP call (latency, status, redacted payloads, rate-limit headers).
- `AuthModule` → protects endpoints with `JwtAuthGuard`.

---

## 4. Memory & Context Techniques (Industry Jargon & Implementation)

To stay within LLM token limits while maintaining long-term continuity, the backend combines **three** memory layers in `AiService.executeChat()` (`src/modules/ai/ai.service.ts`):

### A. Short-Term Memory — *Sliding Context Window*
- **Jargon:** *Sliding Window*, *Recency Buffer*, *Short-Term Working Memory*.
- **How it works:** On every chat turn, `conversationsService.getRecentMessages(conversation.id, RECENT_MESSAGES_LIMIT)` fetches only the most recent `N` messages from the `messages` table.
- **Filtering:** Only `USER` and `ASSISTANT` messages with non-empty `content` are mapped into `historyMessages` and sent to the LLM.

### B. Episodic Compression — *Progressive / Rolling Summarization*
- **Jargon:** *Rolling Summarization*, *Progressive Summarization*, *Watermark-based Compaction*.
- **Database Table:** `conversation_summaries` (`ConversationSummary` entity in `src/modules/conversations/entities/conversation-summary.entity.ts`).
  - `summary` (`text`): The condensed narrative of earlier messages.
  - `coversUntilMessageId` (`uuid`, nullable): A **watermark** pointing to the last `Message` ID already folded into `summary`.
- **How it works (`AiService.maybeRefreshSummary`):**
  1. Fetches `existingSummary` via `conversationsService.getSummary(conversationId)`.
  2. Fetches only messages **after** `coversUntilMessageId` via `conversationsService.getMessagesForSummarization(...)`.
  3. When unsummarized messages reach `SUMMARY_TRIGGER_UNSUMMARIZED_COUNT` (or `force = true` via `refreshConversationSummary`), it takes the older slice (keeping `RECENT_MESSAGES_LIMIT` untouched for the sliding window).
  4. Sends `Previous summary + New messages` to the LLM with a summarization system prompt.
  5. Saves the merged summary and advances `coversUntilMessageId` via `conversationsService.upsertSummary(...)`.

### C. Long-Term Semantic / Profile Memory — *Persistent User Memory*
- **Jargon:** *Long-Term Memory (LTM)*, *User Profile Memory*, *Fact Injection*.
- **Database Table:** `user_memories` (`UserMemory` entity in `src/modules/users/entities/user-memory.entity.ts`).
  - `category` (`varchar(80)`), `content` (`text`), `importance` (`smallint`, default `3`), `isActive` (`boolean`), `sourceConversationId` (`uuid`).
- **How it works:** `userMemoriesService.findActiveForPrompt(userId, 10)` fetches the top 10 active memories ordered by `importance DESC, updatedAt DESC`.

### D. Context Injection — *System Prompt Assembly*
In `AiService.buildSystemPrompt(customPrompt, memories, summary)`:
1. Starts with `customPrompt` or `DEFAULT_SYSTEM_PROMPT`.
2. Appends `User memories:\n- [category] content` (if any).
3. Appends `Summary of earlier conversation:\n{summary}` (if any).

This assembled `systemPrompt` is sent alongside `baseMessages` (`[...historyMessages, { role: 'user', content: dto.message }]`) to the LLM.

---

## 5. Function Calling (Tool Use) Pipeline

Function calling lets the LLM invoke backend services (tasks, expenses, LLM fallback chain) in a multi-step **ReAct / Agentic Tool Loop**:

1. **Tool Schema Declaration:**
   - `PROJECT_TOOLS` in `src/modules/ai/ai.service.ts` defines JSON-schema tool specifications (e.g., `list_tasks`, `create_task`, `update_task`, `delete_task`, `list_expenses`, `create_expense`, `delete_expense`, `list_expense_types`, `create_expense_type`, `delete_expense_type`, `list_llm_fallback_chain`, `reorder_llm_fallback_chain`).
2. **Provider Normalization:**
   - `callLlmProvider` / `callLlmProviderStream` (`src/modules/ai/providers/llm-client.ts`) translates `PROJECT_TOOLS` and `attemptMessages` into the target provider's wire format (OpenAI `tools`, Anthropic `tools`, or Gemini `functionDeclarations`).
3. **Capability Detection & Fallback:**
   - `AiService.executeChat` iterates through `candidateConfigs` (from `resolveConfigQueue`, ordered by model priority).
   - If a model rejects tool calling (`"tool calling ... not supported"`), `persistToolCapability(false)` records `capabilities.tools = false` on `AiModel` and retries without tools.
4. **Iterative Execution Loop (`MAX_TOOL_ITERATIONS`):**
   - **Step 1:** Call `invokeProvider(toolsEnabled ? PROJECT_TOOLS : [])`.
   - **Step 2:** If `response.toolCalls` is empty, `finalReply = response.text` and the loop exits.
   - **Step 3:** Otherwise, push the assistant's `toolCalls` message onto `attemptMessages`, then for each `toolCall`:
     - Emit a stream status event (`onEvent?.({ type: 'status', tool: toolCall.name })`).
     - Run `this.executeTool(userId, toolCall.name, toolCall.arguments)`, which dispatches to `TasksService`, `ExpensesService`, or `AiConfigService`.
     - Append `{ role: 'tool', toolCallId, toolName, content: JSON.stringify(result) }` to `attemptMessages`.
   - **Step 4:** Repeat the loop so the LLM can observe the tool results and either call another tool or produce the final natural-language answer.

---

## 6. Database Persistence Summary

- **Conversations & Messages:** `conversations` (1) → `messages` (N) → `conversation_summaries` (1, with `covers_until_message_id` FK to `messages`).
- **User Memories:** `users` (1) → `user_memories` (N, optional `source_conversation_id` FK to `conversations`).
- **AI Configs & Models:** `ai_provider_configs` (encrypted API keys) (1) → `ai_models` (N, priority, capabilities, quota snapshot).
- **Audit & Observability:** `api_logs` records every LLM request/response, linked to `userId`, `conversationId`, `aiProviderConfigId`, and `aiModelId`.

