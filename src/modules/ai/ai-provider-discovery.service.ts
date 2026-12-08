import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { getProviderMetadata } from './ai-provider.registry';
import { AiApiFormat, AiProvider } from './entities/ai-provider-config.entity';
import { FetchLike } from './providers/llm-client';
import { validateSafeBaseUrl } from './utils/url-security.util';

export interface DiscoveredModel {
  id: string;
  name: string;
}

export interface DiscoverModelsInput {
  provider: AiProvider;
  apiKey?: string;
  baseUrl?: string;
}

export interface TestConnectionInput {
  provider: AiProvider;
  apiKey?: string;
  baseUrl?: string;
  model: string;
}

export interface TestConnectionResult {
  success: boolean;
  message: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

@Injectable()
export class AiProviderDiscoveryService {
  private fetchFn: FetchLike = fetch;

  setFetchForTesting(fetchFn: FetchLike): void {
    this.fetchFn = fetchFn;
  }

  async discoverModels(input: DiscoverModelsInput): Promise<DiscoveredModel[]> {
    const meta = getProviderMetadata(input.provider);
    if (!meta) {
      throw new BadRequestException(`Unsupported AI provider: ${input.provider}`);
    }
    if (!meta.supportsModelDiscovery) {
      throw new BadRequestException(
        `${meta.name} does not support automatic model discovery. Please enter the model ID manually.`,
      );
    }

    const apiKey = input.apiKey?.trim() ?? '';
    if (meta.requiresApiKey && !apiKey) {
      throw new BadRequestException(`API key is required for ${meta.name}.`);
    }

    const baseUrl = await validateSafeBaseUrl(
      input.baseUrl?.trim() || meta.defaultBaseUrl,
      {
        allowLocalhost: meta.allowsLocalhost,
        requireHttpsInProduction: true,
      },
    );

    const headers: Record<string, string> = {};
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await this.performFetch(
      `${baseUrl}/models`,
      { method: 'GET', headers, redirect: 'manual' },
      meta.name,
    );

    if (!response.ok) {
      await this.throwMappedProviderError(response, meta.name, 'discover-models');
    }

    const payload = (await this.safeParseJson(response)) as {
      data?: Array<{
        id?: string;
        name?: string;
        display_name?: string;
        is_free?: boolean;
        free?: boolean;
        pricing?: { prompt?: string | number; completion?: string | number };
      }>;
      models?: Array<{
        id?: string;
        name?: string;
        displayName?: string;
        is_free?: boolean;
        free?: boolean;
        pricing?: { prompt?: string | number; completion?: string | number };
      }>;
    };

    const rawItems = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.models)
        ? payload.models
        : [];

    const normalized: DiscoveredModel[] = [];
    const seen = new Set<string>();

    for (const item of rawItems) {
      const rawId = (item.id ?? item.name ?? '').trim();
      if (!rawId) continue;
      const id = rawId.startsWith('models/') ? rawId.slice('models/'.length) : rawId;
      if (!this.isFreeModel(item, id)) continue;
      if (seen.has(id)) continue;
      seen.add(id);

      const displayName =
        ('display_name' in item ? item.display_name : undefined) ??
        ('displayName' in item ? item.displayName : undefined) ??
        item.name ??
        id;

      normalized.push({ id, name: displayName.trim() || id });
    }

    return normalized.sort((a, b) => a.name.localeCompare(b.name));
  }

  private isFreeModel(
    item: {
      is_free?: boolean;
      free?: boolean;
      pricing?: { prompt?: string | number; completion?: string | number };
    },
    id: string,
  ): boolean {
    if (item.is_free === true || item.free === true || id.endsWith(':free')) {
      return true;
    }
    if (item.is_free === false || item.free === false) {
      return false;
    }
    if (item.pricing) {
      const promptCost = Number(item.pricing.prompt ?? 0);
      const completionCost = Number(item.pricing.completion ?? 0);
      return promptCost === 0 && completionCost === 0;
    }
    return true;
  }

  async testConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
    const meta = getProviderMetadata(input.provider);
    if (!meta) {
      throw new BadRequestException(`Unsupported AI provider: ${input.provider}`);
    }

    const apiKey = input.apiKey?.trim() ?? '';
    if (meta.requiresApiKey && !apiKey) {
      throw new BadRequestException(`API key is required for ${meta.name}.`);
    }

    const model = input.model.trim();
    if (!model) {
      throw new BadRequestException('Model ID is required to test connection.');
    }

    const baseUrl = await validateSafeBaseUrl(
      input.baseUrl?.trim() || meta.defaultBaseUrl,
      {
        allowLocalhost: meta.allowsLocalhost,
        requireHttpsInProduction: true,
      },
    );

    if (meta.apiFormat === AiApiFormat.ANTHROPIC) {
      throw new BadRequestException('Anthropic test connection is not configured.');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await this.performFetch(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers,
        redirect: 'manual',
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
        }),
      },
      meta.name,
    );

    if (!response.ok) {
      await this.throwMappedProviderError(response, meta.name, 'test-connection');
    }

    return {
      success: true,
      message: 'Connection successful',
    };
  }

  private async performFetch(
    url: string,
    init: RequestInit,
    providerName: string,
  ): Promise<Response> {
    try {
      const res = await this.fetchFn(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status >= 300 && res.status < 400) {
        throw new BadRequestException(
          `${providerName} returned an unexpected redirect response.`,
        );
      }
      return res;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new GatewayTimeoutException(
          `Connection to ${providerName} timed out.`,
        );
      }
      throw new BadGatewayException(
        `Unable to reach ${providerName}. Check the Base URL and network connectivity.`,
      );
    }
  }

  private async safeParseJson(response: Response): Promise<Record<string, unknown>> {
    try {
      const text = await response.text();
      return text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private async throwMappedProviderError(
    response: Response,
    providerName: string,
    context: 'discover-models' | 'test-connection',
  ): Promise<never> {
    const body = await this.safeParseJson(response);
    const rawMsg =
      (body.error as { message?: string } | undefined)?.message ??
      (typeof body.message === 'string' ? body.message : '') ??
      '';
    const lower = rawMsg.toLowerCase();

    if (response.status === 401 || response.status === 403) {
      throw new UnauthorizedException(
        `Invalid API key or insufficient permissions for ${providerName}.`,
      );
    }

    if (response.status === 429) {
      if (lower.includes('quota') || lower.includes('insufficient_quota') || lower.includes('billing')) {
        throw new HttpException(
          `${providerName} quota exceeded. Check your provider billing or quota.`,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      throw new HttpException(
        `${providerName} rate limit exceeded. Please wait and try again.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (
      context === 'discover-models' &&
      (response.status === 404 || response.status === 405 || response.status === 501)
    ) {
      throw new BadRequestException(
        `${providerName} does not support model discovery at this endpoint. Enter the model ID manually.`,
      );
    }

    if (
      response.status === 400 ||
      response.status === 404 ||
      lower.includes('model')
    ) {
      throw new BadRequestException(
        rawMsg || `Invalid model ID or request for ${providerName}.`,
      );
    }

    if (response.status >= 500) {
      throw new BadGatewayException(
        `${providerName} is temporarily unavailable (HTTP ${response.status}).`,
      );
    }

    throw new BadGatewayException(
      rawMsg || `${providerName} returned an error (HTTP ${response.status}).`,
    );
  }
}
