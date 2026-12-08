import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';
import { normalizeProviderInput } from '../ai-provider.registry';
import { AiApiFormat, AiProvider } from '../entities/ai-provider-config.entity';

export class CreateAiConfigDto {
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider!: AiProvider;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  apiKey?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(255)
  baseUrl?: string;

  @IsOptional()
  @IsEnum(AiApiFormat)
  apiFormat?: AiApiFormat;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAiConfigDto {
  @IsOptional()
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider?: AiProvider;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(512)
  apiKey?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(255)
  baseUrl?: string;

  @IsOptional()
  @IsEnum(AiApiFormat)
  apiFormat?: AiApiFormat;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class DiscoverModelsDto {
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider!: AiProvider;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  apiKey?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(255)
  baseUrl?: string;
}

export class TestConnectionDto {
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider!: AiProvider;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  apiKey?: string;

  @IsOptional()
  @IsUrl({ require_tld: false })
  @MaxLength(255)
  baseUrl?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model!: string;
}
