import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateConversationDto, UpdateConversationDto } from './dto/conversation.dto';
import { ConversationSummary } from './entities/conversation-summary.entity';
import { Conversation, ConversationStatus } from './entities/conversation.entity';
import { Message, MessageRole } from './entities/message.entity';

@Injectable()
export class ConversationsService {
  constructor(
    @InjectRepository(Conversation)
    private readonly conversationsRepository: Repository<Conversation>,
    @InjectRepository(Message)
    private readonly messagesRepository: Repository<Message>,
    @InjectRepository(ConversationSummary)
    private readonly summariesRepository: Repository<ConversationSummary>,
  ) {}

  findAll(userId: string): Promise<Conversation[]> {
    return this.conversationsRepository.find({
      where: { userId },
      order: { updatedAt: 'DESC' },
    });
  }

  async findOne(userId: string, id: string): Promise<Conversation> {
    const conversation = await this.conversationsRepository.findOne({
      where: { id, userId },
    });
    if (!conversation) {
      throw new NotFoundException(`Conversation ${id} was not found`);
    }
    return conversation;
  }

  async findOneWithMessages(
    userId: string,
    id: string,
  ): Promise<{
    conversation: Conversation;
    summary: ConversationSummary | null;
    messages: Message[];
  }> {
    const conversation = await this.findOne(userId, id);
    const [summary, messages] = await Promise.all([
      this.getSummary(conversation.id),
      this.messagesRepository.find({
        where: { conversationId: conversation.id },
        order: { createdAt: 'ASC' },
      }),
    ]);

    return { conversation, summary, messages };
  }

  create(userId: string, dto: CreateConversationDto): Promise<Conversation> {
    const conversation = this.conversationsRepository.create({
      userId,
      taskId: null,
      title: dto.title.trim(),
      status: ConversationStatus.ACTIVE,
      aiProviderConfigId: dto.aiProviderConfigId ?? null,
      aiModelId: dto.aiModelId ?? null,
    });
    return this.conversationsRepository.save(conversation);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateConversationDto,
  ): Promise<Conversation> {
    const conversation = await this.findOne(userId, id);
    if (dto.title !== undefined) conversation.title = dto.title.trim();
    if (dto.status !== undefined) conversation.status = dto.status;
    if (dto.aiProviderConfigId !== undefined) {
      conversation.aiProviderConfigId = dto.aiProviderConfigId;
    }
    if (dto.aiModelId !== undefined) {
      conversation.aiModelId = dto.aiModelId;
    }
    return this.conversationsRepository.save(conversation);
  }

  archive(userId: string, id: string): Promise<Conversation> {
    return this.update(userId, id, { status: ConversationStatus.ARCHIVED });
  }

  async remove(userId: string, id: string): Promise<void> {
    const conversation = await this.findOne(userId, id);
    await this.conversationsRepository.remove(conversation);
  }

  async addMessage(input: {
    conversationId: string;
    role: MessageRole;
    content: string | null;
    provider?: string | null;
    model?: string | null;
    metadata?: Record<string, unknown> | null;
    tokenCount?: number | null;
  }): Promise<Message> {
    const message = this.messagesRepository.create({
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      provider: input.provider ?? null,
      model: input.model ?? null,
      metadata: input.metadata ?? null,
      tokenCount: input.tokenCount ?? null,
    });
    const saved = await this.messagesRepository.save(message);
    await this.conversationsRepository.update(
      { id: input.conversationId },
      { updatedAt: new Date() },
    );
    return saved;
  }

  async getRecentMessages(
    conversationId: string,
    limit = 15,
  ): Promise<Message[]> {
    const recentDesc = await this.messagesRepository.find({
      where: { conversationId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return recentDesc.reverse();
  }

  async getMessagesForSummarization(
    conversationId: string,
    coversUntilMessageId: string | null,
  ): Promise<Message[]> {
    const all = await this.messagesRepository.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });
    if (!coversUntilMessageId) {
      return all;
    }
    const idx = all.findIndex((m) => m.id === coversUntilMessageId);
    return idx === -1 ? all : all.slice(idx + 1);
  }

  getSummary(conversationId: string): Promise<ConversationSummary | null> {
    return this.summariesRepository.findOne({ where: { conversationId } });
  }

  async upsertSummary(
    conversationId: string,
    summary: string,
    coversUntilMessageId: string | null,
  ): Promise<ConversationSummary> {
    let existing = await this.getSummary(conversationId);
    if (existing) {
      existing.summary = summary;
      existing.coversUntilMessageId = coversUntilMessageId;
      return this.summariesRepository.save(existing);
    }
    existing = this.summariesRepository.create({
      conversationId,
      summary,
      coversUntilMessageId,
    });
    return this.summariesRepository.save(existing);
  }
}

