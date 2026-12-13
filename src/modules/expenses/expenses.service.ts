import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateExpenseTypeDto } from './dto/create-expense-type.dto';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ExpensePeriod, ExpenseQueryDto } from './dto/expense-query.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';
import { ExpenseType } from './entities/expense-type.entity';
import { Expense } from './entities/expense.entity';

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
    @InjectRepository(ExpenseType)
    private readonly expenseTypesRepository: Repository<ExpenseType>,
  ) {}

  findAllTypes(userId: string): Promise<ExpenseType[]> {
    return this.expenseTypesRepository.find({
      where: { userId },
      order: { name: 'ASC' },
    });
  }

  async createType(
    userId: string,
    dto: CreateExpenseTypeDto,
  ): Promise<ExpenseType> {
    const trimmedName = dto.name.trim();
    const existing = await this.expenseTypesRepository
      .createQueryBuilder('type')
      .where('type.userId = :userId', { userId })
      .andWhere('LOWER(type.name) = LOWER(:name)', { name: trimmedName })
      .getOne();

    if (existing) {
      throw new ConflictException(
        `Expense type "${trimmedName}" already exists`,
      );
    }

    const expenseType = this.expenseTypesRepository.create({
      userId,
      name: trimmedName,
    });
    return this.expenseTypesRepository.save(expenseType);
  }

  async findOrCreateTypeByName(
    userId: string,
    name: string,
  ): Promise<ExpenseType> {
    const trimmedName = name.trim();
    const existing = await this.expenseTypesRepository
      .createQueryBuilder('type')
      .where('type.userId = :userId', { userId })
      .andWhere('LOWER(type.name) = LOWER(:name)', { name: trimmedName })
      .getOne();

    if (existing) {
      return existing;
    }

    const expenseType = this.expenseTypesRepository.create({
      userId,
      name: trimmedName,
    });
    return this.expenseTypesRepository.save(expenseType);
  }

  async findOneType(userId: string, id: string): Promise<ExpenseType> {
    const expenseType = await this.expenseTypesRepository.findOne({
      where: { id, userId },
    });
    if (!expenseType) {
      throw new NotFoundException(`Expense type ${id} was not found`);
    }
    return expenseType;
  }

  async removeType(userId: string, id: string): Promise<void> {
    const expenseType = await this.findOneType(userId, id);
    await this.expenseTypesRepository.remove(expenseType);
  }

  async findAll(userId: string, query: ExpenseQueryDto = {}): Promise<Expense[]> {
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

    return qb
      .orderBy('expense.expenseDate', 'DESC')
      .addOrderBy('expense.createdAt', 'DESC')
      .getMany();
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
    const expense = this.expensesRepository.create({
      userId,
      expenseTypeId: expenseType.id,
      typeName: expenseType.name,
      description: dto.description.trim(),
      amount: Number(dto.amount),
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
      const expenseType = await this.findOneType(userId, dto.expenseTypeId);
      expense.expenseTypeId = expenseType.id;
      expense.expenseType = expenseType;
      expense.typeName = expenseType.name;
    }

    if (dto.description !== undefined) {
      expense.description = dto.description.trim();
    }

    if (dto.amount !== undefined) {
      expense.amount = Number(dto.amount);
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
