import { NotFoundException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConversationsService } from './conversations.service';
import { Conversation, ConversationStatus } from './entities/conversation.entity';
import { ConversationSummary } from './entities/conversation-summary.entity';
import { Message, MessageRole } from './entities/message.entity';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('ConversationsService', () => {
  function createService() {
    const conversations: Conversation[] = [];
    const messages: Message[] = [];
    const summaries: ConversationSummary[] = [];

    const convRepo = {
      find: async ({ where }: any) =>
        conversations.filter((c) => c.userId === where.userId),
      findOne: async ({ where }: any) =>
        conversations.find((c) => c.id === where.id && c.userId === where.userId) ??
        null,
      create: (data: Partial<Conversation>) => ({
        id: `conv-${conversations.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entity: Conversation) => {
        const idx = conversations.findIndex((c) => c.id === entity.id);
        if (idx >= 0) conversations[idx] = entity;
        else conversations.push(entity);
        return entity;
      },
      update: async ({ id }: any, partial: Partial<Conversation>) => {
        const item = conversations.find((c) => c.id === id);
        if (item) Object.assign(item, partial);
      },
      remove: async (entity: Conversation) => {
        const idx = conversations.findIndex((c) => c.id === entity.id);
        if (idx >= 0) conversations.splice(idx, 1);
      },
    };

    const msgRepo = {
      find: async ({ where, order, take }: any) => {
        let list = messages.filter((m) => m.conversationId === where.conversationId);
        if (order?.createdAt === 'DESC') {
          list = [...list].reverse();
        }
        return take ? list.slice(0, take) : list;
      },
      create: (data: Partial<Message>) => ({
        id: `msg-${messages.length + 1}`,
        createdAt: new Date(),
        ...data,
      }),
      save: async (entity: Message) => {
        messages.push(entity);
        return entity;
      },
    };

    const summaryRepo = {
      findOne: async ({ where }: any) =>
        summaries.find((s) => s.conversationId === where.conversationId) ?? null,
      create: (data: Partial<ConversationSummary>) => ({
        id: `sum-${summaries.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entity: ConversationSummary) => {
        const idx = summaries.findIndex((s) => s.id === entity.id);
        if (idx >= 0) summaries[idx] = entity;
        else summaries.push(entity);
        return entity;
      },
    };

    return {
      service: new ConversationsService(
        convRepo as any,
        msgRepo as any,
        summaryRepo as any,
      ),
      conversations,
    };
  }

  it('scopes conversations per user and supports archive and remove', async () => {
    const { service, conversations } = createService();

    const convA = await service.create(USER_A, { title: 'User A Chat' });
    await service.create(USER_B, { title: 'User B Chat' });

    const listA = await service.findAll(USER_A);
    assert.equal(listA.length, 1);
    assert.equal(listA[0].title, 'User A Chat');

    await assert.rejects(
      () => service.remove(USER_B, convA.id),
      (err: unknown) => err instanceof NotFoundException,
    );

    const archived = await service.archive(USER_A, convA.id);
    assert.equal(archived.status, ConversationStatus.ARCHIVED);

    await service.remove(USER_A, convA.id);
    assert.equal(conversations.length, 1);
  });

  it('returns recent messages in chronological order and upserts summary', async () => {
    const { service } = createService();
    const conv = await service.create(USER_A, { title: 'Chat' });

    const m1 = await service.addMessage({
      conversationId: conv.id,
      role: MessageRole.USER,
      content: 'First',
    });
    const m2 = await service.addMessage({
      conversationId: conv.id,
      role: MessageRole.ASSISTANT,
      content: 'Second',
    });
    const m3 = await service.addMessage({
      conversationId: conv.id,
      role: MessageRole.USER,
      content: 'Third',
    });

    const recent = await service.getRecentMessages(conv.id, 2);
    assert.deepEqual(
      recent.map((m) => m.content),
      ['Second', 'Third'],
    );

    await service.upsertSummary(conv.id, 'Discussed first point.', m1.id);
    const unsummarized = await service.getMessagesForSummarization(conv.id, m1.id);
    assert.deepEqual(
      unsummarized.map((m) => m.id),
      [m2.id, m3.id],
    );
  });
});

