import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { normalizeProviderInput } from '../ai-provider.registry';
import { AiApiFormat, AiProvider } from '../entities/ai-provider-config.entity';

export class ProviderModelSelectionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  displayName?: string;
}

export class CreateProviderConnectionDto {
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider!: AiProvider;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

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
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProviderModelSelectionDto)
  models?: ProviderModelSelectionDto[];
}

export class UpdateProviderConnectionDto {
  @IsOptional()
  @Transform(({ value }) => normalizeProviderInput(value))
  @IsEnum(AiProvider)
  provider?: AiProvider;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  label?: string;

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
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProviderModelSelectionDto)
  models?: ProviderModelSelectionDto[];
}

export class UpdateAiModelDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  displayName?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  priority?: number;
}

export class ReorderAiConfigsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  orderedIds!: string[];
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
