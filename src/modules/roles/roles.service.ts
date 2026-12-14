import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { hashPassword } from '../auth/utils/password.util';
import {
  AdminCreateUserDto,
  AdminUpdateUserDto,
  CreateRoleDto,
  UpdateRoleDto,
} from './dto/role.dto';
import { RolePermission } from './entities/role-permission.entity';
import { Role } from './entities/role.entity';
import { ALL_PERMISSIONS, PERMISSION_GROUPS } from './roles.constants';

export interface RoleResponse {
  id: string;
  name: string;
  description: string | null;
  isRoot: boolean;
  isSystem: boolean;
  permissions: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminUserResponse {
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
  createdAt: Date;
}

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private readonly rolesRepository: Repository<Role>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionsRepository: Repository<RolePermission>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  getPermissionCatalog() {
    return PERMISSION_GROUPS;
  }

  private serializeRole(role: Role): RoleResponse {
    const permissions = role.isRoot
      ? [...ALL_PERMISSIONS]
      : (role.rolePermissions ?? []).map((rp) => rp.permission).sort();

    return {
      id: role.id,
      name: role.name,
      description: role.description,
      isRoot: role.isRoot,
      isSystem: role.isSystem,
      permissions,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    };
  }

  async findAll(): Promise<RoleResponse[]> {
    const roles = await this.rolesRepository.find({
      relations: { rolePermissions: true },
      order: { isRoot: 'DESC', createdAt: 'ASC' },
    });
    return roles.map((role) => this.serializeRole(role));
  }

  async findOne(id: string): Promise<RoleResponse> {
    const role = await this.rolesRepository.findOne({
      where: { id },
      relations: { rolePermissions: true },
    });
    if (!role) {
      throw new NotFoundException(`Role ${id} was not found`);
    }
    return this.serializeRole(role);
  }

  async findDefaultUserRole(): Promise<Role | null> {
    return this.rolesRepository.findOne({
      where: { name: 'user' },
      relations: { rolePermissions: true },
    });
  }

  async create(dto: CreateRoleDto): Promise<RoleResponse> {
    const normalizedName = dto.name.trim().toLowerCase();
    if (normalizedName === 'root') {
      throw new BadRequestException('Cannot create a role named "root".');
    }

    const existing = await this.rolesRepository.findOne({
      where: { name: normalizedName },
    });
    if (existing) {
      throw new ConflictException(`Role "${normalizedName}" already exists.`);
    }

    const createdId = await this.dataSource.transaction(async (manager) => {
      const roleRepo = manager.getRepository(Role);
      const rpRepo = manager.getRepository(RolePermission);

      const role = roleRepo.create({
        name: normalizedName,
        description: dto.description?.trim() || null,
        isRoot: false,
        isSystem: false,
      });
      const savedRole = await roleRepo.save(role);

      if (dto.permissions.length > 0) {
        const permEntities = dto.permissions.map((permission) =>
          rpRepo.create({ roleId: savedRole.id, permission }),
        );
        await rpRepo.save(permEntities);
      }

      return savedRole.id;
    });

    return this.findOne(createdId);
  }

