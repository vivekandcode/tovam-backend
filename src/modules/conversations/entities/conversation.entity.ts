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
import { AiModel } from '../../ai/entities/ai-model.entity';
import { AiProviderConfig } from '../../ai/entities/ai-provider-config.entity';
import { Task } from '../../tasks/entities/task.entity';
import { User } from '../../users/entities/user.entity';

export enum ConversationStatus {
  ACTIVE = 'ACTIVE',
  ARCHIVED = 'ARCHIVED',
}

@Entity({ name: 'conversations' })
@Index('IDX_conversations_user_status_updated_at', ['userId', 'status', 'updatedAt'])
@Index('IDX_conversations_task_id', ['taskId'])
@Index('IDX_conversations_ai_provider_config_id', ['aiProviderConfigId'])
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'task_id', type: 'uuid', nullable: true })
  taskId!: string | null;

  @ManyToOne(() => Task, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'task_id' })
  task!: Task | null;

  @Column({ type: 'varchar', length: 180 })
  title!: string;

  @Column({
    type: 'enum',
    enum: ConversationStatus,
    enumName: 'conversations_status_enum',
    default: ConversationStatus.ACTIVE,
  })
  status!: ConversationStatus;

  @Column({ name: 'ai_provider_config_id', type: 'uuid', nullable: true })
  aiProviderConfigId!: string | null;

  @ManyToOne(() => AiProviderConfig, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ai_provider_config_id' })
  aiProviderConfig!: AiProviderConfig | null;

  @Column({ name: 'ai_model_id', type: 'uuid', nullable: true })
  aiModelId!: string | null;

  @ManyToOne(() => AiModel, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ai_model_id' })
  aiModel!: AiModel | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

