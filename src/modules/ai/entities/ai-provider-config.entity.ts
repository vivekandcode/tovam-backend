import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { AiModel } from './ai-model.entity';

export enum AiProvider {
  GEMINI = 'gemini',
  OPENAI = 'openai',
  ANTHROPIC = 'anthropic',
  GROQ = 'groq',
  OPENROUTER = 'openrouter',
  OLLAMA_CLOUD = 'ollama_cloud',
  OLLAMA_LOCAL = 'ollama_local',
}

export enum AiApiFormat {
  OPENAI_COMPATIBLE = 'OPENAI_COMPATIBLE',
  GEMINI = 'GEMINI',
  ANTHROPIC = 'ANTHROPIC',
}

export interface QuotaSnapshot {
  source: 'api' | 'headers';
  limitRequests?: number | null;
  remainingRequests?: number | null;
  requestsResetAt?: string | null;
  limitTokens?: number | null;
  remainingTokens?: number | null;
  tokensResetAt?: string | null;
  creditLimit?: number | null;
  creditRemaining?: number | null;
  creditReset?: string | null;
  usage?: number | null;
  lastRateLimitedAt?: string | null;
}

export interface ModelCapabilities {
  tools?: boolean;
}

@Entity({ name: 'ai_provider_configs' })
@Index('IDX_ai_provider_configs_user_id', ['userId'])
export class AiProviderConfig {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({
    type: 'enum',
    enum: AiProvider,
    enumName: 'ai_provider_configs_provider_enum',
  })
  provider!: AiProvider;

  @Column({ type: 'varchar', length: 100, nullable: true })
  label!: string | null;

  @Column({ name: 'base_url', type: 'varchar', length: 255, nullable: true })
  baseUrl!: string | null;

  @Column({
    name: 'api_format',
    type: 'varchar',
    length: 30,
    default: AiApiFormat.OPENAI_COMPATIBLE,
  })
  apiFormat!: AiApiFormat;

  @Column({ name: 'encrypted_api_key', type: 'text' })
  encryptedApiKey!: string;

  @Column({ name: 'key_hint', type: 'varchar', length: 24 })
  keyHint!: string;

  @Column({ name: 'is_enabled', type: 'boolean', default: true })
  isEnabled!: boolean;

  @Column({ name: 'quota_snapshot', type: 'jsonb', nullable: true })
  quotaSnapshot!: QuotaSnapshot | null;

  @Column({ name: 'quota_updated_at', type: 'timestamptz', nullable: true })
  quotaUpdatedAt!: Date | null;

  @OneToMany('AiModel', 'providerConfig')
  models?: AiModel[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
