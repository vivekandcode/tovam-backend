import { ForbiddenException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AiConfigService } from './ai-config.service';
import { AiService } from './ai.service';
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
  function createServiceWithStore(store: AiProviderConfig[]) {
    const fakeRepo = {
      find: async ({ where }: any = {}) =>
        store.filter((item) => !where?.userId || item.userId === where.userId),
      findOne: async ({ where }: any) => {
        return (
          store.find((item) => {
            if (where?.id && item.id !== where.id) return false;
            if (where?.userId && item.userId !== where.userId) return false;
            if (where?.provider && item.provider !== where.provider) return false;
            if (where?.isActive !== undefined && item.isActive !== where.isActive)
              return false;
            return true;
          }) ?? null
        );
      },
      update: async (criteria: any, partial: any) => {
        for (const item of store) {
          const matchesUser =
            criteria.userId === undefined || item.userId === criteria.userId;
          const matchesActive =
            criteria.isActive === undefined || item.isActive === criteria.isActive;
          if (matchesUser && matchesActive) {
            Object.assign(item, partial);
          }
        }
      },
      create: (data: Partial<AiProviderConfig>) => ({
        id: `cfg-${store.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entity: AiProviderConfig) => {
        store.push(entity);
        return entity;
      },
    };

    const fakeDataSource = {
      transaction: async (cb: (manager: any) => Promise<any>) =>
        cb({ getRepository: () => fakeRepo }),
    };

    const fakeConfigService = {
      get: (key: string) => (key === 'AI_ENCRYPTION_KEY' ? TEST_MASTER_KEY : undefined),
    };

    const fakeUsersService = {
      findOne: async (id: string) => ({ id, name: 'Test User', email: `${id}@example.com` }),
    };

    return new AiConfigService(
      fakeRepo as any,
      fakeDataSource as any,
      fakeConfigService as any,
      fakeUsersService as any,
    );
  }

  it('scopes active configs per user and never affects other users', async () => {
    const store: AiProviderConfig[] = [
      {
        id: 'old-a',
        userId: USER_A,
        user: undefined as any,
        provider: AiProvider.OPENAI,
        label: 'Old A',
        model: 'gpt-4o-mini',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        encryptedApiKey: encryptSecret('sk-old-a-11111111', TEST_MASTER_KEY),
        keyHint: '****1111',
        isActive: true,
        lastUsedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'active-b',
        userId: USER_B,
        user: undefined as any,
        provider: AiProvider.OPENAI,
        label: 'Active B',
        model: 'gpt-4o-mini',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        encryptedApiKey: encryptSecret('sk-user-b-22222222', TEST_MASTER_KEY),
        keyHint: '****2222',
        isActive: true,
        lastUsedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const service = createServiceWithStore(store);

    const created = await service.create(USER_A, {
      provider: AiProvider.GEMINI,
      model: 'gemini-2.5-flash',
      apiKey: 'AIza-secret-9876',
      label: 'Primary Gemini',
      isActive: true,
    });

    assert.equal(created.userId, USER_A);
    assert.equal(created.provider, AiProvider.GEMINI);
    assert.equal(created.keyHint, '****9876');
    assert.equal(created.isActive, true);
    assert.equal('encryptedApiKey' in created, false);
    assert.equal(store[0].isActive, false);
    assert.equal(store[1].isActive, true);

    const activeA = await service.getActiveDecryptedConfig(USER_A);
    assert.equal(activeA.apiKey, 'AIza-secret-9876');
  });

  it('blocks users who have not configured an API key', async () => {
    const store: AiProviderConfig[] = [
      {
        id: 'active-a',
        userId: USER_A,
        user: undefined as any,
        provider: AiProvider.OPENAI,
        label: 'Active A',
        model: 'gpt-4o-mini',
        baseUrl: null,
        apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
        encryptedApiKey: encryptSecret('sk-user-a-11111111', TEST_MASTER_KEY),
        keyHint: '****1111',
        isActive: true,
        lastUsedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const service = createServiceWithStore(store);

    await assert.rejects(
      () => service.getActiveDecryptedConfig(USER_B),
      (err: unknown) => err instanceof ForbiddenException,
    );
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
        };
      },
      getDecryptedConfigById: async (userId: string, configId: string) => {
        requestedUserId = userId;
        return {
          id: configId,
          userId,
          provider: AiProvider.OPENAI,
          model: 'custom-free-model',
          baseUrl: 'https://api.groq.com/openai/v1',
          apiFormat: AiApiFormat.OPENAI_COMPATIBLE,
          apiKey: 'sk-custom-key',
        };
      },
      touchLastUsed: async () => undefined,
    };

    const persistedMessages: any[] = [];
    let updatedConvConfigId: string | null = null;
    const fakeConversationsService = {
      findOne: async () => ({ id: 'conv-1', aiProviderConfigId: 'cfg-1' }),
      create: async () => ({ id: 'conv-1', aiProviderConfigId: 'cfg-1' }),
      update: async (_u: string, _id: string, dto: any) => {
        updatedConvConfigId = dto.aiProviderConfigId ?? null;
        return { id: 'conv-1', aiProviderConfigId: updatedConvConfigId };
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
      create: async (dto: any) => {
        const task = { id: 'task-1', ...dto, status: 'todo' };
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
});
