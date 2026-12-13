import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export const EXPENSE_PERIODS = [
  'day',
  'month',
  'last_month',
  'year',
  'all',
] as const;

export type ExpensePeriod = (typeof EXPENSE_PERIODS)[number];

export class ExpenseQueryDto {
  @IsOptional()
  @IsIn(EXPENSE_PERIODS)
  period?: ExpensePeriod;

  @IsOptional()
  @IsUUID()
  expenseTypeId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
