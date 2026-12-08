import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ApiLogsController } from './api-logs.controller';
import { ApiLogsService } from './api-logs.service';
import { ApiLog } from './entities/api-log.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ApiLog]), AuthModule],
  controllers: [ApiLogsController],
  providers: [ApiLogsService],
  exports: [ApiLogsService],
})
export class ApiLogsModule {}

