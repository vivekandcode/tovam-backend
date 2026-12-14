import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { QueryApiLogsDto } from './dto/query-api-logs.dto';
import { ApiLog } from './entities/api-log.entity';
import { redactHeaders, redactPayload, redactUrl } from './utils/redact-log.util';

export interface RecordApiLogInput {
  userId: string;
  conversationId?: string | null;
  aiProviderConfigId?: string | null;
  aiModelId?: string | null;
  provider: string;
  model?: string | null;
  method: string;
  endpoint: string;
  requestHeaders?: Record<string, string> | Headers | null;
  requestBody?: unknown;
  responseStatus?: number | null;
  responseHeaders?: Record<string, string> | Headers | null;
  responseBody?: unknown;
  durationMs?: number | null;
  isSuccess: boolean;
  errorMessage?: string | null;
}

export interface PaginatedApiLogs {
  items: ApiLog[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ApiLogsService {
  private readonly logger = new Logger(ApiLogsService.name);

  constructor(
    @InjectRepository(ApiLog)
    private readonly apiLogsRepository: Repository<ApiLog>,
  ) {}

  async record(input: RecordApiLogInput): Promise<ApiLog | null> {
    try {
      const entity = this.apiLogsRepository.create({
        userId: input.userId,
        conversationId: input.conversationId ?? null,
        aiProviderConfigId: input.aiProviderConfigId ?? null,
        aiModelId: input.aiModelId ?? null,
        provider: input.provider,
        model: input.model ?? null,
        method: input.method.toUpperCase().slice(0, 16),
        endpoint: redactUrl(input.endpoint),
        requestHeaders: redactHeaders(input.requestHeaders),
        requestBody: redactPayload(input.requestBody),
        responseStatus: input.responseStatus ?? null,
        responseHeaders: redactHeaders(input.responseHeaders),
        responseBody: redactPayload(input.responseBody),
        durationMs: input.durationMs ?? null,
        isSuccess: input.isSuccess,
        errorMessage: input.errorMessage ?? null,
      });
      return await this.apiLogsRepository.save(entity);
    } catch (error) {
      this.logger.warn(
        `Failed to persist API log: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  async findAll(
    userId: string,
    query: QueryApiLogsDto,
  ): Promise<PaginatedApiLogs> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const where: Record<string, unknown> = { userId };
    if (query.provider) where.provider = query.provider;
    if (query.isSuccess !== undefined) where.isSuccess = query.isSuccess;
    if (query.conversationId) where.conversationId = query.conversationId;

    const [items, total] = await this.apiLogsRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { items, total, page, limit };
  }

  async findOne(userId: string, id: string): Promise<ApiLog> {
    const log = await this.apiLogsRepository.findOne({ where: { id, userId } });
    if (!log) {
      throw new NotFoundException(`API log ${id} was not found`);
    }
    return log;
  }
}

