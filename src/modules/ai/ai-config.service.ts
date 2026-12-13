import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { UsersService } from '../users/users.service';
import { getProviderMetadata } from './ai-provider.registry';
import { CreateAiConfigDto, UpdateAiConfigDto } from './dto/ai-config.dto';
import {
  AiApiFormat,
  AiProvider,
  AiProviderConfig,
  ModelCapabilities,
  QuotaSnapshot,
} from './entities/ai-provider-config.entity';
import { decryptSecret, encryptSecret, maskApiKey } from './utils/secret-crypto.util';
import { validateSafeBaseUrl } from './utils/url-security.util';

export interface SanitizedAiConfig {
  id: string;
  userId: string;
  provider: AiProvider;
  label: string | null;
  model: string;
  baseUrl: string | null;
  apiFormat: AiApiFormat;
  keyHint: string;
  isActive: boolean;
  capabilities: ModelCapabilities | null;
  quotaSnapshot: QuotaSnapshot | null;
  quotaUpdatedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DecryptedAiConfig {
  id: string;
  userId: string;
  provider: AiProvider;
  model: string;
  baseUrl: string | null;
  apiFormat: AiApiFormat;
  apiKey: string;
  capabilities: ModelCapabilities | null;
}

@Injectable()
export class AiConfigService {
  constructor(
    @InjectRepository(AiProviderConfig)
    private readonly configRepository: Repository<AiProviderConfig>,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
  ) {}

  private getMasterKey(): string {
    const key = this.configService.get<string>('AI_ENCRYPTION_KEY');
    if (!key || key.trim().length < 16) {
      throw new InternalServerErrorException(
        'AI_ENCRYPTION_KEY is not configured (must be at least 16 characters)',
      );
    }
    return key;
  }

  private sanitize(entity: AiProviderConfig): SanitizedAiConfig {
    return {
      id: entity.id,
      userId: entity.userId,
      provider: entity.provider,
      label: entity.label,
      model: entity.model,
      baseUrl: entity.baseUrl,
      apiFormat: entity.apiFormat,
      keyHint: entity.keyHint,
      isActive: entity.isActive,
      capabilities: entity.capabilities ?? null,
      quotaSnapshot: entity.quotaSnapshot ?? null,
      quotaUpdatedAt: entity.quotaUpdatedAt ?? null,
      lastUsedAt: entity.lastUsedAt,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  async findAll(userId: string): Promise<SanitizedAiConfig[]> {
    const items = await this.configRepository.find({
      where: { userId },
      order: { isActive: 'DESC', createdAt: 'DESC' },
    });
    return items.map((item) => this.sanitize(item));
  }

  async findOne(userId: string, id: string): Promise<SanitizedAiConfig> {
    const item = await this.configRepository.findOne({ where: { id, userId } });
    if (!item) {
      throw new NotFoundException(`AI config ${id} was not found`);
    }
    return this.sanitize(item);
  }

  async create(userId: string, dto: CreateAiConfigDto): Promise<SanitizedAiConfig> {
    await this.usersService.findOne(userId);
    const meta = getProviderMetadata(dto.provider);
    const rawApiKey = dto.apiKey?.trim() ?? '';

    if ((meta?.requiresApiKey ?? true) && rawApiKey.length < 8) {
      throw new BadRequestException(
        'API key is required and must be at least 8 characters.',
      );
    }

    const safeBaseUrl = dto.baseUrl?.trim()
      ? await validateSafeBaseUrl(dto.baseUrl, {
          allowLocalhost: meta?.allowsLocalhost ?? false,
          requireHttpsInProduction: true,
        })
      : meta?.defaultBaseUrl ?? null;

    const apiFormat = dto.apiFormat ?? meta?.apiFormat ?? AiApiFormat.OPENAI_COMPATIBLE;
    if (meta && !meta.supportedApiFormats.includes(apiFormat)) {
      throw new BadRequestException(
        `API format ${apiFormat} is not supported by ${meta.name}.`,
      );
    }

    const masterKey = rawApiKey ? this.getMasterKey() : null;
    const encryptedApiKey =
      rawApiKey && masterKey ? encryptSecret(rawApiKey, masterKey) : '';
    const keyHint = rawApiKey ? maskApiKey(rawApiKey) : 'Local (no key)';

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AiProviderConfig);
      if (dto.isActive) {
        await repo.update({ userId, isActive: true }, { isActive: false });
      }
      const entity = repo.create({
        userId,
        provider: dto.provider,
        label: dto.label?.trim() || null,
        model: dto.model.trim(),
        baseUrl: safeBaseUrl,
        apiFormat,
        encryptedApiKey,
        keyHint,
        isActive: dto.isActive ?? false,
      });
      return repo.save(entity);
    });

