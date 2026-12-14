import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import {
  AiProviderConfig,
  ModelCapabilities,
  QuotaSnapshot,
} from './ai-provider-config.entity';

@Entity({ name: 'ai_models' })
@Index('UQ_ai_models_provider_model', ['providerConfigId', 'model'], {
  unique: true,
})
@Index('IDX_ai_models_user_enabled_priority', ['userId', 'isEnabled', 'priority'])
export class AiModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'provider_config_id', type: 'uuid' })
  providerConfigId!: string;

  @ManyToOne(() => AiProviderConfig, (config) => config.models, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'provider_config_id' })
  providerConfig!: AiProviderConfig;

  @Column({ type: 'varchar', length: 120 })
  model!: string;

  @Column({ name: 'display_name', type: 'varchar', length: 120, nullable: true })
  displayName!: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: false })
  isActive!: boolean;

  @Column({ name: 'is_enabled', type: 'boolean', default: true })
  isEnabled!: boolean;

  @Column({ type: 'integer', default: 0 })
  priority!: number;

  @Column({ type: 'jsonb', nullable: true })
  capabilities!: ModelCapabilities | null;

  @Column({ name: 'quota_snapshot', type: 'jsonb', nullable: true })
  quotaSnapshot!: QuotaSnapshot | null;

  @Column({ name: 'quota_updated_at', type: 'timestamptz', nullable: true })
  quotaUpdatedAt!: Date | null;

  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
  lastUsedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

