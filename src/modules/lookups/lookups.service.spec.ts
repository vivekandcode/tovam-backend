import { NotFoundException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppLookup } from './entities/app-lookup.entity';
import { LookupsService } from './lookups.service';

describe('LookupsService', () => {
  function createServiceWithStore(initial: AppLookup[] = []) {
    const store = [...initial];
    const fakeRepo = {
      find: async ({ where }: any = {}) =>
        store.filter((item) => !where?.type || item.type === where.type),
      findOne: async ({ where }: any) =>
        store.find(
          (item) =>
            (where?.type === undefined || item.type === where.type) &&
            (where?.key === undefined || item.key === where.key),
        ) ?? null,
      create: (data: Partial<AppLookup>) => ({
        id: `lkp-${store.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }),
      save: async (entity: AppLookup) => {
        const idx = store.findIndex((item) => item.id === entity.id);
        if (idx >= 0) {
          store[idx] = entity;
        } else {
          store.push(entity);
        }
        return entity;
      },
    };

    const fakeDataSource = {
      transaction: async (cb: (manager: any) => Promise<any>) =>
        cb({ getRepository: () => fakeRepo }),
    };

    return {
      service: new LookupsService(fakeRepo as any, fakeDataSource as any),
      store,
    };
  }

  it('upserts new and existing (type, key) entries and supports metadata & TTL', async () => {
    const { service, store } = createServiceWithStore();

    const created = await service.upsert({
      type: 'currency',
      key: 'USD',
      value: 'USD',
      label: 'US Dollar',
      metadata: { symbol: '$' },
      sortOrder: 2,
    });
    assert.equal(created.key, 'USD');
    assert.deepEqual(created.metadata, { symbol: '$' });
    assert.equal(store.length, 1);

    const updated = await service.upsert({
      type: 'currency',
      key: 'USD',
      label: 'United States Dollar',
    });
    assert.equal(updated.id, created.id);
    assert.equal(updated.label, 'United States Dollar');
    assert.equal(updated.value, 'USD');
    assert.equal(store.length, 1);
  });

  it('filters inactive and expired entries by default', async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60_000);
    const { service } = createServiceWithStore([
      {
        id: '1',
        type: 'currency-rate',
        key: 'INR-USD',
        value: '0.0118',
        label: 'INR to USD',
        metadata: { provider: 'frankfurter' },
        isActive: true,
        sortOrder: 0,
        expiresAt: future,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: '2',
        type: 'currency-rate',
        key: 'INR-EUR',
        value: '0.0112',
        label: 'INR to EUR',
        metadata: null,
        isActive: true,
        sortOrder: 1,
        expiresAt: past,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: '3',
        type: 'currency-rate',
        key: 'INR-GBP',
        value: '0.0093',
        label: 'INR to GBP',
        metadata: null,
        isActive: false,
        sortOrder: 2,
        expiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const active = await service.findByType('currency-rate');
    assert.equal(active.length, 1);
    assert.equal(active[0].key, 'INR-USD');

    const expiredOne = await service.findOne('currency-rate', 'INR-EUR');
    assert.equal(expiredOne, null);

    const allWithFlags = await service.findByType('currency-rate', {
      includeExpired: true,
      includeInactive: true,
    });
    assert.equal(allWithFlags.length, 3);
  });

  it('bulkUpsert updates multiple entries in a transaction and deactivate throws when missing', async () => {
    const { service } = createServiceWithStore();

    const saved = await service.bulkUpsert([
      { type: 'currency-rate', key: 'USD-INR', value: '84.5' },
      { type: 'currency-rate', key: 'USD-EUR', value: '0.92' },
    ]);
    assert.equal(saved.length, 2);

    const deactivated = await service.deactivate('currency-rate', 'USD-INR');
    assert.equal(deactivated.isActive, false);

    await assert.rejects(
      () => service.deactivate('currency-rate', 'MISSING'),
      (err: unknown) => err instanceof NotFoundException,
    );
  });
});
