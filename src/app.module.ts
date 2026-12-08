import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule } from './health/health.module';
import { TasksModule } from './tasks/tasks.module';
import { Task } from './tasks/entities/task.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isProduction = config.get('NODE_ENV') === 'production';
        return {
          type: 'postgres' as const,
          url: config.getOrThrow<string>('DATABASE_URL'),
          entities: [Task],
          synchronize: !isProduction,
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
  ],
})
export class AppModule {}
