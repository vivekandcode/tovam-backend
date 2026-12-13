import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppLookup } from '../lookups/entities/app-lookup.entity';
import { SettingsModule } from '../settings/settings.module';
import { ExchangeRate } from './entities/exchange-rate.entity';
import { Expense } from './entities/expense.entity';
import { ExchangeRatesService } from './exchange-rates.service';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Expense, AppLookup, ExchangeRate]),
    SettingsModule,
  ],
  controllers: [ExpensesController],
  providers: [ExpensesService, ExchangeRatesService],
  exports: [ExpensesService, ExchangeRatesService],
})
export class ExpensesModule {}
