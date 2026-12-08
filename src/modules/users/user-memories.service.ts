import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateUserMemoryDto, UpdateUserMemoryDto } from './dto/user-memory.dto';
import { UserMemory } from './entities/user-memory.entity';

@Injectable()
export class UserMemoriesService {
  constructor(
    @InjectRepository(UserMemory)
    private readonly memoriesRepository: Repository<UserMemory>,
  ) {}

  findAll(userId: string): Promise<UserMemory[]> {
    return this.memoriesRepository.find({
      where: { userId },
      order: { isActive: 'DESC', importance: 'DESC', updatedAt: 'DESC' },
    });
  }

  findActiveForPrompt(userId: string, limit = 10): Promise<UserMemory[]> {
    return this.memoriesRepository.find({
      where: { userId, isActive: true },
      order: { importance: 'DESC', updatedAt: 'DESC' },
      take: limit,
    });
  }

  async findOne(userId: string, id: string): Promise<UserMemory> {
    const memory = await this.memoriesRepository.findOne({
      where: { id, userId },
    });
    if (!memory) {
      throw new NotFoundException(`Memory ${id} was not found`);
    }
    return memory;
  }

  create(userId: string, dto: CreateUserMemoryDto): Promise<UserMemory> {
    const memory = this.memoriesRepository.create({
      userId,
      category: dto.category?.trim() || null,
      content: dto.content.trim(),
      sourceConversationId: dto.sourceConversationId ?? null,
      importance: dto.importance ?? 3,
      isActive: dto.isActive ?? true,
    });
    return this.memoriesRepository.save(memory);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateUserMemoryDto,
  ): Promise<UserMemory> {
    const memory = await this.findOne(userId, id);
    if (dto.category !== undefined) memory.category = dto.category.trim() || null;
    if (dto.content !== undefined) memory.content = dto.content.trim();
    if (dto.importance !== undefined) memory.importance = dto.importance;
    if (dto.isActive !== undefined) memory.isActive = dto.isActive;
    return this.memoriesRepository.save(memory);
  }

  async remove(userId: string, id: string): Promise<void> {
    const memory = await this.findOne(userId, id);
    await this.memoriesRepository.remove(memory);
  }
}

