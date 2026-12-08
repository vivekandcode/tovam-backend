import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Task } from '../tasks/entities/task.entity';

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Task],
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
  ssl: { rejectUnauthorized: false },
});

export default dataSource;
