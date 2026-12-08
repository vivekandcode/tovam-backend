import { NotFoundException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiLogsService } from './api-logs.service';
import { ApiLog } from './entities/api-log.entity';
import { redactHeaders, redactPayload, redactUrl } from './utils/redact-log.util';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('redact-log.util', () => {
  it('redacts sensitive query parameters from URLs', () => {
    const cleaned = redactUrl(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=AIzaSecret123&alt=json',
    );
    assert.equal(cleaned.includes('AIzaSecret123'), false);
    assert.equal(cleaned.includes('key=%5BREDACTED%5D') || cleaned.includes('key=[REDACTED]'), true);
    assert.equal(cleaned.includes('alt=json'), true);
  });

  it('redacts sensitive headers and nested payload secrets', () => {
    const headers = redactHeaders({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-super-secret',
      'x-api-key': 'ant-secret-key',
    });
    assert.deepEqual(headers, {
      'Content-Type': 'application/json',
      Authorization: '[REDACTED]',
      'x-api-key': '[REDACTED]',
    });

    const payload = redactPayload({
      model: 'gpt-4o-mini',
      apiKey: 'sk-1234',
      nested: { token: 'secret-token', prompt: 'hello' },
    });
    assert.deepEqual(payload, {
      model: 'gpt-4o-mini',
      apiKey: '[REDACTED]',
      nested: { token: '[REDACTED]', prompt: 'hello' },
    });
  });
});

describe('ApiLogsService', () => {
  it('records redacted logs and scopes queries per user', async () => {
    const store: ApiLog[] = [];
    const fakeRepo = {
      create: (data: Partial<ApiLog>) => ({
        id: `log-${store.length + 1}`,
        createdAt: new Date(),
        ...data,
      }),
      save: async (entity: ApiLog) => {
        store.push(entity);
        return entity;
      },
      findAndCount: async ({ where, skip, take }: any) => {
        const filtered = store.filter((item) => {
          if (where.userId && item.userId !== where.userId) return false;
          if (where.provider && item.provider !== where.provider) return false;
          if (where.isSuccess !== undefined && item.isSuccess !== where.isSuccess)
            return false;
          return true;
        });
        return [filtered.slice(skip, skip + take), filtered.length];
      },
      findOne: async ({ where }: any) =>
        store.find((item) => item.id === where.id && item.userId === where.userId) ??
        null,
    };

    const service = new ApiLogsService(fakeRepo as any);

    const saved = await service.record({
      userId: USER_A,
      provider: 'groq',
      model: 'llama-3.1-8b-instant',
      method: 'POST',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      requestHeaders: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer gsk_secret_value',
      },
      requestBody: { model: 'llama-3.1-8b-instant', messages: [{ role: 'user', content: 'hi' }] },
      responseStatus: 200,
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: { id: 'chatcmpl-1' },
      durationMs: 120,
      isSuccess: true,
    });

    assert.ok(saved);
    assert.equal(saved.requestHeaders?.Authorization, '[REDACTED]');

    const listA = await service.findAll(USER_A, {});
    assert.equal(listA.total, 1);
    assert.equal(listA.items[0].provider, 'groq');

    const listB = await service.findAll(USER_B, {});
    assert.equal(listB.total, 0);

    await assert.rejects(
      () => service.findOne(USER_B, saved.id),
      (err: unknown) => err instanceof NotFoundException,
    );
  });
});

