import { Injectable, Logger, Optional } from '@nestjs/common';
import { ApiLogsService } from '../api-logs/api-logs.service';
import { ConversationsService } from '../conversations/conversations.service';
import { ConversationSummary } from '../conversations/entities/conversation-summary.entity';
import { MessageRole } from '../conversations/entities/message.entity';
import { TaskStatus } from '../tasks/entities/task.entity';
import { TasksService } from '../tasks/tasks.service';
import { UserMemoriesService } from '../users/user-memories.service';
import { AiConfigService, DecryptedAiConfig } from './ai-config.service';
import { AiChatDto } from './dto/ai-chat.dto';
import {
  callLlmProvider,
  FetchLike,
  LlmMessage,
  LlmToolDefinition,
} from './providers/llm-client';
import { parseRateLimitHeaders } from './utils/rate-limit.util';

const DEFAULT_SYSTEM_PROMPT =
  'You are the AI assistant for this personal assistant project. You can inspect, create, update, and delete tasks using the provided tools. Be concise and confirm any changes you make.';

const MAX_TOOL_ITERATIONS = 5;
const RECENT_MESSAGES_LIMIT = 15;
const SUMMARY_TRIGGER_UNSUMMARIZED_COUNT = 20;

const PROJECT_TOOLS: LlmToolDefinition[] = [
  {
    name: 'list_tasks',
    description: 'List all tasks in the project ordered by newest first.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'create_task',
    description: 'Create a new task in the project.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title (max 180 chars)' },
        description: { type: 'string', description: 'Optional task description' },
        dueAt: { type: 'string', description: 'Optional ISO-8601 due date' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task by ID.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID' },
        title: { type: 'string' },
        description: { type: 'string' },
        status: {
          type: 'string',
          enum: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.DONE],
        },
        dueAt: { type: 'string', description: 'ISO-8601 due date' },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task by ID.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID' },
      },
      required: ['id'],
    },
  },
];

export interface AiChatResponse {
  conversationId: string;
  aiProviderConfigId: string;
  provider: string;
  model: string;
  reply: string;
  executedTools: string[];
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private fetchFn: FetchLike = fetch;

  constructor(
    private readonly aiConfigService: AiConfigService,
    private readonly tasksService: TasksService,
    private readonly conversationsService: ConversationsService,
    private readonly userMemoriesService: UserMemoriesService,
    @Optional() private readonly apiLogsService?: ApiLogsService,
  ) {}

  setFetchForTesting(fetchFn: FetchLike): void {
    this.fetchFn = fetchFn;
  }

  private async resolveConfig(
    userId: string,
    dto: Pick<AiChatDto, 'aiProviderConfigId' | 'provider'>,
    conversationConfigId?: string | null,
  ): Promise<DecryptedAiConfig> {
    if (dto.aiProviderConfigId) {
      return this.aiConfigService.getDecryptedConfigById(
        userId,
        dto.aiProviderConfigId,
      );
    }
    if (!dto.provider && conversationConfigId) {
      try {
        return await this.aiConfigService.getDecryptedConfigById(
          userId,
          conversationConfigId,
        );
      } catch {
        // Fall back to user's active config if the saved conversation config was deleted.
      }
    }
    return this.aiConfigService.getActiveDecryptedConfig(userId, dto.provider);
  }

