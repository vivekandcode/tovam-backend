import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Task } from '../modules/tasks/entities/task.entity';
import { User } from '../modules/users/entities/user.entity';
import { UserMemory } from '../modules/users/entities/user-memory.entity';
import { AiModel } from '../modules/ai/entities/ai-model.entity';
import { AiProviderConfig } from '../modules/ai/entities/ai-provider-config.entity';
import { Conversation } from '../modules/conversations/entities/conversation.entity';
import { Message } from '../modules/conversations/entities/message.entity';
import { ConversationSummary } from '../modules/conversations/entities/conversation-summary.entity';
import { ApiLog } from '../modules/api-logs/entities/api-log.entity';
import { Notification } from '../modules/notifications/entities/notification.entity';
import { Expense } from '../modules/expenses/entities/expense.entity';
import { ExchangeRate } from '../modules/expenses/entities/exchange-rate.entity';
import { UserSetting } from '../modules/settings/entities/user-setting.entity';
import { AppLookup } from '../modules/lookups/entities/app-lookup.entity';
import { Role } from '../modules/roles/entities/role.entity';
import { RolePermission } from '../modules/roles/entities/role-permission.entity';

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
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
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
  ssl: { rejectUnauthorized: false },
});

export default dataSource;
