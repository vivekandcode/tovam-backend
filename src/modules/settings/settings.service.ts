import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import {
  AUTO_SAVE_DELAY_SETTING_KEY,
  CURRENCY_SETTING_KEY,
  DEFAULT_AUTO_SAVE_DELAY_SECONDS,
  DEFAULT_CURRENCY,
  UserSetting,
} from './entities/user-setting.entity';

export interface UserSettingsResponse extends UserSetting {
  currency: string;
  autoSaveDelaySeconds: number;
}

@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(UserSetting)
    private readonly settingsRepository: Repository<UserSetting>,
  ) {}

  private async getOrCreateSetting(
    userId: string,
    setting: string,
    defaultValue: string,
  ): Promise<UserSetting> {
    const existing = await this.settingsRepository.findOne({
      where: { userId, setting },
    });
    if (existing) {
      return existing;
    }

    const created = this.settingsRepository.create({
      userId,
      setting,
      value: defaultValue,
    });
    return this.settingsRepository.save(created);
  }

  async getOrCreate(userId: string): Promise<UserSettingsResponse> {
    const [currencyRow, autoSaveRow] = await Promise.all([
      this.getOrCreateSetting(userId, CURRENCY_SETTING_KEY, DEFAULT_CURRENCY),
      this.getOrCreateSetting(
        userId,
        AUTO_SAVE_DELAY_SETTING_KEY,
        String(DEFAULT_AUTO_SAVE_DELAY_SECONDS),
      ),
    ]);
    const parsedDelay = Number(autoSaveRow.value);
    const autoSaveDelaySeconds = Number.isFinite(parsedDelay)
      ? Math.max(0, Math.min(60, Math.round(parsedDelay)))
      : DEFAULT_AUTO_SAVE_DELAY_SECONDS;

    return {
      ...currencyRow,
      currency: currencyRow.value,
      autoSaveDelaySeconds,
    };
  }

  async findAll(userId: string): Promise<UserSetting[]> {
    await this.getOrCreateSetting(
      userId,
      CURRENCY_SETTING_KEY,
      DEFAULT_CURRENCY,
    );
    return this.settingsRepository.find({
      where: { userId },
      order: { setting: 'ASC' },
    });
  }

  async update(
    userId: string,
    dto: UpdateSettingsDto,
  ): Promise<UserSettingsResponse> {
    if (dto.currency !== undefined) {
      const currencyRow = await this.getOrCreateSetting(
        userId,
        CURRENCY_SETTING_KEY,
        DEFAULT_CURRENCY,
      );
      currencyRow.value = dto.currency;
      await this.settingsRepository.save(currencyRow);
    }

    if (dto.autoSaveDelaySeconds !== undefined) {
      const autoSaveRow = await this.getOrCreateSetting(
        userId,
        AUTO_SAVE_DELAY_SETTING_KEY,
        String(DEFAULT_AUTO_SAVE_DELAY_SECONDS),
      );
      autoSaveRow.value = String(dto.autoSaveDelaySeconds);
      await this.settingsRepository.save(autoSaveRow);
    }

    if (dto.setting !== undefined) {
      if (dto.value === undefined) {
        throw new BadRequestException(
          'value is required when setting is provided',
        );
      }
      const key = dto.setting.trim();
      const row = await this.getOrCreateSetting(userId, key, dto.value);
      row.value = dto.value;
      await this.settingsRepository.save(row);
    }

    return this.getOrCreate(userId);
  }
}
