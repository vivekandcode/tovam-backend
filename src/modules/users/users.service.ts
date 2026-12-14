import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ALL_PERMISSIONS } from '../roles/roles.constants';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';
import { User } from './entities/user.entity';

export interface UserWithPermissions {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  roleId: string | null;
  role: {
    id: string;
    name: string;
    isRoot: boolean;
  } | null;
  permissions: string[];
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  findAll(): Promise<User[]> {
    return this.usersRepository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User ${id} was not found`);
    }
    return user;
  }

  async create(dto: CreateUserDto): Promise<User> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException(`User with email "${email}" already exists`);
    }

    const user = this.usersRepository.create({
      name: dto.name.trim(),
      email,
      isActive: dto.isActive ?? true,
    });
    return this.usersRepository.save(user);
  }

  async update(id: string, dto: UpdateUserDto): Promise<User> {
    const user = await this.findOne(id);
    if (dto.name !== undefined) user.name = dto.name.trim();
    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      if (email !== user.email) {
        const existing = await this.usersRepository.findOne({ where: { email } });
        if (existing) {
          throw new ConflictException(`User with email "${email}" already exists`);
        }
        user.email = email;
      }
    }
    if (dto.isActive !== undefined) user.isActive = dto.isActive;
    return this.usersRepository.save(user);
  }

  async remove(id: string): Promise<void> {
    const user = await this.findOne(id);
    await this.usersRepository.remove(user);
  }

  async findByEmailWithAuth(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect(['user.passwordHash', 'user.passwordResetTokenHash'])
      .where('user.email = :email', { email: email.trim().toLowerCase() })
      .getOne();
  }

  async findByResetTokenHash(tokenHash: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect(['user.passwordHash', 'user.passwordResetTokenHash'])
      .where('user.password_reset_token_hash = :tokenHash', { tokenHash })
      .getOne();
  }

  async createWithPassword(input: {
    name: string;
    email: string;
    passwordHash: string;
    roleId?: string | null;
  }): Promise<User> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException(`User with email "${email}" already exists`);
    }

    const user = this.usersRepository.create({
      name: input.name.trim(),
      email,
      passwordHash: input.passwordHash,
      isActive: true,
      roleId: input.roleId ?? null,
    });
    const saved = await this.usersRepository.save(user);
    return this.findOne(saved.id);
  }

  async findOneWithPermissions(id: string): Promise<UserWithPermissions> {
    const user = await this.usersRepository.findOne({
      where: { id },
      relations: {
        role: {
          rolePermissions: true,
        },
      },
    });
    if (!user) {
      throw new NotFoundException(`User ${id} was not found`);
    }

    const isRoot = Boolean(user.role?.isRoot);
    const permissions = isRoot
      ? [...ALL_PERMISSIONS]
      : (user.role?.rolePermissions ?? []).map((rp) => rp.permission).sort();

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      isActive: user.isActive,
      roleId: user.roleId ?? null,
      role: user.role
        ? {
            id: user.role.id,
            name: user.role.name,
            isRoot: user.role.isRoot,
          }
        : null,
      permissions,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async setPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.usersRepository.update(
      { id: userId },
      { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: expiresAt },
    );
  }

  async updatePasswordAndClearReset(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await this.usersRepository.update(
      { id: userId },
      {
        passwordHash,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      },
    );
  }
}

