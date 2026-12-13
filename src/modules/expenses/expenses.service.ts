import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppLookup } from '../lookups/entities/app-lookup.entity';
import { SettingsService } from '../settings/settings.service';
import { CreateExpenseTypeDto } from './dto/create-expense-type.dto';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ExpensePeriod, ExpenseQueryDto } from './dto/expense-query.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';
import { Expense } from './entities/expense.entity';
import { ExchangeRatesService } from './exchange-rates.service';

export interface ExpenseWithConversion extends Expense {
  convertedAmount: number;
  displayCurrency: string;
}

const EXPENSE_TYPE_LOOKUP = 'expense-type';

export interface ExpenseTypeItem {
  id: string;
  userId: string;
  name: string;
  createdAt: Date;
}

function formatDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPeriodRange(
  period: ExpensePeriod,
): { start: string; end: string } | null {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  switch (period) {
    case 'day': {
      const today = formatDateOnly(now);
      return { start: today, end: today };
    }
    case 'month': {
      const start = formatDateOnly(new Date(year, month, 1));
      const end = formatDateOnly(new Date(year, month + 1, 0));
      return { start, end };
    }
    case 'last_month': {
      const start = formatDateOnly(new Date(year, month - 1, 1));
      const end = formatDateOnly(new Date(year, month, 0));
      return { start, end };
    }
    case 'year': {
      return { start: `${year}-01-01`, end: `${year}-12-31` };
    }
    case 'all':
      return null;
  }
}

@Injectable()
export class ExpensesService {
  constructor(
    @InjectRepository(Expense)
    private readonly expensesRepository: Repository<Expense>,
    @InjectRepository(AppLookup)
    private readonly lookupsRepository: Repository<AppLookup>,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly settingsService: SettingsService,
  ) {}

  private buildTypeKey(userId: string, name: string): string {
    return `${userId}:${name.trim().toLowerCase()}`;
  }

  private toExpenseTypeItem(row: AppLookup, userId: string): ExpenseTypeItem {
    return {
      id: row.id,
      userId,
      name: row.value ?? row.label ?? row.key,
      createdAt: row.createdAt,
    };
  }

  async findAllTypes(userId: string): Promise<ExpenseTypeItem[]> {
    const rows = await this.lookupsRepository
      .createQueryBuilder('lookup')
      .where('lookup.type = :type', { type: EXPENSE_TYPE_LOOKUP })
      .andWhere('lookup.isActive = :isActive', { isActive: true })
      .andWhere(`lookup.metadata ->> 'userId' = :userId`, { userId })
      .orderBy('lookup.value', 'ASC')
      .getMany();

    return rows.map((row) => this.toExpenseTypeItem(row, userId));
  }

  async createType(
    userId: string,
    dto: CreateExpenseTypeDto,
  ): Promise<ExpenseTypeItem> {
    const trimmedName = dto.name.trim();
    const key = this.buildTypeKey(userId, trimmedName);
    const existing = await this.lookupsRepository.findOne({
      where: { type: EXPENSE_TYPE_LOOKUP, key },
    });

    if (existing && existing.isActive) {
      throw new ConflictException(
        `Expense type "${trimmedName}" already exists`,
      );
    }

    if (existing) {
      existing.isActive = true;
      existing.value = trimmedName;
      existing.label = trimmedName;
      existing.metadata = { ...(existing.metadata ?? {}), userId };
      const saved = await this.lookupsRepository.save(existing);
      return this.toExpenseTypeItem(saved, userId);
    }

    const lookup = this.lookupsRepository.create({
      type: EXPENSE_TYPE_LOOKUP,
      key,
      value: trimmedName,
      label: trimmedName,
      metadata: { userId },
      isActive: true,
      sortOrder: 0,
      expiresAt: null,
    });
    const saved = await this.lookupsRepository.save(lookup);
    return this.toExpenseTypeItem(saved, userId);
  }