  async chat(userId: string, dto: AiChatDto): Promise<AiChatResponse> {
    const existingConversation = dto.conversationId
      ? await this.conversationsService.findOne(userId, dto.conversationId)
      : null;

    const config = await this.resolveConfig(
      userId,
      dto,
      existingConversation?.aiProviderConfigId,
    );

    const conversation = existingConversation
      ? existingConversation
      : await this.conversationsService.create(userId, {
          title: dto.message.trim().slice(0, 80) || 'New Conversation',
          aiProviderConfigId: config.id,
        });

    if (
      existingConversation &&
      dto.aiProviderConfigId &&
      existingConversation.aiProviderConfigId !== config.id
    ) {
      await this.conversationsService.update(userId, conversation.id, {
        aiProviderConfigId: config.id,
      });
    }

    const [summary, recentMessages, activeMemories] = await Promise.all([
      this.conversationsService.getSummary(conversation.id),
      this.conversationsService.getRecentMessages(
        conversation.id,
        RECENT_MESSAGES_LIMIT,
      ),
      this.userMemoriesService.findActiveForPrompt(userId, 10),
    ]);

    const historyMessages: LlmMessage[] = recentMessages
      .filter(
        (m) =>
          (m.role === MessageRole.USER || m.role === MessageRole.ASSISTANT) &&
          Boolean(m.content),
      )
      .map((m) => ({
        role: m.role === MessageRole.ASSISTANT ? 'assistant' : 'user',
        content: m.content!,
      }));

    if (!historyMessages.length && dto.history?.length) {
      for (const item of dto.history) {
        historyMessages.push({ role: item.role, content: item.content });
      }
    }

    await this.conversationsService.addMessage({
      conversationId: conversation.id,
      role: MessageRole.USER,
      content: dto.message,
      provider: config.provider,
      model: config.model,
    });

    const messages: LlmMessage[] = [
      ...historyMessages,
      { role: 'user', content: dto.message },
    ];

    const systemPrompt = this.buildSystemPrompt(
      dto.systemPrompt,
      activeMemories.map((m) =>
        m.category ? `[${m.category}] ${m.content}` : m.content,
      ),
      summary?.summary,
    );

    const executedTools: string[] = [];
    let finalReply = 'Reached the maximum number of tool execution steps.';

    let toolsEnabled = config.capabilities?.tools !== false;
    let capabilities = config.capabilities ?? null;
    const persistToolCapability = async (supported: boolean) => {
      if (capabilities?.tools === supported) {
        return;
      }
      capabilities = { ...(capabilities ?? {}), tools: supported };
      try {
        await this.aiConfigService.updateCapabilities(config.id, {
          tools: supported,
        });
      } catch (err) {
        this.logger.warn(
          `Failed to persist tool capability for config ${config.id}: ${
            err instanceof Error ? err.message : 'unknown error'
          }`,
        );
      }
    };

    const onLog = (log: any) => {
      const snapshot = parseRateLimitHeaders(
        log?.responseHeaders,
        log?.responseStatus,
      );
      if (snapshot) {
        void this.aiConfigService
          .updateQuotaSnapshot(config.id, snapshot)
          .catch(() => undefined);
      }
      return this.apiLogsService?.record({
        userId,
        conversationId: conversation.id,
        aiProviderConfigId: config.id,
        provider: config.provider,
        model: config.model,
        ...log,
      });
    };

    for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
      let response;
      try {
        response = await callLlmProvider(
          {
            provider: config.provider,
            model: config.model,
            apiKey: config.apiKey,
            baseUrl: config.baseUrl,
            apiFormat: config.apiFormat,
            systemPrompt,
            messages,
            tools: toolsEnabled ? PROJECT_TOOLS : [],
            onLog,
          },
          this.fetchFn,
        );
        if (toolsEnabled && capabilities?.tools === undefined) {
          await persistToolCapability(true);
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (
          toolsEnabled &&
          (msg.includes('tool calling') || msg.includes('tool_use')) &&
          msg.includes('not supported')
        ) {
          toolsEnabled = false;
          await persistToolCapability(false);
          response = await callLlmProvider(
            {
              provider: config.provider,
              model: config.model,
              apiKey: config.apiKey,
              baseUrl: config.baseUrl,
              apiFormat: config.apiFormat,
              systemPrompt,
              messages,
              tools: [],
              onLog,
            },
            this.fetchFn,
          );
        } else {
          throw error;
        }
      }

      if (!response.toolCalls.length) {
        finalReply = response.text;
        break;
      }

      messages.push({
        role: 'assistant',
        content: response.text,
        toolCalls: response.toolCalls,
      });

      for (const toolCall of response.toolCalls) {
        executedTools.push(toolCall.name);
        const result = await this.executeTool(
          userId,
          toolCall.name,
          toolCall.arguments,
        );
        messages.push({
          role: 'tool',
          toolCallId: toolCall.id,
          toolName: toolCall.name,
          content: JSON.stringify(result),
        });
      }
    }

    await this.conversationsService.addMessage({
      conversationId: conversation.id,
      role: MessageRole.ASSISTANT,
      content: finalReply,
      provider: config.provider,
      model: config.model,
      metadata: executedTools.length ? { executedTools } : null,
    });

    await this.aiConfigService.touchLastUsed(config.id);
    await this.maybeRefreshSummary(userId, conversation.id, config, false);

    return {
      conversationId: conversation.id,
      aiProviderConfigId: config.id,
      provider: config.provider,
      model: config.model,
      reply: finalReply,
      executedTools,
    };
  }

