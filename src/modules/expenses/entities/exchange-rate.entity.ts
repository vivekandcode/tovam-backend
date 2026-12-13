import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

const rateTransformer = {
  to: (value: number) => value,
  from: (value: string | number) => Number(value),
};

@Entity({ name: 'exchange_rates' })
@Index('UQ_exchange_rates_base_target', ['baseCurrency', 'targetCurrency'], {
  unique: true,
})
export class ExchangeRate {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'base_currency', type: 'varchar', length: 10, default: 'USD' })
  baseCurrency!: string;

  @Column({ name: 'target_currency', type: 'varchar', length: 10 })
  targetCurrency!: string;

  @Column({
    type: 'numeric',
    precision: 18,
    scale: 8,
    transformer: rateTransformer,
  })
  rate!: number;

  @Column({ name: 'fetched_at', type: 'timestamptz' })
  fetchedAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
