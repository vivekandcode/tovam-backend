import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { Role } from './entities/role.entity';
import { PERMISSIONS } from './roles.constants';
import { RolesService } from './roles.service';

describe('RolesService', () => {
  function createRolesService(rolesStore: Role[], usersStore: any[] = []) {
    const fakeRoleRepo = {
      find: async () => rolesStore,
      findOne: async ({ where }: any) => {
        return (
          rolesStore.find((r) => {
            if (where?.id && r.id !== where.id) return false;
            if (where?.name && r.name !== where.name) return false;
            return true;
          }) ?? null
        );
      },
      create: (data: Partial<Role>) => ({
        id: `role-${rolesStore.length + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        rolePermissions: [],
        ...data,
      }),
      save: async (entity: Role) => {
        const idx = rolesStore.findIndex((r) => r.id === entity.id);
        if (idx >= 0) rolesStore[idx] = entity;
        else rolesStore.push(entity);
        return entity;
      },
      remove: async (entity: Role) => {
        const idx = rolesStore.findIndex((r) => r.id === entity.id);
        if (idx >= 0) rolesStore.splice(idx, 1);
      },
    };

    const fakeRpRepo = {
      create: (data: any) => data,
      save: async (items: any[]) => {
        for (const item of items) {
          const role = rolesStore.find((r) => r.id === item.roleId);
          if (role) {
            role.rolePermissions = role.rolePermissions ?? [];
            role.rolePermissions.push(item);
          }
        }
        return items;
      },
      delete: async ({ roleId }: any) => {
        const role = rolesStore.find((r) => r.id === roleId);
        if (role) role.rolePermissions = [];
      },
    };

    const fakeUserRepo = {
      find: async () => usersStore,
      findOne: async ({ where }: any) =>
        usersStore.find((u) => u.id === where?.id) ?? null,
      save: async (u: any) => u,
    };

    const fakeDataSource = {
      transaction: async (cb: (manager: any) => Promise<any>) =>
        cb({
          getRepository: (entity: any) =>
            entity === Role ? fakeRoleRepo : fakeRpRepo,
        }),
    };

    return new RolesService(
      fakeRoleRepo as any,
      fakeRpRepo as any,
      fakeUserRepo as any,
      fakeDataSource as any,
    );
  }

  it('prevents editing or deleting the root role', async () => {
    const rootRole: Role = {
      id: 'role-root',
      name: 'root',
      description: 'Root',
      isRoot: true,
      isSystem: true,
      rolePermissions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const service = createRolesService([rootRole]);

    await assert.rejects(
      () => service.update('role-root', { permissions: [] }),
      (err: unknown) => err instanceof ForbiddenException,
    );
    await assert.rejects(
      () => service.remove('role-root'),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('prevents creating a role named root or modifying a root user role', async () => {
    const rootRole: Role = {
      id: 'role-root',
      name: 'root',
      description: 'Root',
      isRoot: true,
      isSystem: true,
      rolePermissions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const userRole: Role = {
      id: 'role-user',
      name: 'user',
      description: 'User',
      isRoot: false,
      isSystem: true,
      rolePermissions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const rootUser = {
      id: 'user-1',
      name: 'Root Admin',
      email: 'root@example.com',
      isActive: true,
      roleId: 'role-root',
      role: rootRole,
    };
    const service = createRolesService([rootRole, userRole], [rootUser]);

    await assert.rejects(
      () => service.create({ name: 'root', permissions: [] }),
      (err: unknown) => err instanceof BadRequestException,
    );

    await assert.rejects(
      () => service.assignUserRole('user-1', 'role-user'),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });

  it('creates and updates custom roles with permissions', async () => {
    const service = createRolesService([]);
    const created = await service.create({
      name: 'Support',
      description: 'Support team',
      permissions: [PERMISSIONS.TASKS_READ, PERMISSIONS.API_LOGS_READ],
    });
    assert.equal(created.name, 'support');
    assert.deepEqual(created.permissions, [
      PERMISSIONS.API_LOGS_READ,
      PERMISSIONS.TASKS_READ,
    ]);

    const updated = await service.update(created.id, {
      permissions: [PERMISSIONS.TASKS_READ],
    });
    assert.deepEqual(updated.permissions, [PERMISSIONS.TASKS_READ]);
  });
});

describe('PermissionsGuard', () => {
  it('allows root users and blocks users without required permissions', () => {
    const reflector = {
      getAllAndOverride: () => [PERMISSIONS.ROLES_UPDATE],
    } as unknown as Reflector;
    const guard = new PermissionsGuard(reflector);

    const rootCtx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: { id: '1', email: 'root@x.com', isRoot: true, permissions: [] },
        }),
      }),
    };
    assert.equal(guard.canActivate(rootCtx), true);

    const restrictedCtx: any = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          user: {
            id: '2',
            email: 'user@x.com',
            isRoot: false,
            permissions: [PERMISSIONS.TASKS_READ],
          },
        }),
      }),
    };
    assert.throws(
      () => guard.canActivate(restrictedCtx),
      (err: unknown) => err instanceof ForbiddenException,
    );
  });
});

