import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ConversationStatus } from '../entities/conversation.entity';

export class CreateConversationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title!: string;

  @IsOptional()
  @IsUUID()
  aiProviderConfigId?: string;

  @IsOptional()
  @IsUUID()
  aiModelId?: string;
}

export class UpdateConversationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title?: string;

  @IsOptional()
  @IsEnum(ConversationStatus)
  status?: ConversationStatus;

  @IsOptional()
  @IsUUID()
  aiProviderConfigId?: string;

  @IsOptional()
  @IsUUID()
  aiModelId?: string;
}