  async findOrCreateTypeByName(
    userId: string,
    name: string,
  ): Promise<ExpenseTypeItem> {
    const trimmedName = name.trim();
    const key = this.buildTypeKey(userId, trimmedName);
    const existing = await this.lookupsRepository.findOne({
      where: { type: EXPENSE_TYPE_LOOKUP, key },
    });

    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        existing.value = trimmedName;
        existing.label = trimmedName;
        const saved = await this.lookupsRepository.save(existing);
        return this.toExpenseTypeItem(saved, userId);
      }
      return this.toExpenseTypeItem(existing, userId);
    }

    const lookup = this.lookupsRepository.create({
      type: EXPENSE_TYPE_LOOKUP,
      key,
      value: trimmedName,
      label: trimmedName,
      metadata: { userId },
      isActive: true,
      sortOrder: 0,
      expiresAt: null,
    });
    const saved = await this.lookupsRepository.save(lookup);
    return this.toExpenseTypeItem(saved, userId);
  }

  private async findOneTypeLookup(userId: string, id: string): Promise<AppLookup> {
    const lookup = await this.lookupsRepository
      .createQueryBuilder('lookup')
      .where('lookup.id = :id', { id })
      .andWhere('lookup.type = :type', { type: EXPENSE_TYPE_LOOKUP })
      .andWhere('lookup.isActive = :isActive', { isActive: true })
      .andWhere(`lookup.metadata ->> 'userId' = :userId`, { userId })
      .getOne();

    if (!lookup) {
      throw new NotFoundException(`Expense type ${id} was not found`);
    }
    return lookup;
  }

  async findOneType(userId: string, id: string): Promise<ExpenseTypeItem> {
    const lookup = await this.findOneTypeLookup(userId, id);
    return this.toExpenseTypeItem(lookup, userId);
  }

  async removeType(userId: string, id: string): Promise<void> {
    const lookup = await this.findOneTypeLookup(userId, id);
    await this.lookupsRepository.remove(lookup);
  }

  async findAll(
    userId: string,
    query: ExpenseQueryDto = {},
  ): Promise<ExpenseWithConversion[]> {
    const period: ExpensePeriod = query.period ?? 'month';
    const range = getPeriodRange(period);

    const qb = this.expensesRepository
      .createQueryBuilder('expense')
      .leftJoinAndSelect('expense.expenseType', 'expenseType')
      .where('expense.userId = :userId', { userId });

    if (range) {
      qb.andWhere('expense.expenseDate BETWEEN :start AND :end', {
        start: range.start,
        end: range.end,
      });
    }

    if (query.expenseTypeId) {
      qb.andWhere('expense.expenseTypeId = :expenseTypeId', {
        expenseTypeId: query.expenseTypeId,
      });
    }

    const trimmedSearch = query.search?.trim();
    if (trimmedSearch) {
      qb.andWhere(
        '(expense.description ILIKE :search OR expense.typeName ILIKE :search)',
        { search: `%${trimmedSearch}%` },
      );
    }

    const [expenses, settings, ratesMap] = await Promise.all([
      qb
        .orderBy('expense.expenseDate', 'DESC')
        .addOrderBy('expense.createdAt', 'DESC')
        .getMany(),
      this.settingsService.getOrCreate(userId),
      this.exchangeRatesService.getRatesMap(),
    ]);

    const displayCurrency = settings.currency;
    return expenses.map((expense) => ({
      ...expense,
      displayCurrency,
      convertedAmount: this.exchangeRatesService.convert(
        Number(expense.amount),
        expense.currency,
        displayCurrency,
        ratesMap,
      ),
    }));
  }

  async findOne(userId: string, id: string): Promise<Expense> {
    const expense = await this.expensesRepository.findOne({
      where: { id, userId },
      relations: { expenseType: true },
    });
    if (!expense) {
      throw new NotFoundException(`Expense ${id} was not found`);
    }
    return expense;
  }

  async create(userId: string, dto: CreateExpenseDto): Promise<Expense> {
    const expenseType = await this.findOneType(userId, dto.expenseTypeId);
    const currency =
      dto.currency ?? (await this.settingsService.getOrCreate(userId)).currency;
    const expense = this.expensesRepository.create({
      userId,
      expenseTypeId: expenseType.id,
      typeName: expenseType.name,
      description: dto.description.trim(),
      amount: Number(dto.amount),
      currency,
      expenseDate: dto.expenseDate.slice(0, 10),
    });
    const saved = await this.expensesRepository.save(expense);
    return this.findOne(userId, saved.id);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateExpenseDto,
  ): Promise<Expense> {
    const expense = await this.findOne(userId, id);

    if (dto.expenseTypeId !== undefined) {
      const expenseType = await this.findOneTypeLookup(userId, dto.expenseTypeId);
      expense.expenseTypeId = expenseType.id;
      expense.expenseType = expenseType;
      expense.typeName = expenseType.value ?? expenseType.label ?? expenseType.key;
    }

    if (dto.description !== undefined) {
      expense.description = dto.description.trim();
    }

    if (dto.amount !== undefined) {
      expense.amount = Number(dto.amount);
    }

    if (dto.currency !== undefined) {
      expense.currency = dto.currency;
    }

    if (dto.expenseDate !== undefined) {
      expense.expenseDate = dto.expenseDate.slice(0, 10);
    }

    await this.expensesRepository.save(expense);
    return this.findOne(userId, id);
  }

  async remove(userId: string, id: string): Promise<void> {
    const expense = await this.findOne(userId, id);
    await this.expensesRepository.remove(expense);
  }
}
