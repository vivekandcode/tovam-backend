import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { UsersService } from '../users/users.service';
import {
  AiProviderDiscoveryService,
  DiscoveredModel,
} from './ai-provider-discovery.service';
import { getProviderMetadata } from './ai-provider.registry';
import {
  CreateProviderConnectionDto,
  UpdateAiModelDto,
  UpdateProviderConnectionDto,
} from './dto/ai-config.dto';
import { AiModel } from './entities/ai-model.entity';
import {
  AiApiFormat,
  AiProvider,
  AiProviderConfig,
  ModelCapabilities,
  QuotaSnapshot,
} from './entities/ai-provider-config.entity';
import { decryptSecret, encryptSecret, maskApiKey } from './utils/secret-crypto.util';
import { validateSafeBaseUrl } from './utils/url-security.util';

export interface SanitizedAiModel {
  id: string;
  userId: string;
  providerConfigId: string;
  provider: AiProvider;
  providerLabel: string | null;
  baseUrl: string | null;
  apiFormat: AiApiFormat;
  keyHint: string;
  providerEnabled: boolean;
  model: string;
  displayName: string | null;
  isActive: boolean;
  isEnabled: boolean;
  priority: number;
  capabilities: ModelCapabilities | null;
  quotaSnapshot: QuotaSnapshot | null;
  quotaUpdatedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SanitizedProviderConnection {
  id: string;
  userId: string;
  provider: AiProvider;
  label: string | null;
  baseUrl: string | null;
  apiFormat: AiApiFormat;
  keyHint: string;
  isEnabled: boolean;
  quotaSnapshot: QuotaSnapshot | null;
  quotaUpdatedAt: Date | null;
  models: SanitizedAiModel[];
  createdAt: Date;
  updatedAt: Date;
}

export interface DecryptedAiConfig {
  id: string;
  providerConfigId: string;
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
    @InjectRepository(AiModel)
    private readonly modelRepository: Repository<AiModel>,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    @Optional()
    private readonly discoveryService?: AiProviderDiscoveryService,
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

  private sanitizeModel(
    model: AiModel,
    providerConfig?: AiProviderConfig,
  ): SanitizedAiModel {
    const cfg = providerConfig ?? model.providerConfig;
    return {
      id: model.id,
      userId: model.userId,
      providerConfigId: model.providerConfigId,
      provider: cfg?.provider ?? AiProvider.OPENAI,
      providerLabel: cfg?.label ?? null,
      baseUrl: cfg?.baseUrl ?? null,
      apiFormat: cfg?.apiFormat ?? AiApiFormat.OPENAI_COMPATIBLE,
      keyHint: cfg?.keyHint ?? '****',
      providerEnabled: cfg?.isEnabled ?? true,
      model: model.model,
      displayName: model.displayName ?? null,
      isActive: model.isActive,
      isEnabled: model.isEnabled,
      priority: model.priority ?? 0,
      capabilities: model.capabilities ?? null,
      quotaSnapshot: model.quotaSnapshot ?? cfg?.quotaSnapshot ?? null,
      quotaUpdatedAt: model.quotaUpdatedAt ?? cfg?.quotaUpdatedAt ?? null,
      lastUsedAt: model.lastUsedAt ?? null,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
    };
  }

