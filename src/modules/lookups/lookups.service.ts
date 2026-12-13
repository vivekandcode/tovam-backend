import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { UpsertLookupDto } from './dto/lookup.dto';
import { AppLookup } from './entities/app-lookup.entity';

export interface LookupQueryOptions {
  includeInactive?: boolean;
  includeExpired?: boolean;
}

@Injectable()
export class LookupsService {
  constructor(
    @InjectRepository(AppLookup)
    private readonly lookupRepository: Repository<AppLookup>,
    private readonly dataSource: DataSource,
  ) {}

  private isExpired(row: AppLookup, now: Date): boolean {
    return row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime();
  }

  private applyFilters(rows: AppLookup[], options: LookupQueryOptions = {}): AppLookup[] {
    const now = new Date();
    return rows.filter((row) => {
      if (!options.includeInactive && !row.isActive) return false;
      if (!options.includeExpired && this.isExpired(row, now)) return false;
      return true;
    });
  }

  async findAll(
    type?: string,
    options: LookupQueryOptions = {},
  ): Promise<AppLookup[]> {
    const normalizedType = type?.trim();
    const rows = await this.lookupRepository.find({
      where: normalizedType ? { type: normalizedType } : undefined,
      order: { type: 'ASC', sortOrder: 'ASC', key: 'ASC' },
    });
    return this.applyFilters(rows, options);
  }

  async findByType(
    type: string,
    options: LookupQueryOptions = {},
  ): Promise<AppLookup[]> {
    return this.findAll(type, options);
  }

  async findOne(
    type: string,
    key: string,
    options: LookupQueryOptions = {},
  ): Promise<AppLookup | null> {
    const row = await this.lookupRepository.findOne({
      where: { type: type.trim(), key: key.trim() },
    });
    if (!row) return null;
    const filtered = this.applyFilters([row], options);
    return filtered[0] ?? null;
  }

  private async upsertWithRepo(
    repo: Repository<AppLookup>,
    dto: UpsertLookupDto,
  ): Promise<AppLookup> {
    const type = dto.type.trim();
    const key = dto.key.trim();
    const existing = await repo.findOne({ where: { type, key } });

    const entity = existing
      ? existing
      : repo.create({
          type,
          key,
          value: null,
          label: null,
          metadata: null,
          isActive: true,
          sortOrder: 0,
          expiresAt: null,
        });

    if (dto.value !== undefined) entity.value = dto.value;
    if (dto.label !== undefined) entity.label = dto.label?.trim() || null;
    if (dto.metadata !== undefined) entity.metadata = dto.metadata;
    if (dto.isActive !== undefined) entity.isActive = dto.isActive;
    if (dto.sortOrder !== undefined) entity.sortOrder = dto.sortOrder;
    if (dto.expiresAt !== undefined) {
      entity.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    }

    return repo.save(entity);
  }

  async upsert(dto: UpsertLookupDto): Promise<AppLookup> {
    return this.upsertWithRepo(this.lookupRepository, dto);
  }

  async bulkUpsert(items: UpsertLookupDto[]): Promise<AppLookup[]> {
    if (!items.length) return [];
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AppLookup);
      const results: AppLookup[] = [];
      for (const item of items) {
        results.push(await this.upsertWithRepo(repo, item));
      }
      return results;
    });
  }

  async deactivate(type: string, key: string): Promise<AppLookup> {
    const existing = await this.lookupRepository.findOne({
      where: { type: type.trim(), key: key.trim() },
    });
    if (!existing) {
      throw new NotFoundException(`Lookup ${type}:${key} was not found`);
    }
    existing.isActive = false;
    return this.lookupRepository.save(existing);
  }
}
