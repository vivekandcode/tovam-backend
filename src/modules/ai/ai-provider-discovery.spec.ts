import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AiProviderDiscoveryService } from './ai-provider-discovery.service';
import { getProviderMetadata, listAiProviders } from './ai-provider.registry';
import { AiApiFormat, AiProvider } from './entities/ai-provider-config.entity';
import { parseRateLimitHeaders, parseResetTimestamp } from './utils/rate-limit.util';
import { validateSafeBaseUrl } from './utils/url-security.util';

describe('ai-provider.registry', () => {
  it('returns metadata for all 6 required providers', () => {
    const providers = listAiProviders();
    const ids = providers.map((p) => p.id);
    assert.deepEqual(ids, [
      'GEMINI',
      'OPENAI',
      'GROQ',
      'OPENROUTER',
      'OLLAMA_CLOUD',
      'OLLAMA_LOCAL',
    ]);

    const gemini = getProviderMetadata('GEMINI');
    assert.equal(gemini?.apiFormat, AiApiFormat.OPENAI_COMPATIBLE);
    assert.equal(
      gemini?.defaultBaseUrl,
      'https://generativelanguage.googleapis.com/v1beta/openai',
    );

    const ollamaLocal = getProviderMetadata(AiProvider.OLLAMA_LOCAL);
    assert.equal(ollamaLocal?.requiresApiKey, false);
    assert.equal(ollamaLocal?.allowsLocalhost, true);
  });
});

describe('url-security.util', () => {
  it('blocks localhost and metadata IPs for cloud providers', async () => {
    await assert.rejects(
      () => validateSafeBaseUrl('http://localhost:11434/v1', { allowLocalhost: false }),
      (err: unknown) => err instanceof BadRequestException,
    );
    await assert.rejects(
      () => validateSafeBaseUrl('http://169.254.169.254/latest/meta-data', { allowLocalhost: false }),
      (err: unknown) => err instanceof BadRequestException,
    );
    await assert.rejects(
      () =>
        validateSafeBaseUrl(
          'https://evil.example.com/v1',
          { allowLocalhost: false },
          async () => [{ address: '127.0.0.1' }],
        ),
      (err: unknown) => err instanceof BadRequestException,
    );
  });

  it('allows localhost for Ollama Local', async () => {
    const url = await validateSafeBaseUrl('http://localhost:11434/v1/', {
      allowLocalhost: true,
    });
    assert.equal(url, 'http://localhost:11434/v1');
  });
});

describe('AiProviderDiscoveryService', () => {
  it('normalizes discovered models and strips models/ prefix', async () => {
    const service = new AiProviderDiscoveryService();
    service.setFetchForTesting(async () => {
      return new Response(
        JSON.stringify({
          data: [
            { id: 'models/gemini-2.5-flash', display_name: 'Gemini 2.5 Flash' },
            { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const models = await service.discoverModels({
      provider: AiProvider.GEMINI,
      apiKey: 'AIza-secret-test-key',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    });

    assert.deepEqual(models, [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
    ]);
  });

  it('maps 401 invalid API key without exposing the key', async () => {
    const service = new AiProviderDiscoveryService();
    const secret = 'sk-super-secret-value-1234';
    service.setFetchForTesting(async () => {
      return new Response(
        JSON.stringify({ error: { message: 'Incorrect API key provided' } }),
        { status: 401 },
      );
    });

    await assert.rejects(
      () =>
        service.discoverModels({
          provider: AiProvider.OPENAI,
          apiKey: secret,
        }),
      (err: unknown) => {
        assert.ok(err instanceof UnauthorizedException);
        assert.equal(err.message.includes(secret), false);
        return true;
      },
    );
  });

  it('maps 429 rate limit and quota errors distinctly', async () => {
    const service = new AiProviderDiscoveryService();
    service.setFetchForTesting(async () => {
      return new Response(
        JSON.stringify({ error: { message: 'Insufficient quota for billing' } }),
        { status: 429 },
      );
    });

    await assert.rejects(
      () =>
        service.testConnection({
          provider: AiProvider.OPENAI,
          apiKey: 'sk-test-12345678',
          model: 'gpt-4o-mini',
        }),
      (err: unknown) => err instanceof HttpException && err.getStatus() === 402,
    );
  });

  it('returns success on valid testConnection and maps network errors', async () => {
    const service = new AiProviderDiscoveryService();
    service.setFetchForTesting(async () => {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'pong' } }] }),
        { status: 200 },
      );
    });

    const result = await service.testConnection({
      provider: AiProvider.GROQ,
      apiKey: 'gsk-test-12345678',
      model: 'llama-3.3-70b-versatile',
    });
    assert.deepEqual(result, {
      success: true,
      message: 'Connection successful',
    });

    service.setFetchForTesting(async () => {
      throw new Error('ECONNREFUSED');
    });

    await assert.rejects(
      () =>
        service.testConnection({
          provider: AiProvider.GROQ,
          apiKey: 'gsk-test-12345678',
          model: 'llama-3.3-70b-versatile',
        }),
      (err: unknown) => err instanceof BadGatewayException,
    );
  });
});

describe('rate-limit.util', () => {
  it('parses Groq/OpenAI rate-limit headers into QuotaSnapshot', () => {
    const nowMs = Date.parse('2026-12-09T06:00:00.000Z');
    const snapshot = parseRateLimitHeaders(
      {
        'x-ratelimit-limit-requests': '14400',
        'x-ratelimit-remaining-requests': '14370',
        'x-ratelimit-reset-requests': '2m30s',
        'x-ratelimit-limit-tokens': '18000',
        'x-ratelimit-remaining-tokens': '17500',
        'x-ratelimit-reset-tokens': '10s',
      },
      200,
      nowMs,
    );

    assert.ok(snapshot);
    assert.equal(snapshot.source, 'headers');
    assert.equal(snapshot.limitRequests, 14400);
    assert.equal(snapshot.remainingRequests, 14370);
    assert.equal(snapshot.requestsResetAt, '2026-12-09T06:02:30.000Z');
    assert.equal(snapshot.remainingTokens, 17500);
    assert.equal(snapshot.tokensResetAt, '2026-12-09T06:00:10.000Z');
  });

  it('returns null when provider sends no rate-limit headers and status is 200', () => {
    const snapshot = parseRateLimitHeaders({ 'content-type': 'application/json' }, 200);
    assert.equal(snapshot, null);
    assert.equal(parseResetTimestamp(undefined), null);
  });
});