  async refreshConversationSummary(
    userId: string,
    conversationId: string,
  ): Promise<ConversationSummary | null> {
    const conversation = await this.conversationsService.findOne(
      userId,
      conversationId,
    );
    const config = await this.resolveConfig(
      userId,
      {},
      conversation.aiProviderConfigId,
    );
    return this.maybeRefreshSummary(userId, conversation.id, config, true);
  }

  private async maybeRefreshSummary(
    _userId: string,
    conversationId: string,
    config: DecryptedAiConfig,
    force: boolean,
  ): Promise<ConversationSummary | null> {
    try {
      const existingSummary =
        await this.conversationsService.getSummary(conversationId);
      const unsummarized =
        await this.conversationsService.getMessagesForSummarization(
          conversationId,
          existingSummary?.coversUntilMessageId ?? null,
        );

      const minCount = force ? 1 : SUMMARY_TRIGGER_UNSUMMARIZED_COUNT;
      if (unsummarized.length < minCount) {
        return existingSummary;
      }

      // When auto-summarizing, keep the most recent window unsummarized.
      const toSummarize = force
        ? unsummarized
        : unsummarized.slice(0, unsummarized.length - RECENT_MESSAGES_LIMIT);

      if (!toSummarize.length) {
        return existingSummary;
      }

      const transcript = toSummarize
        .filter((m) => Boolean(m.content))
        .map((m) => `${m.role}: ${m.content}`)
        .join('\n');

      if (!transcript) {
        return existingSummary;
      }

      const prompt = existingSummary?.summary
        ? `Previous summary:\n${existingSummary.summary}\n\nNew messages to merge:\n${transcript}`
        : `Conversation messages to summarize:\n${transcript}`;

      const result = await callLlmProvider(
        {
          provider: config.provider,
          model: config.model,
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          apiFormat: config.apiFormat,
          systemPrompt:
            'Summarize the conversation concisely, preserving key facts, decisions, user preferences, and open tasks.',
          messages: [{ role: 'user', content: prompt }],
          tools: [],
          onLog: (log) =>
            this.apiLogsService?.record({
              userId: config.userId,
              conversationId,
              aiProviderConfigId: config.id,
              provider: config.provider,
              model: config.model,
              ...log,
            }),
        },
        this.fetchFn,
      );

      const lastMessage = toSummarize[toSummarize.length - 1];
      return await this.conversationsService.upsertSummary(
        conversationId,
        result.text.trim(),
        lastMessage.id,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to refresh summary for conversation ${conversationId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private buildSystemPrompt(
    customPrompt: string | undefined,
    memories: string[],
    summary?: string | null,
  ): string {
    const parts: string[] = [customPrompt?.trim() || DEFAULT_SYSTEM_PROMPT];
    if (memories.length) {
      parts.push(`User memories:\n- ${memories.join('\n- ')}`);
    }
    if (summary) {
      parts.push(`Summary of earlier conversation:\n${summary}`);
    }
    return parts.join('\n\n');
  }

  private async executeTool(
    userId: string,
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    try {
      switch (name) {
        case 'list_tasks':
          return await this.tasksService.findAll(userId);
        case 'create_task':
          return await this.tasksService.create(userId, {
            title: String(args.title ?? ''),
            description:
              typeof args.description === 'string' ? args.description : undefined,
            dueAt: typeof args.dueAt === 'string' ? args.dueAt : undefined,
          });
        case 'update_task':
          return await this.tasksService.update(userId, String(args.id ?? ''), {
            title: typeof args.title === 'string' ? args.title : undefined,
            description:
              typeof args.description === 'string' ? args.description : undefined,
            status:
              typeof args.status === 'string'
                ? (args.status as TaskStatus)
                : undefined,
            dueAt: typeof args.dueAt === 'string' ? args.dueAt : undefined,
          });
        case 'delete_task':
          await this.tasksService.remove(userId, String(args.id ?? ''));
          return { deleted: true, id: args.id };
        default:
          return { error: `Unknown tool: ${name}` };
      }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Tool execution failed',
      };
    }
  }
}
