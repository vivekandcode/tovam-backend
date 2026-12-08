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
import { Conversation } from '../../conversations/entities/conversation.entity';
import { User } from './user.entity';

@Entity({ name: 'user_memories' })
@Index('IDX_user_memories_user_active_importance', ['userId', 'isActive', 'importance'])
@Index('IDX_user_memories_user_category', ['userId', 'category'])
@Index('IDX_user_memories_source_conversation_id', ['sourceConversationId'])
export class UserMemory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ type: 'varchar', length: 80, nullable: true })
  category!: string | null;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'source_conversation_id', type: 'uuid', nullable: true })
  sourceConversationId!: string | null;

  @ManyToOne(() => Conversation, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'source_conversation_id' })
  sourceConversation!: Conversation | null;

  @Column({ type: 'smallint', default: 3 })
  importance!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

