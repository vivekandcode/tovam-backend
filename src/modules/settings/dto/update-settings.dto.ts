import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import {
  SUPPORTED_CURRENCIES,
  SupportedCurrency,
} from '../entities/user-setting.entity';

export class UpdateSettingsDto {
  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES)
  currency?: SupportedCurrency;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  autoSaveDelaySeconds?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  setting?: string;

  @IsOptional()
  @IsString()
  value?: string;
}
