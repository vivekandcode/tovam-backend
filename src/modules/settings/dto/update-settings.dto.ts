import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import {
  SUPPORTED_CURRENCIES,
  SupportedCurrency,
} from '../entities/user-setting.entity';

export class UpdateSettingsDto {
  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES)
  currency?: SupportedCurrency;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  setting?: string;

  @IsOptional()
  @IsString()
  value?: string;
}
