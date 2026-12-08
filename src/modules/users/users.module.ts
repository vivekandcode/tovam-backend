import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserMemory } from './entities/user-memory.entity';
import { User } from './entities/user.entity';
import { UserMemoriesController } from './user-memories.controller';
import { UserMemoriesService } from './user-memories.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, UserMemory])],
  controllers: [UsersController, UserMemoriesController],
  providers: [UsersService, UserMemoriesService],
  exports: [UsersService, UserMemoriesService],
})
export class UsersModule {}
