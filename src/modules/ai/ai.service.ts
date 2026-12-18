import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ApiLogsService } from '../api-logs/api-logs.service';
import { ConversationsService } from '../conversations/conversations.service';
import { ConversationSummary } from '../conversations/entities/conversation-summary.entity';
import { MessageRole } from '../conversations/entities/message.entity';
import { TaskStatus } from '../tasks/entities/task.entity';
import { TasksService } from '../tasks/tasks.service';
import { EXPENSE_PERIODS, ExpensePeriod } from '../expenses/dto/expense-query.dto';
import { ExpensesService } from '../expenses/expenses.service';
import {
  SUPPORTED_CURRENCIES,
  SupportedCurrency,
} from '../settings/entities/user-setting.entity';
import { UserMemoriesService } from '../users/user-memories.service';
import { AiConfigService, DecryptedAiConfig } from './ai-config.service';
import { getProviderMetadata } from './ai-provider.registry';
import { AiProvider } from './entities/ai-provider-config.entity';
import { AiChatDto } from './dto/ai-chat.dto';
import {
  callLlmProvider,
  callLlmProviderStream,
  FetchLike,
  LlmMessage,
  LlmToolDefinition,
} from './providers/llm-client';

export type AiStreamEvent =
  | {
      type: 'meta';
      conversationId: string;
      aiModelId: string;
      provider: string;
      model: string;
    }
  | { type: 'delta'; text: string }
  | { type: 'status'; tool: string }
  | { type: 'done'; response: AiChatResponse }
  | { type: 'error'; message: string };
import { parseRateLimitHeaders } from './utils/rate-limit.util';

