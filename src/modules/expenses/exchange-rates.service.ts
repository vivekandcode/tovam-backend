import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SUPPORTED_CURRENCIES } from '../settings/entities/user-setting.entity';
import { ExchangeRate } from './entities/exchange-rate.entity';

const OPEN_EXCHANGE_RATE_URL = 'https://open.er-api.com/v6/latest/USD';
const RATE_TTL_MS = 24 * 60 * 60 * 1000;

const FALLBACK_USD_RATES: Record<string, number> = {
  USD: 1,
  INR: 85,
  EUR: 0.92,
  GBP: 0.79,
  AED: 3.67,
  SGD: 1.34,
  AUD: 1.54,
  CAD: 1.4,
  JPY: 150,
};

@Injectable()
export class ExchangeRatesService {
  private readonly logger = new Logger(ExchangeRatesService.name);

  constructor(
    @InjectRepository(ExchangeRate)
    private readonly ratesRepository: Repository<ExchangeRate>,
  ) {}

  async getRatesMap(): Promise<Record<string, number>> {
    const existing = await this.ratesRepository.find({
      where: { baseCurrency: 'USD' },
    });

    const now = Date.now();
    const isStale =
      existing.length === 0 ||
      existing.some((r) => now - new Date(r.fetchedAt).getTime() > RATE_TTL_MS);

    if (isStale) {
      await this.refreshRates();
    }

    const latest = await this.ratesRepository.find({
      where: { baseCurrency: 'USD' },
    });

    const map: Record<string, number> = { ...FALLBACK_USD_RATES };
    for (const row of latest) {
      if (Number.isFinite(row.rate) && row.rate > 0) {
        map[row.targetCurrency] = row.rate;
      }
    }
    map.USD = 1;
    return map;
  }

  async refreshRates(): Promise<void> {
    try {
      const response = await fetch(OPEN_EXCHANGE_RATE_URL);
      if (!response.ok) {
        this.logger.warn(
          `Failed to fetch daily exchange rates (${response.status})`,
        );
        return;
      }
      const data = (await response.json()) as {
        result?: string;
        rates?: Record<string, number>;
      };
      if (!data.rates) {
        return;
      }

      const fetchedAt = new Date();
      for (const currency of SUPPORTED_CURRENCIES) {
        const rateValue = currency === 'USD' ? 1 : data.rates[currency];
        if (typeof rateValue !== 'number' || !Number.isFinite(rateValue) || rateValue <= 0) {
          continue;
        }

        const existing = await this.ratesRepository.findOne({
          where: { baseCurrency: 'USD', targetCurrency: currency },
        });
        if (existing) {
          existing.rate = rateValue;
          existing.fetchedAt = fetchedAt;
          await this.ratesRepository.save(existing);
        } else {
          const created = this.ratesRepository.create({
            baseCurrency: 'USD',
            targetCurrency: currency,
            rate: rateValue,
            fetchedAt,
          });
          await this.ratesRepository.save(created);
        }
      }
    } catch (error) {
      this.logger.warn(
        `Exchange rate refresh failed, using cached/fallback rates: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
    }
  }

  convert(
    amount: number,
    fromCurrency: string,
    toCurrency: string,
    ratesMap: Record<string, number>,
  ): number {
    if (fromCurrency === toCurrency) {
      return Number(amount.toFixed(2));
    }
    const fromRate = ratesMap[fromCurrency] ?? 1;
    const toRate = ratesMap[toCurrency] ?? 1;
    const amountInUsd = amount / fromRate;
    const converted = amountInUsd * toRate;
    return Math.round(converted * 100) / 100;
  }
}
