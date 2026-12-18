import { ForbiddenException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AiConfigService } from './ai-config.service';
import { AiService } from './ai.service';
import { AiModel } from './entities/ai-model.entity';
import {
  AiApiFormat,
  AiProvider,
  AiProviderConfig,
} from './entities/ai-provider-config.entity';
import { decryptSecret, encryptSecret, maskApiKey } from './utils/secret-crypto.util';

const TEST_MASTER_KEY = 'unit-test-master-key-32-chars-min';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('secret-crypto.util', () => {
  it('encrypts and decrypts secrets round-trip', () => {
    const raw = 'sk-test-secret-1234567890';
    const encrypted = encryptSecret(raw, TEST_MASTER_KEY);
    assert.notEqual(encrypted, raw);
    assert.equal(decryptSecret(encrypted, TEST_MASTER_KEY), raw);
  });

  it('rejects short master keys', () => {
    assert.throws(() => encryptSecret('secret-12345678', 'short'), /at least 16/);
  });

  it('masks API keys safely', () => {
    assert.equal(maskApiKey('sk-abcdef1234'), '****1234');
    assert.equal(maskApiKey('abc'), '****');
  });
});

describe('AiConfigService', () => {
  function createServiceWithStores(
    providerStore: AiProviderConfig[],
    modelStore: AiModel[],
  ) {
    const fakeProviderRepo = {
      find: async ({ where }: any = {}) =>
        providerStore
          .filter((item) => !where?.userId || item.userId === where.userId)
          .map((p) => ({
            ...p,
            models: modelStore.filter((m) => m.providerConfigId === p.id),
          })),
      findOne: async ({ where }: any) => {
        const found =
          providerStore.find((item) => {
            if (where?.id && item.id !== where.id) return false;
            if (where?.userId && item.userId !== where.userId) return false;
            return true;
          }) ?? null;
        if (!found) return null;
        return {
          ...found,
          models: modelStore.filter((m) => m.providerConfigId === found.id),
        };
      },
      create: (data: Partial<AiProviderConfig>) => ({
        id: `cfg-${providerStore.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entity: AiProviderConfig) => {
        const idx = providerStore.findIndex((p) => p.id === entity.id);
        if (idx >= 0) providerStore[idx] = entity;
        else providerStore.push(entity);
        return entity;
      },
      update: async () => undefined,
      remove: async (entity: AiProviderConfig) => {
        const idx = providerStore.findIndex((p) => p.id === entity.id);
        if (idx >= 0) providerStore.splice(idx, 1);
      },
    };

    let modelSeq = 1;
    const fakeModelRepo = {
      find: async ({ where }: any = {}) =>
        modelStore
          .filter((m) => {
            if (where?.userId && m.userId !== where.userId) return false;
            if (
              where?.providerConfigId &&
              m.providerConfigId !== where.providerConfigId
            )
              return false;
            if (where?.isEnabled !== undefined && m.isEnabled !== where.isEnabled)
              return false;
            return true;
          })
          .map((m) => ({
            ...m,
            providerConfig:
              providerStore.find((p) => p.id === m.providerConfigId) ??
              m.providerConfig,
          })),
      findOne: async ({ where }: any) => {
        const found =
          modelStore.find((m) => {
            if (where?.id && m.id !== where.id) return false;
            if (where?.userId && m.userId !== where.userId) return false;
            return true;
          }) ?? null;
        if (!found) return null;
        return {
          ...found,
          providerConfig:
            providerStore.find((p) => p.id === found.providerConfigId) ??
            found.providerConfig,
        };
      },
      update: async (criteria: any, partial: any) => {
        for (const item of modelStore) {
          const matchesId = criteria.id === undefined || item.id === criteria.id;
          const matchesUser =
            criteria.userId === undefined || item.userId === criteria.userId;
          const matchesActive =
            criteria.isActive === undefined || item.isActive === criteria.isActive;
          if (matchesId && matchesUser && matchesActive) {
            Object.assign(item, partial);
          }
        }
      },
      create: (data: Partial<AiModel>) => ({
        id: `mdl-${modelSeq++}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entityOrList: AiModel | AiModel[]) => {
        const items = Array.isArray(entityOrList) ? entityOrList : [entityOrList];
        for (const entity of items) {
          const idx = modelStore.findIndex((m) => m.id === entity.id);
          if (idx >= 0) modelStore[idx] = entity;
          else modelStore.push(entity);
        }
        return entityOrList;
      },
      remove: async (entityOrList: AiModel | AiModel[]) => {
        const items = Array.isArray(entityOrList) ? entityOrList : [entityOrList];
        for (const entity of items) {
          const idx = modelStore.findIndex((m) => m.id === entity.id);
          if (idx >= 0) modelStore.splice(idx, 1);
        }
      },
    };

    const fakeDataSource = {
      transaction: async (cb: (manager: any) => Promise<any>) =>
        cb({
          getRepository: (entity: any) =>
            entity === AiProviderConfig ? fakeProviderRepo : fakeModelRepo,
        }),
    };

    const fakeConfigService = {
      get: (key: string) =>
        key === 'AI_ENCRYPTION_KEY' ? TEST_MASTER_KEY : undefined,
    };

    const fakeUsersService = {
      findOne: async (id: string) => ({
        id,
        name: 'Test User',
        email: `${id}@example.com`,
      }),
    };

    return new AiConfigService(
      fakeProviderRepo as any,
      fakeModelRepo as any,
      fakeDataSource as any,
      fakeConfigService as any,
      fakeUsersService as any,
    );
  }

  it('creates one provider with multiple models and scopes per user', async () => {
    const providerStore: AiProviderConfig[] = [];
    const modelStore: AiModel[] = [];
    const service = createServiceWithStores(providerStore, modelStore);

    const created = await service.createProvider(USER_A, {
      provider: AiProvider.GROQ,
      label: 'Free Groq',
      apiKey: 'gsk-secret-key-9876',
      models: [
        { model: 'llama-3.3-70b-versatile', displayName: 'Llama 3.3 70B' },
        { model: 'allam-2-7b', displayName: 'Allam 2 7B' },
      ],
    });

    assert.equal(created.userId, USER_A);
    assert.equal(created.provider, AiProvider.GROQ);
    assert.equal(created.keyHint, '****9876');
    assert.equal(created.models.length, 2);
    assert.equal(created.models[0].isActive, true);
    assert.equal(created.models[0].priority, 0);
    assert.equal(created.models[1].priority, 1);
    assert.equal('encryptedApiKey' in created, false);

    const activeA = await service.getActiveDecryptedConfig(USER_A);
    assert.equal(activeA.apiKey, 'gsk-secret-key-9876');
    assert.equal(activeA.model, 'llama-3.3-70b-versatile');

    await assert.rejects(
      () => service.getActiveDecryptedConfig(USER_B),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('reorders fallback chain priorities across models', async () => {
    const providerStore: AiProviderConfig[] = [
      {
        id: 'cfg-1',
        userId: USER_A,
        user: undefined as any,
        provider: AiProvider.GROQ,
        label: 'Groq',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        encryptedApiKey: encryptSecret('gsk-secret-11111111', TEST_MASTER_KEY),
        keyHint: '****1111',
        isEnabled: true,
        quotaSnapshot: null,
        quotaUpdatedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    const modelStore: AiModel[] = [
      {
        id: 'mdl-1',
        userId: USER_A,
        user: undefined as any,
        providerConfigId: 'cfg-1',
        providerConfig: providerStore[0],
        model: 'model-a',
        displayName: 'Model A',
        isActive: true,
        isEnabled: true,
        priority: 0,
        capabilities: null,
        quotaSnapshot: null,
        quotaUpdatedAt: null,
        lastUsedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'mdl-2',
        userId: USER_A,
        user: undefined as any,
        providerConfigId: 'cfg-1',
        providerConfig: providerStore[0],
        model: 'model-b',
        displayName: 'Model B',
        isActive: false,
        isEnabled: true,
        priority: 1,
        capabilities: null,
        quotaSnapshot: null,
        quotaUpdatedAt: null,
        lastUsedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const service = createServiceWithStores(providerStore, modelStore);
    await service.reorderModels(USER_A, ['mdl-2', 'mdl-1']);
    assert.equal(modelStore.find((m) => m.id === 'mdl-2')?.priority, 0);
    assert.equal(modelStore.find((m) => m.id === 'mdl-1')?.priority, 1);
  });
});

describe('AiService', () => {
  it('executes project task tools for the authenticated user and returns final reply', async () => {
    const createdTasks: any[] = [];
    let requestedUserId: string | null = null;
    const fakeAiConfigService = {
      getActiveDecryptedConfig: async (userId: string) => {
        requestedUserId = userId;
        return {
          id: 'cfg-1',
          userId,
          provider: AiProvider.OPENAI,
          model: 'gpt-4o-mini',
          baseUrl: null,
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-test-key-1234',
          capabilities: null,
        };
      },
      getDecryptedConfigById: async (userId: string, configId: string) => {
        requestedUserId = userId;
        return {
          id: configId,
          providerConfigId: 'prov-1',
          userId,
          provider: AiProvider.OPENAI,
          model: 'custom-free-model',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-custom-key',
          capabilities: null,
        };
      },
      updateCapabilities: async () => undefined,
      touchLastUsed: async () => undefined,
    };

    const persistedMessages: any[] = [];
    let updatedConvConfigId: string | null = null;
    const fakeConversationsService = {
      findOne: async () => ({ id: 'conv-1', aiModelId: 'cfg-1', aiProviderConfigId: 'prov-1' }),
      create: async () => ({ id: 'conv-1', aiModelId: 'cfg-1', aiProviderConfigId: 'prov-1' }),
      update: async (_u: string, _id: string, dto: any) => {
        updatedConvConfigId = dto.aiModelId ?? dto.aiProviderConfigId ?? null;
        return { id: 'conv-1', aiModelId: updatedConvConfigId, aiProviderConfigId: dto.aiProviderConfigId ?? null };
      },
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => {
        persistedMessages.push(msg);
        return { id: `msg-${persistedMessages.length}`, ...msg };
      },
    };

    const fakeUserMemoriesService = {
      findActiveForPrompt: async () => [
        { category: 'preference', content: 'Keep answers brief' },
      ],
    };

    const fakeTasksService = {
      findAll: async () => createdTasks,
      create: async (userId: string, dto: any) => {
        const task = { id: 'task-1', userId, ...dto, status: 'todo' };
        createdTasks.push(task);
        return task;
      },
      update: async () => ({}),
      remove: async () => undefined,
    };

    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '',
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: {
                        name: 'create_task',
                        arguments: JSON.stringify({ title: 'Buy coffee' }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Created the task "Buy coffee".',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      fakeTasksService as any,
      fakeConversationsService as any,
      fakeUserMemoriesService as any,
    );
    aiService.setFetchForTesting(mockFetch);

    const result = await aiService.chat(USER_A, { message: 'Add a task to buy coffee' });

    assert.equal(requestedUserId, USER_A);
    assert.equal(result.conversationId, 'conv-1');
    assert.equal(persistedMessages.length, 2);
    assert.equal(result.provider, AiProvider.OPENAI);
    assert.deepEqual(result.executedTools, ['create_task']);
    assert.equal(result.reply, 'Created the task "Buy coffee".');
    assert.equal(createdTasks.length, 1);
    assert.equal(createdTasks[0].title, 'Buy coffee');

    const switched = await aiService.chat(USER_A, {
      conversationId: 'conv-1',
      aiProviderConfigId: 'cfg-2',
      message: 'Hello on new model',
    });
    assert.equal(switched.model, 'custom-free-model');
    assert.equal(updatedConvConfigId, 'cfg-2');
  });

  it('caches tools=false on unsupported error and skips tools on subsequent calls', async () => {
    let cachedCapabilities: { tools?: boolean } | null = null;
    const fakeAiConfigService = {
      getActiveDecryptedConfig: async (userId: string) => ({
        id: 'cfg-no-tools',
        userId,
        provider: AiProvider.OPENAI,
        model: 'no-tools-model',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        apiKey: 'sk-test-key-1234',
        capabilities: cachedCapabilities,
      }),
      getDecryptedConfigById: async (userId: string, configId: string) => ({
        id: configId,
        userId,
        provider: AiProvider.OPENAI,
        model: 'no-tools-model',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        apiKey: 'sk-test-key-1234',
        capabilities: cachedCapabilities,
      }),
      updateCapabilities: async (_id: string, patch: { tools?: boolean }) => {
        cachedCapabilities = { ...(cachedCapabilities ?? {}), ...patch };
      },
      touchLastUsed: async () => undefined,
    };

    const fakeConversationsService = {
      findOne: async () => ({ id: 'conv-1', aiProviderConfigId: 'cfg-no-tools' }),
      create: async () => ({ id: 'conv-1', aiProviderConfigId: 'cfg-no-tools' }),
      update: async () => ({ id: 'conv-1', aiProviderConfigId: 'cfg-no-tools' }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-1', ...msg }),
    };

    const fakeUserMemoriesService = {
      findActiveForPrompt: async () => [],
    };

    const fakeTasksService = {
      findAll: async () => [],
    };

    const sentToolCounts: number[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      sentToolCounts.push(Array.isArray(body.tools) ? body.tools.length : 0);

      if (sentToolCounts.length === 1) {
        return new Response(
          JSON.stringify({
            error: { message: 'Tool calling is not supported by this model' },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Plain text reply' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      fakeTasksService as any,
      fakeConversationsService as any,
      fakeUserMemoriesService as any,
    );
    aiService.setFetchForTesting(mockFetch);

    // First call: tries with tools, gets unsupported error, caches tools=false, retries without tools
    const first = await aiService.chat(USER_A, {
      conversationId: 'conv-1',
      message: 'Hello',
    });
    assert.equal(first.reply, 'Plain text reply');
    assert.deepEqual(cachedCapabilities, { tools: false });
    assert.equal(sentToolCounts.length, 2);
    assert.ok(sentToolCounts[0] > 0);
    assert.equal(sentToolCounts[1], 0);

    // Second call: skips tools immediately -> only 1 API call
    const second = await aiService.chat(USER_A, {
      conversationId: 'conv-1',
      message: 'Hello again',
    });
    assert.equal(second.reply, 'Plain text reply');
    assert.equal(sentToolCounts.length, 3);
    assert.equal(sentToolCounts[2], 0);
  });

  it('streams incremental text deltas and final response via chatStream', async () => {
    const fakeAiConfigService = {
      getActiveDecryptedConfig: async (userId: string) => ({
        id: 'cfg-stream',
        providerConfigId: 'prov-stream',
        userId,
        provider: AiProvider.OPENAI,
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1',
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        apiKey: 'sk-stream-key',
        capabilities: { tools: false },
      }),
      touchLastUsed: async () => undefined,
    };

    const fakeConversationsService = {
      create: async () => ({
        id: 'conv-stream',
        aiModelId: 'cfg-stream',
        aiProviderConfigId: 'prov-stream',
      }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-1', ...msg }),
    };

    const fakeUserMemoriesService = {
      findActiveForPrompt: async () => [],
    };

    const encoder = new TextEncoder();
    const sseBody = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"world!"}}]}\n\n'),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });

    const mockFetch: typeof fetch = async () =>
      new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      fakeUserMemoriesService as any,
    );
    aiService.setFetchForTesting(mockFetch);

    const events: any[] = [];
    const final = await aiService.chatStream(
      USER_A,
      { message: 'Say hello' },
      (event) => events.push(event),
    );

    assert.equal(final.reply, 'Hello world!');
    assert.deepEqual(
      events.map((e) => e.type),
      ['meta', 'delta', 'delta', 'done'],
    );
    assert.equal(events[1].text, 'Hello ');
    assert.equal(events[2].text, 'world!');
  });

  it('falls back to the next model in queue when the primary or temporary model fails before streaming', async () => {
    const fakeAiConfigService = {
      getFallbackQueueConfigs: async (userId: string) => [
        {
          id: 'model-temp',
          providerConfigId: 'prov-1',
          userId,
          provider: AiProvider.GROQ,
          model: 'failing-model',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-1',
          capabilities: { tools: false },
        },
        {
          id: 'model-top',
          providerConfigId: 'prov-2',
          userId,
          provider: AiProvider.OPENAI,
          model: 'fallback-model',
          baseUrl: 'https://api.openai.com/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-2',
          capabilities: { tools: false },
        },
      ],
      updateQuotaSnapshot: async () => undefined,
      touchLastUsed: async () => undefined,
    };

    const fakeConversationsService = {
      findOne: async () => ({
        id: 'conv-fb',
        title: 'Test fallback',
        aiModelId: 'model-temp',
        aiProviderConfigId: 'prov-1',
      }),
      create: async () => ({
        id: 'conv-fb',
        aiModelId: 'model-temp',
        aiProviderConfigId: 'prov-1',
      }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-fb', ...msg }),
    };

    const encoder = new TextEncoder();
    let callIdx = 0;
    const mockFetch: typeof fetch = async () => {
      callIdx += 1;
      if (callIdx === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'Rate limit exceeded' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const sseBody = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"Recovered!"}}]}\n\n'),
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      { findActiveForPrompt: async () => [] } as any,
    );
    aiService.setFetchForTesting(mockFetch);

    const events: any[] = [];
    const result = await aiService.chatStream(
      USER_A,
      { conversationId: 'conv-fb', message: 'Test fallback', aiModelId: 'model-temp' },
      (event) => events.push(event),
    );

    assert.equal(callIdx, 2);
    assert.equal(result.model, 'fallback-model');
    assert.equal(result.reply, 'Recovered!');
    assert.deepEqual(
      events.map((e) => e.type),
      ['meta', 'meta', 'delta', 'done'],
    );
    assert.equal(events[1].model, 'fallback-model');
  });

  it('aborts a hanging provider after timeout and falls back to the next model in queue', async () => {
    const fakeAiConfigService = {
      getFallbackQueueConfigs: async (userId: string) => [
        {
          id: 'model-hang',
          providerConfigId: 'prov-1',
          userId,
          provider: AiProvider.GROQ,
          model: 'hanging-model',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-1',
          capabilities: { tools: false },
        },
        {
          id: 'model-fast',
          providerConfigId: 'prov-2',
          userId,
          provider: AiProvider.OPENAI,
          model: 'fast-fallback-model',
          baseUrl: 'https://api.openai.com/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-2',
          capabilities: { tools: false },
        },
      ],
      updateQuotaSnapshot: async () => undefined,
      touchLastUsed: async () => undefined,
    };

    const fakeConversationsService = {
      findOne: async () => ({
        id: 'conv-timeout',
        title: 'Hello?',
        aiModelId: 'model-hang',
        aiProviderConfigId: 'prov-1',
      }),
      create: async () => ({
        id: 'conv-timeout',
        aiModelId: 'model-hang',
        aiProviderConfigId: 'prov-1',
      }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-timeout', ...msg }),
    };

    const encoder = new TextEncoder();
    let callIdx = 0;
    const mockFetch: typeof fetch = async (_url, init) => {
      callIdx += 1;
      if (callIdx === 1) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new Error('Aborted due to timeout')),
            { once: true },
          );
        });
      }
      const sseBody = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"Fast reply"}}]}\n\n'),
          );
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      { findActiveForPrompt: async () => [] } as any,
    );
    aiService.setFetchForTesting(mockFetch);
    aiService.setTimeoutForTesting(30);

    const result = await aiService.chatStream(
      USER_A,
      { conversationId: 'conv-1', message: 'Hello?' },
      () => undefined,
    );

    assert.equal(callIdx, 2);
    assert.equal(result.model, 'fast-fallback-model');
    assert.equal(result.reply, 'Fast reply');
  });

  it('generates a meaningful conversation title from the first message and reply', async () => {
    const fakeAiConfigService = {
      getActiveDecryptedConfig: async (userId: string) => ({
        id: 'cfg-title',
        providerConfigId: 'prov-title',
        userId,
        provider: AiProvider.OPENAI,
        model: 'gpt-4o-mini',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        apiKey: 'sk-test-key',
        capabilities: { tools: false },
      }),
      getActiveDecryptedQueue: async (userId: string) => [
        {
          id: 'cfg-title',
          providerConfigId: 'prov-title',
          userId,
          provider: AiProvider.OPENAI,
          model: 'gpt-4o-mini',
          baseUrl: null,
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-test-key',
          capabilities: { tools: false },
        },
      ],
      touchLastUsed: async () => undefined,
    };

    const updatedTitles: string[] = [];
    const fakeConversationsService = {
      findOne: async () => null,
      create: async (_u: string, dto: any) => ({
        id: 'conv-new',
        title: dto.title,
        aiProviderConfigId: dto.aiProviderConfigId,
        aiModelId: dto.aiModelId,
      }),
      update: async (_u: string, _id: string, dto: any) => {
        if (dto.title) updatedTitles.push(dto.title);
        return { id: 'conv-new', title: dto.title };
      },
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-1', ...msg }),
    };

    let callIdx = 0;
    const mockFetch: typeof fetch = async () => {
      callIdx += 1;
      if (callIdx === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'You can use Frankfurter API (https://api.frankfurter.dev) to convert INR to USD without an API key.',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '"Free INR to USD APIs"' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      { findActiveForPrompt: async () => [] } as any,
    );
    aiService.setFetchForTesting(mockFetch);

    const result = await aiService.chat(USER_A, {
      message: 'Hey is there any free API to convert INR to USD?',
    });

    assert.equal(callIdx, 2);
    assert.deepEqual(updatedTitles, ['Free INR to USD APIs']);
    assert.equal(result.title, 'Free INR to USD APIs');
  });

  it('cancels streaming on abortSignal and saves partial generated text', async () => {
    const fakeAiConfigService = {
      getFallbackQueueConfigs: async (userId: string) => [
        {
          id: 'cfg-stream-cancel',
          providerConfigId: 'prov-cancel',
          userId,
          provider: AiProvider.OPENAI,
          model: 'gpt-4o-mini',
          baseUrl: 'https://api.openai.com/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-test-key',
          capabilities: { tools: false },
        },
        {
          id: 'cfg-unused-fallback',
          providerConfigId: 'prov-unused',
          userId,
          provider: AiProvider.OPENAI,
          model: 'unused-fallback',
          baseUrl: 'https://api.openai.com/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-test-key-2',
          capabilities: { tools: false },
        },
      ],
      updateQuotaSnapshot: async () => undefined,
      touchLastUsed: async () => undefined,
    };

    const persistedMessages: any[] = [];
    const fakeConversationsService = {
      findOne: async () => ({
        id: 'conv-cancel',
        title: 'Cancel Test',
        aiModelId: 'cfg-stream-cancel',
        aiProviderConfigId: 'prov-cancel',
      }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => {
        persistedMessages.push(msg);
        return { id: `msg-${persistedMessages.length}`, ...msg };
      },
    };

    const abortController = new AbortController();
    const encoder = new TextEncoder();
    let fetchCalls = 0;

    const mockFetch: typeof fetch = async (_url, init) => {
      fetchCalls += 1;
      const sseBody = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"Partial "}}]}\n\n'),
          );
          controller.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"answer"}}]}\n\n'),
          );
          init?.signal?.addEventListener(
            'abort',
            () => {
              controller.error(new Error('Client disconnected'));
            },
            { once: true },
          );
        },
      });
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      { findActiveForPrompt: async () => [] } as any,
    );
    aiService.setFetchForTesting(mockFetch);

    let streamed = '';
    const result = await aiService.chatStream(
      USER_A,
      { conversationId: 'conv-cancel', message: 'Write a long answer' },
      (event) => {
        if (event.type === 'delta') {
          streamed += event.text;
          if (streamed === 'Partial answer') {
            abortController.abort(new Error('Cancelled by user'));
          }
        }
      },
      abortController.signal,
    );

    assert.equal(fetchCalls, 1);
    assert.equal(result.reply, 'Partial answer');
    assert.equal(persistedMessages.length, 2);
    assert.equal(persistedMessages[1].content, 'Partial answer');
    assert.deepEqual(persistedMessages[1].metadata, { cancelled: true });
  });

  it('executes list_llm_fallback_chain and reorder_llm_fallback_chain tools for the user', async () => {
    let modelsState = [
      {
        id: 'model-1',
        priority: 0,
        model: 'llama-3.3-70b',
        displayName: 'Llama 70B',
        provider: AiProvider.GROQ,
        providerLabel: 'Groq',
        isEnabled: true,
        providerEnabled: true,
      },
      {
        id: 'model-2',
        priority: 1,
        model: 'gemini-2.5-flash',
        displayName: 'Gemini Flash',
        provider: AiProvider.GEMINI,
        providerLabel: 'Google Gemini',
        isEnabled: true,
        providerEnabled: true,
      },
    ];
    let reorderedWith: string[] = [];

    const fakeAiConfigService = {
      getFallbackQueueConfigs: async (userId: string) => [
        {
          id: 'model-1',
          providerConfigId: 'prov-1',
          userId,
          provider: AiProvider.GROQ,
          model: 'llama-3.3-70b',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-1',
          capabilities: { tools: true },
        },
      ],
      findAllModels: async () => modelsState,
      reorderModels: async (_userId: string, orderedIds: string[]) => {
        reorderedWith = orderedIds;
        modelsState = orderedIds
          .map((id, idx) => {
            const found = modelsState.find((m) => m.id === id);
            return found ? { ...found, priority: idx } : null;
          })
          .filter((m): m is (typeof modelsState)[number] => Boolean(m));
        return modelsState;
      },
      updateCapabilities: async () => undefined,
      updateQuotaSnapshot: async () => undefined,
      touchLastUsed: async () => undefined,
    };

    const fakeConversationsService = {
      create: async () => ({
        id: 'conv-tools-chain',
        aiModelId: 'model-1',
        aiProviderConfigId: 'prov-1',
      }),
      getSummary: async () => null,
      getRecentMessages: async () => [],
      getMessagesForSummarization: async () => [],
      addMessage: async (msg: any) => ({ id: 'msg-chain', ...msg }),
    };

    let callCount = 0;
    const toolOutputs: any[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      callCount += 1;
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc-list',
                      type: 'function',
                      function: { name: 'list_llm_fallback_chain', arguments: '{}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (callCount === 2) {
        const lastToolMsg = body.messages[body.messages.length - 1];
        toolOutputs.push(JSON.parse(lastToolMsg.content));
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc-reorder',
                      type: 'function',
                      function: {
                        name: 'reorder_llm_fallback_chain',
                        arguments: JSON.stringify({ orderedIds: ['model-2'] }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const lastToolMsg = body.messages[body.messages.length - 1];
      toolOutputs.push(JSON.parse(lastToolMsg.content));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Moved Gemini Flash to #1 in your fallback chain.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const aiService = new AiService(
      fakeAiConfigService as any,
      { findAll: async () => [] } as any,
      fakeConversationsService as any,
      { findActiveForPrompt: async () => [] } as any,
    );
    aiService.setFetchForTesting(mockFetch);

    const result = await aiService.chat(USER_A, {
      message: 'Move Gemini Flash to the top of my fallback chain',
    });

    assert.deepEqual(reorderedWith, ['model-2', 'model-1']);
    assert.equal(toolOutputs[0][0].id, 'model-1');
    assert.equal(toolOutputs[1][0].id, 'model-2');
    assert.equal(toolOutputs[1][0].order, 1);
    assert.deepEqual(result.executedTools, [
      'list_llm_fallback_chain',
      'reorder_llm_fallback_chain',
    ]);
    assert.equal(result.reply, 'Moved Gemini Flash to #1 in your fallback chain.');
  });
});
