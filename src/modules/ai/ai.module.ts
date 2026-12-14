import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiLogsModule } from '../api-logs/api-logs.module';
import { AuthModule } from '../auth/auth.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { TasksModule } from '../tasks/tasks.module';
import { UsersModule } from '../users/users.module';
import { AiConfigService } from './ai-config.service';
import { AiProviderDiscoveryService } from './ai-provider-discovery.service';
import {
  AiProviderConfigsController,
  AiProvidersController,
} from './ai-providers.controller';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiModel } from './entities/ai-model.entity';
import { AiProviderConfig } from './entities/ai-provider-config.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiProviderConfig, AiModel]),
    ApiLogsModule,
    AuthModule,
    ConversationsModule,
    ExpensesModule,
    TasksModule,
    UsersModule,
  ],
  controllers: [AiController, AiProvidersController, AiProviderConfigsController],
  providers: [AiConfigService, AiProviderDiscoveryService, AiService],
  exports: [AiConfigService, AiProviderDiscoveryService, AiService],
})
export class AiModule {}