const DEFAULT_SYSTEM_PROMPT =
  'You are the AI assistant for this personal assistant project. You can inspect, create, update, and delete tasks and expenses (including custom expense types), and inspect or reorder the user\'s LLM fallback chain using the provided tools. Be concise and confirm any changes you make.';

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
  {
    name: 'list_expenses',
    description: 'List expenses for a given time period (defaults to current month).',
    parameters: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: [...EXPENSE_PERIODS],
          description: 'Time period filter: day, month, last_month, year, or all',
        },
      },
    },
  },
  {
    name: 'create_expense',
    description:
      'Create a new expense. Automatically finds or creates the custom expense type by name.',
    parameters: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Expense description (max 500 chars)',
        },
        amount: {
          type: 'number',
          description: 'Expense amount (positive number)',
        },
        currency: {
          type: 'string',
          enum: [...SUPPORTED_CURRENCIES],
          description: 'Optional 3-letter currency code (defaults to user settings currency)',
        },
        typeName: {
          type: 'string',
          description: 'Custom expense type/category name (e.g. Food, Travel, Rent)',
        },
        expenseDate: {
          type: 'string',
          description: 'Expense date in YYYY-MM-DD format (defaults to today)',
        },
      },
      required: ['description', 'amount', 'typeName'],
    },
  },
  {
    name: 'delete_expense',
    description: 'Delete an expense by ID.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Expense UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_expense_types',
    description: 'List all custom expense types defined by the user.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'create_expense_type',
    description: 'Add a new custom expense type.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Custom expense type name (max 80 chars)' },
      },
      required: ['name'],
    },
  },
  {
    name: 'delete_expense_type',
    description: 'Remove a custom expense type by ID.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Expense type UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_llm_fallback_chain',
    description:
      'List all configured LLM models for the user in their current fallback queue order (order 1 / priority 0 is tried first).',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'reorder_llm_fallback_chain',
    description:
      'Reorder the user\'s LLM fallback chain by providing the model UUIDs in the desired priority order (first ID = highest priority).',
    parameters: {
      type: 'object',
      properties: {
        orderedIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Array of AI model UUIDs in desired fallback order (first item becomes priority #1).',
        },
      },
      required: ['orderedIds'],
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
  title?: string;
}

export interface AiTranscribeResponse {
  text: string;
  provider: string;
  model: string;
}

export interface UploadedAudioFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private fetchFn: FetchLike = fetch;
  private timeoutMs?: number;

  constructor(
    private readonly aiConfigService: AiConfigService,
    private readonly tasksService: TasksService,
    private readonly conversationsService: ConversationsService,
    private readonly userMemoriesService: UserMemoriesService,
    @Optional() private readonly apiLogsService?: ApiLogsService,
    @Optional() private readonly expensesService?: ExpensesService,
  ) {}

  setFetchForTesting(fetchFn: FetchLike): void {
    this.fetchFn = fetchFn;
  }

  setTimeoutForTesting(timeoutMs: number): void {
    this.timeoutMs = timeoutMs;
  }

  private async resolveConfigQueue(
    userId: string,
    dto: Pick<AiChatDto, 'aiModelId' | 'aiProviderConfigId' | 'provider'>,
    conversationModelId?: string | null,
  ): Promise<DecryptedAiConfig[]> {
    const requestedModelId = dto.aiModelId ?? dto.aiProviderConfigId;
    if (typeof this.aiConfigService.getFallbackQueueConfigs === 'function') {
      return this.aiConfigService.getFallbackQueueConfigs(
        userId,
        requestedModelId,
        dto.provider,
      );
    }

    return [
      await this.resolveConfig(userId, dto, conversationModelId),
    ];
  }

  private async resolveConfig(
    userId: string,
    dto: Pick<AiChatDto, 'aiModelId' | 'aiProviderConfigId' | 'provider'>,
    conversationModelId?: string | null,
  ): Promise<DecryptedAiConfig> {
    const requestedModelId = dto.aiModelId ?? dto.aiProviderConfigId;
    if (requestedModelId) {
      return this.aiConfigService.getDecryptedConfigById(
        userId,
        requestedModelId,
      );
    }
    if (!dto.provider && conversationModelId) {
      try {
        return await this.aiConfigService.getDecryptedConfigById(
          userId,
          conversationModelId,
        );
      } catch {
        // Fall back to user's active config if the saved conversation model was deleted.
      }
    }
    return this.aiConfigService.getActiveDecryptedConfig(userId, dto.provider);
  }

  async chat(userId: string, dto: AiChatDto): Promise<AiChatResponse> {
    return this.executeChat(userId, dto);
  }

  async chatStream(
    userId: string,
    dto: AiChatDto,
    onEvent: (event: AiStreamEvent) => void,
    abortSignal?: AbortSignal,
  ): Promise<AiChatResponse> {
    return this.executeChat(userId, dto, onEvent, abortSignal);
  }

  private async executeChat(
    userId: string,
    dto: AiChatDto,
    onEvent?: (event: AiStreamEvent) => void,
    abortSignal?: AbortSignal,
  ): Promise<AiChatResponse> {
    const existingConversation = dto.conversationId
      ? await this.conversationsService.findOne(userId, dto.conversationId)
      : null;

    const candidateConfigs = await this.resolveConfigQueue(
      userId,
      dto,
      existingConversation?.aiModelId ?? existingConversation?.aiProviderConfigId,
    );
    const config = candidateConfigs[0];

    const conversation = existingConversation
      ? existingConversation
      : await this.conversationsService.create(userId, {
          title: dto.message.trim().slice(0, 80) || 'New Conversation',
          aiProviderConfigId: config.providerConfigId,
          aiModelId: config.id,
        });

    if (
      existingConversation &&
      (dto.aiModelId || dto.aiProviderConfigId) &&
      existingConversation.aiModelId !== config.id
    ) {
      await this.conversationsService.update(userId, conversation.id, {
        aiProviderConfigId: config.providerConfigId,
        aiModelId: config.id,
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

    const baseMessages: LlmMessage[] = [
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

    let activeConfig = config;
    const executedTools: string[] = [];
    let finalReply = 'Reached the maximum number of tool execution steps.';
    let wasCancelled = false;

    for (
      let candidateIdx = 0;
      candidateIdx < candidateConfigs.length;
      candidateIdx++
    ) {
      const candidate = candidateConfigs[candidateIdx];
      const hasMoreFallbacks = candidateIdx < candidateConfigs.length - 1;
      let hasEmittedDelta = false;
      let hasExecutedTools = false;
      let streamedText = '';
      const attemptMessages: LlmMessage[] = [...baseMessages];
      const attemptExecutedTools: string[] = [];

      onEvent?.({
        type: 'meta',
        conversationId: conversation.id,
        aiModelId: candidate.id,
        provider: candidate.provider,
        model: candidate.model,
      });

      let toolsEnabled = candidate.capabilities?.tools !== false;
      let capabilities = candidate.capabilities ?? null;
      const persistToolCapability = async (supported: boolean) => {
        if (capabilities?.tools === supported) {
          return;
        }
        capabilities = { ...(capabilities ?? {}), tools: supported };
        try {
          await this.aiConfigService.updateCapabilities(candidate.id, {
            tools: supported,
          });
        } catch (err) {
          this.logger.warn(
            `Failed to persist tool capability for config ${candidate.id}: ${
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
            .updateQuotaSnapshot(candidate.id, snapshot)
            .catch(() => undefined);
        }
        return this.apiLogsService?.record({
          userId,
          conversationId: conversation.id,
          aiProviderConfigId: candidate.providerConfigId,
          aiModelId: candidate.id,
          provider: candidate.provider,
          model: candidate.model,
          ...log,
        });
      };

      const invokeProvider = (tools: LlmToolDefinition[]) => {
        const payload = {
          provider: candidate.provider,
          model: candidate.model,
          apiKey: candidate.apiKey,
          baseUrl: candidate.baseUrl,
          apiFormat: candidate.apiFormat,
          systemPrompt,
          messages: attemptMessages,
          tools,
          onLog,
          ...(this.timeoutMs ? { timeoutMs: this.timeoutMs } : {}),
          ...(abortSignal ? { abortSignal } : {}),
          ...(onEvent
            ? {
                onTextDelta: (delta: string) => {
                  hasEmittedDelta = true;
                  streamedText += delta;
                  onEvent({ type: 'delta', text: delta });
                },
              }
            : {}),
        };
        return onEvent
          ? callLlmProviderStream(payload, this.fetchFn)
          : callLlmProvider(payload, this.fetchFn);
      };

      try {
        for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
          let response;
          try {
            response = await invokeProvider(toolsEnabled ? PROJECT_TOOLS : []);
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
              response = await invokeProvider([]);
            } else {
              throw error;
            }
          }

          if (!response.toolCalls.length) {
            finalReply = response.text;
            break;
          }

          attemptMessages.push({
            role: 'assistant',
            content: response.text,
            toolCalls: response.toolCalls,
          });

          for (const toolCall of response.toolCalls) {
            hasExecutedTools = true;
            attemptExecutedTools.push(toolCall.name);
            onEvent?.({ type: 'status', tool: toolCall.name });
            const result = await this.executeTool(
              userId,
              toolCall.name,
              toolCall.arguments,
            );
            attemptMessages.push({
              role: 'tool',
              toolCallId: toolCall.id,
              toolName: toolCall.name,
              content: JSON.stringify(result),
            });
          }
        }

        activeConfig = candidate;
        executedTools.push(...attemptExecutedTools);
        break;
      } catch (error) {
        if (abortSignal?.aborted) {
          wasCancelled = true;
          activeConfig = candidate;
          executedTools.push(...attemptExecutedTools);
          finalReply = streamedText;
          break;
        }
        if (hasMoreFallbacks && !hasEmittedDelta && !hasExecutedTools) {
          this.logger.warn(
            `Model ${candidate.provider}/${candidate.model} failed (${
              error instanceof Error ? error.message : 'unknown error'
            }); falling back to next model in queue.`,
          );
          continue;
        }
        throw error;
      }
    }

    if (!wasCancelled || finalReply.trim().length > 0) {
      const metadata =
        executedTools.length || wasCancelled
          ? {
              ...(executedTools.length ? { executedTools } : {}),
              ...(wasCancelled ? { cancelled: true } : {}),
            }
          : null;

      await this.conversationsService.addMessage({
        conversationId: conversation.id,
        role: MessageRole.ASSISTANT,
        content: finalReply,
        provider: activeConfig.provider,
        model: activeConfig.model,
        metadata,
      });
    }

    await this.aiConfigService.touchLastUsed(activeConfig.id);
    await this.maybeRefreshSummary(userId, conversation.id, activeConfig, false);
    const conversationTitle = !existingConversation
      ? await this.maybeGenerateConversationTitle(
          userId,
          conversation.id,
          conversation.title,
          dto.message,
          finalReply,
          activeConfig,
        )
      : existingConversation.title;

    const finalResponse: AiChatResponse = {
      conversationId: conversation.id,
      aiProviderConfigId: activeConfig.id,
      provider: activeConfig.provider,
      model: activeConfig.model,
      reply: finalReply,
      executedTools,
      title: conversationTitle,
    };
    onEvent?.({ type: 'done', response: finalResponse });
    return finalResponse;
  }

  private async maybeGenerateConversationTitle(
    userId: string,
    conversationId: string,
    fallbackTitle: string,
    userMessage: string,
    assistantReply: string,
    config: DecryptedAiConfig,
  ): Promise<string> {
    if (!assistantReply.trim()) {
      return fallbackTitle;
    }

    try {
      const result = await callLlmProvider(
        {
          provider: config.provider,
          model: config.model,
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          apiFormat: config.apiFormat,
          systemPrompt:
            'Generate a concise, meaningful 3 to 6 word title for this conversation based on the user message and assistant reply. Return ONLY the plain title text with no quotes, no markdown, and no trailing punctuation.',
          messages: [
            {
              role: 'user',
              content: `User: ${userMessage.trim().slice(0, 500)}\nAssistant: ${assistantReply.trim().slice(0, 500)}`,
            },
          ],
          tools: [],
          timeoutMs: this.timeoutMs ?? 8_000,
        },
        this.fetchFn,
      );

      const cleaned = result.text
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);

      if (!cleaned) {
        return fallbackTitle;
      }

      await this.conversationsService.update(userId, conversationId, {
        title: cleaned,
      });
      return cleaned;
    } catch (error) {
      this.logger.warn(
        `Failed to generate conversation title for ${conversationId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return fallbackTitle;
    }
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
        case 'list_expenses': {
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          const period =
            typeof args.period === 'string' &&
            (EXPENSE_PERIODS as readonly string[]).includes(args.period)
              ? (args.period as ExpensePeriod)
              : 'month';
          return await this.expensesService.findAll(userId, { period });
        }
        case 'create_expense': {
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          const typeName = String(args.typeName ?? 'General').trim() || 'General';
          const expenseType = await this.expensesService.findOrCreateTypeByName(
            userId,
            typeName,
          );
          const now = new Date();
          const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          const expenseDate =
            typeof args.expenseDate === 'string' && args.expenseDate.trim()
              ? args.expenseDate.trim().slice(0, 10)
              : today;
          const currency =
            typeof args.currency === 'string' &&
            (SUPPORTED_CURRENCIES as readonly string[]).includes(
              args.currency.toUpperCase(),
            )
              ? (args.currency.toUpperCase() as SupportedCurrency)
              : undefined;
          return await this.expensesService.create(userId, {
            description: String(args.description ?? ''),
            amount: Number(args.amount ?? 0),
            currency,
            expenseDate,
            expenseTypeId: expenseType.id,
          });
        }
        case 'delete_expense':
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          await this.expensesService.remove(userId, String(args.id ?? ''));
          return { deleted: true, id: args.id };
        case 'list_expense_types':
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          return await this.expensesService.findAllTypes(userId);
        case 'create_expense_type':
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          return await this.expensesService.createType(userId, {
            name: String(args.name ?? ''),
          });
        case 'delete_expense_type':
          if (!this.expensesService) {
            return { error: 'Expenses service is unavailable' };
          }
          await this.expensesService.removeType(userId, String(args.id ?? ''));
          return { deleted: true, id: args.id };
        case 'list_llm_fallback_chain': {
          const models = await this.aiConfigService.findAllModels(userId);
          return models.map((m, index) => ({
            id: m.id,
            order: index + 1,
            priority: m.priority,
            model: m.model,
            displayName: m.displayName,
            provider: m.provider,
            providerLabel: m.providerLabel,
            isEnabled: m.isEnabled,
            providerEnabled: m.providerEnabled,
          }));
        }
        case 'reorder_llm_fallback_chain': {
          const rawIds = Array.isArray(args.orderedIds) ? args.orderedIds : [];
          const requestedIds = Array.from(
            new Set(
              rawIds
                .filter((id): id is string => typeof id === 'string')
                .map((id) => id.trim())
                .filter(Boolean),
            ),
          );
          if (!requestedIds.length) {
            return { error: 'orderedIds must be a non-empty array of model IDs.' };
          }
          const currentModels = await this.aiConfigService.findAllModels(userId);
          const remainingIds = currentModels
            .map((m) => m.id)
            .filter((id) => !requestedIds.includes(id));
          const updated = await this.aiConfigService.reorderModels(userId, [
            ...requestedIds,
            ...remainingIds,
          ]);
          return updated.map((m, index) => ({
            id: m.id,
            order: index + 1,
            priority: m.priority,
            model: m.model,
            displayName: m.displayName,
            provider: m.provider,
            providerLabel: m.providerLabel,
            isEnabled: m.isEnabled,
            providerEnabled: m.providerEnabled,
          }));
        }
        default:
          return { error: `Unknown tool: ${name}` };
      }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Tool execution failed',
      };
    }
  }

  async transcribeAudio(
    userId: string,
    file: UploadedAudioFile | undefined,
    preferredConfigId?: string,
    preferredProvider?: string,
  ): Promise<AiTranscribeResponse> {
    if (!file || !file.buffer || file.size === 0) {
      throw new BadRequestException('Audio file is required');
    }

    const config = await this.aiConfigService.getTranscriptionConfig(
      userId,
      preferredConfigId,
      preferredProvider,
    );

    const metadata = getProviderMetadata(config.provider);
    const baseUrl = (config.baseUrl ?? metadata?.defaultBaseUrl ?? '').replace(
      /\/$/,
      '',
    );
    const transcriptionModel =
      config.provider === AiProvider.GROQ
        ? 'whisper-large-v3-turbo'
        : 'whisper-1';

    const formData = new FormData();
    const audioBlob = new Blob([new Uint8Array(file.buffer)], {
      type: file.mimetype || 'audio/webm',
    });
    formData.append(
      'file',
      audioBlob,
      file.originalname || 'recording.webm',
    );
    formData.append('model', transcriptionModel);

    const response = await this.fetchFn(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      this.logger.warn(
        `Audio transcription failed (${response.status}): ${errorText.slice(0, 200)}`,
      );
      throw new BadGatewayException(
        `Audio transcription failed (${response.status})`,
      );
    }

    const data = (await response.json()) as { text?: string };
    return {
      text: String(data.text ?? '').trim(),
      provider: config.provider,
      model: transcriptionModel,
    };
  }
}