  private sanitizeProvider(
    entity: AiProviderConfig,
  ): SanitizedProviderConnection {
    const models = (entity.models ?? [])
      .slice()
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .map((m) => this.sanitizeModel(m, entity));

    return {
      id: entity.id,
      userId: entity.userId,
      provider: entity.provider,
      label: entity.label,
      baseUrl: entity.baseUrl,
      apiFormat: entity.apiFormat,
      keyHint: entity.keyHint,
      isEnabled: entity.isEnabled,
      quotaSnapshot: entity.quotaSnapshot ?? null,
      quotaUpdatedAt: entity.quotaUpdatedAt ?? null,
      models,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  async findAllProviders(
    userId: string,
  ): Promise<SanitizedProviderConnection[]> {
    const items = await this.configRepository.find({
      where: { userId },
      relations: { models: true },
      order: { createdAt: 'DESC' },
    });
    return items.map((item) => this.sanitizeProvider(item));
  }

  async findOneProvider(
    userId: string,
    id: string,
  ): Promise<SanitizedProviderConnection> {
    const item = await this.configRepository.findOne({
      where: { id, userId },
      relations: { models: true },
    });
    if (!item) {
      throw new NotFoundException(`AI provider ${id} was not found`);
    }
    return this.sanitizeProvider(item);
  }

  async createProvider(
    userId: string,
    dto: CreateProviderConnectionDto,
  ): Promise<SanitizedProviderConnection> {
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

    const apiFormat =
      dto.apiFormat ?? meta?.apiFormat ?? AiApiFormat.OPENAI_COMPATIBLE;
    if (meta && !meta.supportedApiFormats.includes(apiFormat)) {
      throw new BadRequestException(
        `API format ${apiFormat} is not supported by ${meta.name}.`,
      );
    }

    const masterKey = rawApiKey ? this.getMasterKey() : null;
    const encryptedApiKey =
      rawApiKey && masterKey ? encryptSecret(rawApiKey, masterKey) : '';
    const keyHint = rawApiKey ? maskApiKey(rawApiKey) : 'Local (no key)';

    const savedId = await this.dataSource.transaction(async (manager) => {
      const configRepo = manager.getRepository(AiProviderConfig);
      const modelRepo = manager.getRepository(AiModel);

      const providerEntity = configRepo.create({
        userId,
        provider: dto.provider,
        label: dto.label?.trim() || null,
        baseUrl: safeBaseUrl,
        apiFormat,
        encryptedApiKey,
        keyHint,
        isEnabled: dto.isEnabled ?? true,
      });
      const savedProvider = await configRepo.save(providerEntity);

      const existingModels = await modelRepo.find({ where: { userId } });
      let nextPriority =
        existingModels.length > 0
          ? Math.max(...existingModels.map((m) => m.priority ?? 0)) + 1
          : 0;
      const hasActive = existingModels.some((m) => m.isActive);

      const requestedModels = dto.models ?? [];
      const seen = new Set<string>();
      const toCreate: AiModel[] = [];

      for (const item of requestedModels) {
        const modelId = item.model.trim();
        if (!modelId || seen.has(modelId)) continue;
        seen.add(modelId);
        toCreate.push(
          modelRepo.create({
            userId,
            providerConfigId: savedProvider.id,
            model: modelId,
            displayName: item.displayName?.trim() || null,
            isActive: !hasActive && toCreate.length === 0,
            isEnabled: true,
            priority: nextPriority++,
          }),
        );
      }

      if (toCreate.length > 0) {
        await modelRepo.save(toCreate);
      }

      return savedProvider.id;
    });

    return this.findOneProvider(userId, savedId);
  }

  async updateProvider(
    userId: string,
    id: string,
    dto: UpdateProviderConnectionDto,
  ): Promise<SanitizedProviderConnection> {
    const rawApiKey = dto.apiKey?.trim();
    const masterKey = rawApiKey ? this.getMasterKey() : null;

    const existing = await this.configRepository.findOne({
      where: { id, userId },
    });
    if (!existing) {
      throw new NotFoundException(`AI provider ${id} was not found`);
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

    await this.dataSource.transaction(async (manager) => {
      const configRepo = manager.getRepository(AiProviderConfig);
      const modelRepo = manager.getRepository(AiModel);

      const entity = await configRepo.findOne({ where: { id, userId } });
      if (!entity) {
        throw new NotFoundException(`AI provider ${id} was not found`);
      }

      if (dto.provider !== undefined) entity.provider = dto.provider;
      if (dto.label !== undefined) entity.label = dto.label.trim() || null;
      if (safeBaseUrl !== undefined) entity.baseUrl = safeBaseUrl;
      if (dto.apiFormat !== undefined) entity.apiFormat = dto.apiFormat;
      if (dto.isEnabled !== undefined) entity.isEnabled = dto.isEnabled;
      if (rawApiKey && masterKey) {
        entity.encryptedApiKey = encryptSecret(rawApiKey, masterKey);
        entity.keyHint = maskApiKey(rawApiKey);
      }
      await configRepo.save(entity);

      if (dto.models !== undefined) {
        const currentModels = await modelRepo.find({
          where: { providerConfigId: id, userId },
        });
        const desiredMap = new Map<string, string | null>();
        for (const item of dto.models) {
          const modelId = item.model.trim();
          if (modelId && !desiredMap.has(modelId)) {
            desiredMap.set(modelId, item.displayName?.trim() || null);
          }
        }

        const toRemove = currentModels.filter((m) => !desiredMap.has(m.model));
        if (toRemove.length > 0) {
          await modelRepo.remove(toRemove);
        }

        const existingNames = new Set(currentModels.map((m) => m.model));
        const allUserModels = await modelRepo.find({ where: { userId } });
        let nextPriority =
          allUserModels.length > 0
            ? Math.max(...allUserModels.map((m) => m.priority ?? 0)) + 1
            : 0;
        const hasActive = allUserModels.some((m) => m.isActive);

        const toAdd: AiModel[] = [];
        for (const [modelId, displayName] of desiredMap.entries()) {
          if (!existingNames.has(modelId)) {
            toAdd.push(
              modelRepo.create({
                userId,
                providerConfigId: id,
                model: modelId,
                displayName,
                isActive: !hasActive && toAdd.length === 0,
                isEnabled: true,
                priority: nextPriority++,
              }),
            );
          }
        }

        if (toAdd.length > 0) {
          await modelRepo.save(toAdd);
        }
      }
    });

    return this.findOneProvider(userId, id);
  }

  async removeProvider(userId: string, id: string): Promise<void> {
    const entity = await this.configRepository.findOne({
      where: { id, userId },
    });
    if (!entity) {
      throw new NotFoundException(`AI provider ${id} was not found`);
    }
    await this.configRepository.remove(entity);
  }

  async discoverModelsForProvider(
    userId: string,
    id: string,
  ): Promise<DiscoveredModel[]> {
    if (!this.discoveryService) {
      throw new InternalServerErrorException(
        'Model discovery service is unavailable.',
      );
    }
    const entity = await this.configRepository.findOne({
      where: { id, userId },
    });
    if (!entity) {
      throw new NotFoundException(`AI provider ${id} was not found`);
    }
    const apiKey = entity.encryptedApiKey
      ? decryptSecret(entity.encryptedApiKey, this.getMasterKey())
      : '';

    return this.discoveryService.discoverModels({
      provider: entity.provider,
      apiKey: apiKey || undefined,
      baseUrl: entity.baseUrl ?? undefined,
    });
  }

  async findAllModels(userId: string): Promise<SanitizedAiModel[]> {
    const models = await this.modelRepository.find({
      where: { userId },
      relations: { providerConfig: true },
      order: { isActive: 'DESC', priority: 'ASC', createdAt: 'DESC' },
    });
    return models.map((m) => this.sanitizeModel(m));
  }

  async findOneModel(userId: string, id: string): Promise<SanitizedAiModel> {
    const model = await this.modelRepository.findOne({
      where: { id, userId },
      relations: { providerConfig: true },
    });
    if (!model) {
      throw new NotFoundException(`AI model ${id} was not found`);
    }
    return this.sanitizeModel(model);
  }

  async updateModel(
    userId: string,
    id: string,
    dto: UpdateAiModelDto,
  ): Promise<SanitizedAiModel> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AiModel);
      const model = await repo.findOne({ where: { id, userId } });
      if (!model) {
        throw new NotFoundException(`AI model ${id} was not found`);
      }

      if (dto.isActive === true) {
        await repo.update({ userId, isActive: true }, { isActive: false });
        model.isEnabled = true;
      }
      if (dto.displayName !== undefined) {
        model.displayName = dto.displayName.trim() || null;
      }
      if (dto.isActive !== undefined) model.isActive = dto.isActive;
      if (dto.isEnabled !== undefined) model.isEnabled = dto.isEnabled;
      if (dto.priority !== undefined) model.priority = dto.priority;

      await repo.save(model);
    });