  async update(id: string, dto: UpdateRoleDto): Promise<RoleResponse> {
    const existing = await this.rolesRepository.findOne({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Role ${id} was not found`);
    }
    if (existing.isRoot) {
      throw new ForbiddenException(
        'The root role and its permissions cannot be modified.',
      );
    }

    if (dto.name !== undefined) {
      const normalizedName = dto.name.trim().toLowerCase();
      if (normalizedName === 'root') {
        throw new BadRequestException('Cannot rename a role to "root".');
      }
      if (normalizedName !== existing.name) {
        const conflict = await this.rolesRepository.findOne({
          where: { name: normalizedName },
        });
        if (conflict) {
          throw new ConflictException(
            `Role "${normalizedName}" already exists.`,
          );
        }
      }
    }

    await this.dataSource.transaction(async (manager) => {
      const roleRepo = manager.getRepository(Role);
      const rpRepo = manager.getRepository(RolePermission);

      const role = await roleRepo.findOne({ where: { id } });
      if (!role) {
        throw new NotFoundException(`Role ${id} was not found`);
      }

      if (dto.name !== undefined) {
        role.name = dto.name.trim().toLowerCase();
      }
      if (dto.description !== undefined) {
        role.description = dto.description.trim() || null;
      }
      await roleRepo.save(role);

      if (dto.permissions !== undefined) {
        await rpRepo.delete({ roleId: id });
        if (dto.permissions.length > 0) {
          const permEntities = dto.permissions.map((permission) =>
            rpRepo.create({ roleId: id, permission }),
          );
          await rpRepo.save(permEntities);
        }
      }
    });

    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    const role = await this.rolesRepository.findOne({ where: { id } });
    if (!role) {
      throw new NotFoundException(`Role ${id} was not found`);
    }
    if (role.isRoot || role.isSystem) {
      throw new ForbiddenException(
        'Root and built-in system roles cannot be deleted.',
      );
    }
    await this.rolesRepository.remove(role);
  }

  async listUsers(): Promise<AdminUserResponse[]> {
    const users = await this.usersRepository.find({
      relations: { role: true },
      order: { createdAt: 'DESC' },
    });

    return users.map((user) => ({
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
      createdAt: user.createdAt,
    }));
  }

  async assignUserRole(
    targetUserId: string,
    roleId: string,
  ): Promise<AdminUserResponse> {
    const user = await this.usersRepository.findOne({
      where: { id: targetUserId },
      relations: { role: true },
    });
    if (!user) {
      throw new NotFoundException(`User ${targetUserId} was not found`);
    }
    if (user.role?.isRoot) {
      throw new ForbiddenException(
        'Cannot modify the role of a root user.',
      );
    }

    const targetRole = await this.rolesRepository.findOne({
      where: { id: roleId },
    });
    if (!targetRole) {
      throw new NotFoundException(`Role ${roleId} was not found`);
    }
    if (targetRole.isRoot) {
      throw new ForbiddenException('Cannot assign the root role.');
    }

    user.roleId = targetRole.id;
    user.role = targetRole;
    const saved = await this.usersRepository.save(user);

    return {
      id: saved.id,
      name: saved.name,
      email: saved.email,
      isActive: saved.isActive,
      roleId: saved.roleId,
      role: {
        id: targetRole.id,
        name: targetRole.name,
        isRoot: targetRole.isRoot,
      },
      createdAt: saved.createdAt,
    };
  }

  async createUser(dto: AdminCreateUserDto): Promise<AdminUserResponse> {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException(`User with email "${email}" already exists.`);
    }

    const targetRole = await this.rolesRepository.findOne({
      where: { id: dto.roleId },
    });
    if (!targetRole) {
      throw new NotFoundException(`Role ${dto.roleId} was not found`);
    }
    if (targetRole.isRoot) {
      throw new ForbiddenException('Cannot assign the root role.');
    }

    const passwordHash = await hashPassword(dto.password);
    const user = this.usersRepository.create({
      name: dto.name.trim(),
      email,
      passwordHash,
      roleId: targetRole.id,
      isActive: dto.isActive ?? true,
    });
    const saved = await this.usersRepository.save(user);

    return {
      id: saved.id,
      name: saved.name,
      email: saved.email,
      isActive: saved.isActive,
      roleId: saved.roleId,
      role: {
        id: targetRole.id,
        name: targetRole.name,
        isRoot: targetRole.isRoot,
      },
      createdAt: saved.createdAt,
    };
  }

  async updateUser(
    targetUserId: string,
    dto: AdminUpdateUserDto,
  ): Promise<AdminUserResponse> {
    const user = await this.usersRepository.findOne({
      where: { id: targetUserId },
      relations: { role: true },
    });
    if (!user) {
      throw new NotFoundException(`User ${targetUserId} was not found`);
    }
    if (user.role?.isRoot) {
      throw new ForbiddenException('Cannot modify a root user.');
    }

    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      if (email !== user.email) {
        const existing = await this.usersRepository.findOne({ where: { email } });
        if (existing) {
          throw new ConflictException(
            `User with email "${email}" already exists.`,
          );
        }
        user.email = email;
      }
    }

    if (dto.name !== undefined) {
      user.name = dto.name.trim();
    }
    if (dto.isActive !== undefined) {
      user.isActive = dto.isActive;
    }
    if (dto.password !== undefined) {
      user.passwordHash = await hashPassword(dto.password);
    }

    let resolvedRole = user.role ?? null;
    if (dto.roleId !== undefined) {
      const targetRole = await this.rolesRepository.findOne({
        where: { id: dto.roleId },
      });
      if (!targetRole) {
        throw new NotFoundException(`Role ${dto.roleId} was not found`);
      }
      if (targetRole.isRoot) {
        throw new ForbiddenException('Cannot assign the root role.');
      }
      user.roleId = targetRole.id;
      user.role = targetRole;
      resolvedRole = targetRole;
    }

    const saved = await this.usersRepository.save(user);
    return {
      id: saved.id,
      name: saved.name,
      email: saved.email,
      isActive: saved.isActive,
      roleId: saved.roleId,
      role: resolvedRole
        ? {
            id: resolvedRole.id,
            name: resolvedRole.name,
            isRoot: resolvedRole.isRoot,
          }
        : null,
      createdAt: saved.createdAt,
    };
  }
}

