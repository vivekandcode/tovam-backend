import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule } from './health/health.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { Task } from './modules/tasks/entities/task.entity';
import { AiModule } from './modules/ai/ai.module';
import { AiModel } from './modules/ai/entities/ai-model.entity';
import { AiProviderConfig } from './modules/ai/entities/ai-provider-config.entity';
import { UsersModule } from './modules/users/users.module';
import { AuthModule } from './modules/auth/auth.module';
import { ConversationsModule } from './modules/conversations/conversations.module';
import { ApiLogsModule } from './modules/api-logs/api-logs.module';
import { ApiLog } from './modules/api-logs/entities/api-log.entity';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { Notification } from './modules/notifications/entities/notification.entity';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { Expense } from './modules/expenses/entities/expense.entity';
import { ExchangeRate } from './modules/expenses/entities/exchange-rate.entity';
import { SettingsModule } from './modules/settings/settings.module';
import { UserSetting } from './modules/settings/entities/user-setting.entity';
import { LookupsModule } from './modules/lookups/lookups.module';
import { AppLookup } from './modules/lookups/entities/app-lookup.entity';
import { Role } from './modules/roles/entities/role.entity';
import { RolePermission } from './modules/roles/entities/role-permission.entity';
import { RolesModule } from './modules/roles/roles.module';
import { User } from './modules/users/entities/user.entity';
import { UserMemory } from './modules/users/entities/user-memory.entity';
import { Conversation } from './modules/conversations/entities/conversation.entity';
import { Message } from './modules/conversations/entities/message.entity';
import { ConversationSummary } from './modules/conversations/entities/conversation-summary.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        return {
          type: 'postgres' as const,
          url: config.getOrThrow<string>('DATABASE_URL'),
          entities: [
            Task,
            User,
            Role,
            RolePermission,
            UserMemory,
            AiProviderConfig,
            AiModel,
            Conversation,
            Message,
            ConversationSummary,
            ApiLog,
            Notification,
            Expense,
            ExchangeRate,
            UserSetting,
            AppLookup,
          ],
          synchronize: false,
          logging: config.get('DB_LOGGING') === 'true',
          ssl: { rejectUnauthorized: false },
          extra: {
            max: 5,
            connectionTimeoutMillis: 10_000,
          },
        };
      },
    }),
    HealthModule,
    TasksModule,
    UsersModule,
    RolesModule,
    AuthModule,
    ConversationsModule,
    ApiLogsModule,
    NotificationsModule,
    ExpensesModule,
    SettingsModule,
    LookupsModule,
    AiModule,
  ],
})
export class AppModule { }