    return this.findOneModel(userId, id);
  }

  async activateModel(userId: string, id: string): Promise<SanitizedAiModel> {
    return this.updateModel(userId, id, { isActive: true, isEnabled: true });
  }

  async reorderModels(
    userId: string,
    orderedIds: string[],
  ): Promise<SanitizedAiModel[]> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AiModel);
      for (let index = 0; index < orderedIds.length; index++) {
        const id = orderedIds[index];
        const entity = await repo.findOne({ where: { id, userId } });
        if (!entity) {
          throw new NotFoundException(`AI model ${id} was not found`);
        }
        entity.priority = index;
        await repo.save(entity);
      }
    });

    return this.findAllModels(userId);
  }

  async removeModel(userId: string, id: string): Promise<void> {
    const model = await this.modelRepository.findOne({ where: { id, userId } });
    if (!model) {
      throw new NotFoundException(`AI model ${id} was not found`);
    }
    await this.modelRepository.remove(model);
  }

  private toDecryptedConfig(chosen: AiModel): DecryptedAiConfig {
    const cfg = chosen.providerConfig;
    const apiKey = cfg.encryptedApiKey
      ? decryptSecret(cfg.encryptedApiKey, this.getMasterKey())
      : '';

    return {
      id: chosen.id,
      providerConfigId: cfg.id,
      userId: chosen.userId,
      provider: cfg.provider,
      model: chosen.model,
      baseUrl: cfg.baseUrl,
      apiFormat: cfg.apiFormat,
      apiKey,
      capabilities: chosen.capabilities ?? null,
    };
  }

  async getFallbackQueueConfigs(
    userId: string,
    preferredModelId?: string,
    provider?: AiProvider,
  ): Promise<DecryptedAiConfig[]> {
    await this.usersService.findOne(userId);

    let preferredModel: AiModel | null = null;
    if (preferredModelId) {
      preferredModel = await this.modelRepository.findOne({
        where: { id: preferredModelId, userId },
        relations: { providerConfig: true },
      });
      if (!preferredModel || !preferredModel.providerConfig) {
        throw new ForbiddenException(
          `AI model ${preferredModelId} was not found for this user`,
        );
      }
    }

    const models = await this.modelRepository.find({
      where: { userId, isEnabled: true },
      relations: { providerConfig: true },
      order: { priority: 'ASC', createdAt: 'ASC' },
    });

    const eligible = models.filter((m) => m.providerConfig?.isEnabled !== false);
    const filtered = provider
      ? eligible.filter((m) => m.providerConfig?.provider === provider)
      : eligible;

    const ordered: AiModel[] = [];
    if (preferredModel) {
      ordered.push(preferredModel);
    }
    for (const model of filtered) {
      if (!preferredModel || model.id !== preferredModel.id) {
        ordered.push(model);
      }
    }

    if (ordered.length === 0) {
      throw new ForbiddenException(
        provider
          ? `No enabled model configured for provider "${provider}". Please add a provider and model first.`
          : 'No enabled AI model configured for this user. Please add an LLM provider and select a model first.',
      );
    }

    return ordered.map((m) => this.toDecryptedConfig(m));
  }

  async getActiveDecryptedConfig(
    userId: string,
    provider?: AiProvider,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);

    const models = await this.modelRepository.find({
      where: { userId, isEnabled: true },
      relations: { providerConfig: true },
      order: { priority: 'ASC', createdAt: 'ASC' },
    });

    const eligible = models.filter((m) => m.providerConfig?.isEnabled !== false);
    const chosen = provider
      ? eligible.find((m) => m.providerConfig?.provider === provider)
      : eligible[0];

    if (!chosen || !chosen.providerConfig) {
      throw new ForbiddenException(
        provider
          ? `No enabled model configured for provider "${provider}". Please add a provider and model first.`
          : 'No enabled AI model configured for this user. Please add an LLM provider and select a model first.',
      );
    }

    return this.toDecryptedConfig(chosen);
  }

  async getDecryptedConfigById(
    userId: string,
    modelId: string,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);
    const chosen = await this.modelRepository.findOne({
      where: { id: modelId, userId },
      relations: { providerConfig: true },
    });
    if (!chosen || !chosen.providerConfig) {
      throw new ForbiddenException(
        `AI model ${modelId} was not found for this user`,
      );
    }
    const cfg = chosen.providerConfig;
    const apiKey = cfg.encryptedApiKey
      ? decryptSecret(cfg.encryptedApiKey, this.getMasterKey())
      : '';
    return {
      id: chosen.id,
      providerConfigId: cfg.id,
      userId: chosen.userId,
      provider: cfg.provider,
      model: chosen.model,
      baseUrl: cfg.baseUrl,
      apiFormat: cfg.apiFormat,
      apiKey,
      capabilities: chosen.capabilities ?? null,
    };
  }

  async getTranscriptionConfig(
    userId: string,
    preferredConfigId?: string,
    preferredProvider?: string,
  ): Promise<DecryptedAiConfig> {
    await this.usersService.findOne(userId);
    const configs = await this.configRepository.find({
      where: { userId, isEnabled: true },
      order: { createdAt: 'DESC' },
    });

    const transcriptionProviders = new Set<AiProvider>([
      AiProvider.GROQ,
      AiProvider.OPENAI,
    ]);

    let chosen: AiProviderConfig | undefined;
    if (preferredConfigId) {
      chosen = configs.find(
        (c) => c.id === preferredConfigId && transcriptionProviders.has(c.provider),
      );
      if (!chosen) {
        const model = await this.modelRepository.findOne({
          where: { id: preferredConfigId, userId },
          relations: { providerConfig: true },
        });
        if (
          model?.providerConfig &&
          transcriptionProviders.has(model.providerConfig.provider)
        ) {
          chosen = model.providerConfig;
        }
      }
    }

    if (!chosen && preferredProvider) {
      const normalized = preferredProvider.trim().toLowerCase() as AiProvider;
      chosen = configs.find((c) => c.provider === normalized);
    }

    if (!chosen) {
      chosen =
        configs.find((c) => c.provider === AiProvider.GROQ) ??
        configs.find((c) => c.provider === AiProvider.OPENAI);
    }

    if (!chosen) {
      throw new ForbiddenException(
        'No Groq or OpenAI provider configured for voice transcription.',
      );
    }

    const apiKey = chosen.encryptedApiKey
      ? decryptSecret(chosen.encryptedApiKey, this.getMasterKey())
      : '';

    return {
      id: chosen.id,
      providerConfigId: chosen.id,
      userId: chosen.userId,
      provider: chosen.provider,
      model:
        chosen.provider === AiProvider.GROQ
          ? 'whisper-large-v3-turbo'
          : 'whisper-1',
      baseUrl: chosen.baseUrl,
      apiFormat: chosen.apiFormat,
      apiKey,
      capabilities: null,
    };
  }

  async updateCapabilities(
    modelId: string,
    patch: Partial<ModelCapabilities>,
  ): Promise<void> {
    const existing = await this.modelRepository.findOne({
      where: { id: modelId },
    });
    if (!existing) {
      return;
    }
    const merged: ModelCapabilities = {
      ...(existing.capabilities ?? {}),
      ...patch,
    };
    await this.modelRepository.update({ id: modelId }, { capabilities: merged });
  }

  async touchLastUsed(modelId: string): Promise<void> {
    await this.modelRepository.update(
      { id: modelId },
      { lastUsedAt: new Date() },
    );
  }

  async updateQuotaSnapshot(
    modelId: string,
    snapshot: QuotaSnapshot,
  ): Promise<void> {
    await this.modelRepository.update(
      { id: modelId },
      {
        quotaSnapshot: snapshot,
        quotaUpdatedAt: new Date(),
      },
    );
  }

  async refreshQuota(
    userId: string,
    modelId: string,
    fetchFn: typeof fetch = fetch,
  ): Promise<SanitizedAiModel> {
    const model = await this.modelRepository.findOne({
      where: { id: modelId, userId },
      relations: { providerConfig: true },
    });
    if (!model || !model.providerConfig) {
      throw new NotFoundException(`AI model ${modelId} was not found`);
    }

    const cfg = model.providerConfig;
    if (cfg.provider === AiProvider.OPENROUTER && cfg.encryptedApiKey) {
      const apiKey = decryptSecret(cfg.encryptedApiKey, this.getMasterKey());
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
        await this.modelRepository.update(
          { id: model.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        await this.configRepository.update(
          { id: cfg.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        model.quotaSnapshot = snapshot;
        model.quotaUpdatedAt = now;
      }
    } else if (cfg.provider === AiProvider.OLLAMA_CLOUD && cfg.encryptedApiKey) {
      const apiKey = decryptSecret(cfg.encryptedApiKey, this.getMasterKey());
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
        await this.modelRepository.update(
          { id: model.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        await this.configRepository.update(
          { id: cfg.id },
          { quotaSnapshot: snapshot, quotaUpdatedAt: now },
        );
        model.quotaSnapshot = snapshot;
        model.quotaUpdatedAt = now;
      }
    }

    return this.sanitizeModel(model);
  }
}