    return this.sanitize(saved);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateAiConfigDto,
  ): Promise<SanitizedAiConfig> {
    const rawApiKey = dto.apiKey?.trim();
    const masterKey = rawApiKey ? this.getMasterKey() : null;

    const existing = await this.configRepository.findOne({ where: { id, userId } });
    if (!existing) {
      throw new NotFoundException(`AI config ${id} was not found`);
    }

    const targetProvider = dto.provider ?? existing.provider;
    const meta = getProviderMetadata(targetProvider);

    const safeBaseUrl =
      dto.baseUrl !== undefined
        ? dto.baseUrl.trim()
          ? await validateSafeBaseUrl(dto.baseUrl, {
              allowLocalhost: meta?.allowsLocalhost ?? false,
              requireHttpsInProduction: true,
            })
          : null
        : undefined;

    if (
      dto.apiFormat !== undefined &&
      meta &&
      !meta.supportedApiFormats.includes(dto.apiFormat)
    ) {
      throw new BadRequestException(
        `API format ${dto.apiFormat} is not supported by ${meta.name}.`,
      );
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AiProviderConfig);
      const entity = await repo.findOne({ where: { id, userId } });
      if (!entity) {
        throw new NotFoundException(`AI config ${id} was not found`);
      }

      if (dto.isActive === true) {
        await repo.update({ userId, isActive: true }, { isActive: false });
      }

      const modelChanged =
        (dto.provider !== undefined && dto.provider !== entity.provider) ||
        (dto.model !== undefined && dto.model.trim() !== entity.model) ||
        (safeBaseUrl !== undefined && safeBaseUrl !== entity.baseUrl) ||
        (dto.apiFormat !== undefined && dto.apiFormat !== entity.apiFormat);

      if (dto.provider !== undefined) entity.provider = dto.provider;
      if (dto.label !== undefined) entity.label = dto.label.trim() || null;
      if (dto.model !== undefined) entity.model = dto.model.trim();
      if (safeBaseUrl !== undefined) entity.baseUrl = safeBaseUrl;
      if (dto.apiFormat !== undefined) entity.apiFormat = dto.apiFormat;
      if (dto.isActive !== undefined) entity.isActive = dto.isActive;
      if (modelChanged) entity.capabilities = null;
      if (rawApiKey && masterKey) {
        entity.encryptedApiKey = encryptSecret(rawApiKey, masterKey);
        entity.keyHint = maskApiKey(rawApiKey);
      }

      return repo.save(entity);
    });

    return this.sanitize(saved);
  }

  async activate(userId: string, id: string): Promise<SanitizedAiConfig> {
    return this.update(userId, id, { isActive: true });
  }

  async remove(userId: string, id: string): Promise<void> {
    const entity = await this.configRepository.findOne({ where: { id, userId } });
    if (!entity) {
      throw new NotFoundException(`AI config ${id} was not found`);
    }
    await this.configRepository.remove(entity);
  }

  async getActiveDecryptedConfig(
    userId: string,
    provider?: AiProvider,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);

    const where = provider ? { userId, provider, isActive: true } : { userId, isActive: true };
    let config = await this.configRepository.findOne({ where });

    if (!config && provider) {
      config = await this.configRepository.findOne({
        where: { userId, provider },
        order: { updatedAt: 'DESC' },
      });
    }

    if (!config) {
      throw new ForbiddenException(
        provider
          ? `No API key configured for provider "${provider}". Please add your API key first.`
          : 'No active AI provider API key configured for this user. Please add your API key first.',
      );
    }

    const apiKey = config.encryptedApiKey
      ? decryptSecret(config.encryptedApiKey, this.getMasterKey())
      : '';
    return {
      id: config.id,
      userId: config.userId,
      provider: config.provider,
      model: config.model,
      baseUrl: config.baseUrl,
      apiFormat: config.apiFormat,
      apiKey,
      capabilities: config.capabilities ?? null,
    };
  }

  async getDecryptedConfigById(
    userId: string,
    configId: string,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);
    const config = await this.configRepository.findOne({
      where: { id: configId, userId },
    });
    if (!config) {
      throw new ForbiddenException(
        `AI provider config ${configId} was not found for this user`,
      );
    }
    const apiKey = config.encryptedApiKey
      ? decryptSecret(config.encryptedApiKey, this.getMasterKey())
      : '';
    return {
      id: config.id,
      userId: config.userId,
      provider: config.provider,
      model: config.model,
      baseUrl: config.baseUrl,
      apiFormat: config.apiFormat,
      apiKey,
      capabilities: config.capabilities ?? null,
    };
  }

  async getTranscriptionConfig(
    userId: string,
    preferredConfigId?: string,
    preferredProvider?: string,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);
    const supported = new Set<AiProvider>([AiProvider.GROQ, AiProvider.OPENAI]);

    if (preferredProvider === AiProvider.GROQ || preferredProvider === AiProvider.OPENAI) {
      const configs = await this.configRepository.find({
        where: { userId, provider: preferredProvider },
        order: { isActive: 'DESC', updatedAt: 'DESC' },
      });
      if (configs.length === 0) {
        throw new BadRequestException(
          `No ${preferredProvider.toUpperCase()} provider is configured for audio transcription`,
        );
      }
      const preferredMatch = preferredConfigId
        ? configs.find((item) => item.id === preferredConfigId)
        : undefined;
      return this.getDecryptedConfigById(
        userId,
        (preferredMatch ?? configs[0]).id,
      );
    }

    if (preferredConfigId) {
      const preferred = await this.configRepository.findOne({
        where: { id: preferredConfigId, userId },
      });
      if (preferred && supported.has(preferred.provider)) {
        return this.getDecryptedConfigById(userId, preferred.id);
      }
    }

    const configs = await this.configRepository.find({
      where: { userId },
      order: { isActive: 'DESC', updatedAt: 'DESC' },
    });

    const groqConfig = configs.find(
      (item) => item.provider === AiProvider.GROQ,
    );
    const chosen =
      groqConfig ?? configs.find((item) => item.provider === AiProvider.OPENAI);

    if (!chosen) {
      throw new BadRequestException(
        'No Groq or OpenAI provider is configured for audio transcription',
      );
    }

    return this.getDecryptedConfigById(userId, chosen.id);
  }

  async updateCapabilities(
    id: string,
    patch: Partial<ModelCapabilities>,
  ): Promise<void> {
    const existing = await this.configRepository.findOne({ where: { id } });
    if (!existing) {
      return;
    }
    const merged: ModelCapabilities = {
      ...(existing.capabilities ?? {}),
      ...patch,
    };
    await this.configRepository.update({ id }, { capabilities: merged });
  }

  async touchLastUsed(id: string): Promise<void> {
    await this.configRepository.update({ id }, { lastUsedAt: new Date() });
  }

  async updateQuotaSnapshot(
    id: string,
    snapshot: QuotaSnapshot,
  ): Promise<void> {
    await this.configRepository.update(
      { id },
      {
        quotaSnapshot: snapshot,
        quotaUpdatedAt: new Date(),
      },
    );
  }

  async refreshQuota(
    userId: string,
    id: string,
    fetchFn: typeof fetch = fetch,
  ): Promise<SanitizedAiConfig> {
    const config = await this.configRepository.findOne({ where: { id, userId } });
    if (!config) {
      throw new NotFoundException(`AI config ${id} was not found`);
    }

    if (config.provider === AiProvider.OPENROUTER && config.encryptedApiKey) {
      const apiKey = decryptSecret(config.encryptedApiKey, this.getMasterKey());
      const res = await fetchFn('https://openrouter.ai/api/v1/key', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          data?: {
            limit?: number | null;
            limit_remaining?: number | null;
            limit_reset?: string | null;
            usage?: number | null;
          };
          limit?: number | null;
          limit_remaining?: number | null;
          limit_reset?: string | null;
          usage?: number | null;
        };
        const payload = body.data ?? body;
        const snapshot: QuotaSnapshot = {
          source: 'api',
          creditLimit: payload.limit ?? null,
          creditRemaining: payload.limit_remaining ?? null,
          creditReset: payload.limit_reset ?? null,
          usage: payload.usage ?? null,
        };
        const now = new Date();
        await this.configRepository.update(
          { id: config.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        config.quotaSnapshot = snapshot;
        config.quotaUpdatedAt = now;
      }
    } else if (config.provider === AiProvider.OLLAMA_CLOUD && config.encryptedApiKey) {
      const apiKey = decryptSecret(config.encryptedApiKey, this.getMasterKey());
      const res = await fetchFn('https://ollama.com/api/usage?range=30d', {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          usage?: number | null;
          totalCost?: number | null;
        };
        const snapshot: QuotaSnapshot = {
          source: 'api',
          usage: payload.usage ?? payload.totalCost ?? null,
        };
        const now = new Date();
        await this.configRepository.update(
          { id: config.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        config.quotaSnapshot = snapshot;
        config.quotaUpdatedAt = now;
      }
    }

    return this.sanitize(config);
  }
}
