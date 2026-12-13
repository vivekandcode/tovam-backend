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
import { AppLookup } from '../../lookups/entities/app-lookup.entity';

const numericTransformer = {
  to: (value: number) => value,
  from: (value: string | number) => Number(value),
};

@Entity({ name: 'expenses' })
@Index('IDX_expenses_user_expense_date', ['userId', 'expenseDate'])
@Index('IDX_expenses_user_created_at', ['userId', 'createdAt'])
@Index('IDX_expenses_user_type_id', ['userId', 'expenseTypeId'])
export class Expense {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ name: 'expense_type_id', type: 'uuid', nullable: true })
  expenseTypeId!: string | null;

  @ManyToOne(() => AppLookup, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'expense_type_id' })
  expenseType!: AppLookup | null;

  @Column({ name: 'type_name', type: 'varchar', length: 80 })
  typeName!: string;

  @Column({ type: 'varchar', length: 500 })
  description!: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  amount!: number;

  @Column({ type: 'varchar', length: 10, default: 'INR' })
  currency!: string;

  @Column({ name: 'expense_date', type: 'date' })
  expenseDate!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
