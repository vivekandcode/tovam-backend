import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Task } from '../modules/tasks/entities/task.entity';
import { User } from '../modules/users/entities/user.entity';
import { UserMemory } from '../modules/users/entities/user-memory.entity';
import { AiProviderConfig } from '../modules/ai/entities/ai-provider-config.entity';
import { Conversation } from '../modules/conversations/entities/conversation.entity';
import { Message } from '../modules/conversations/entities/message.entity';
import { ConversationSummary } from '../modules/conversations/entities/conversation-summary.entity';
import { ApiLog } from '../modules/api-logs/entities/api-log.entity';
import { Notification } from '../modules/notifications/entities/notification.entity';
import { Expense } from '../modules/expenses/entities/expense.entity';
import { ExpenseType } from '../modules/expenses/entities/expense-type.entity';

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [
    Task,
    User,
    UserMemory,
    AiProviderConfig,
    Conversation,
    Message,
    ConversationSummary,
    ApiLog,
    Notification,
    Expense,
    ExpenseType,
  ],
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
  ssl: { rejectUnauthorized: false },
});

export default dataSource;
