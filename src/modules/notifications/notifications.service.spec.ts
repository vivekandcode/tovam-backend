import { NotFoundException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Task, TaskStatus } from '../tasks/entities/task.entity';
import { Notification, NotificationType } from './entities/notification.entity';
import { NotificationsService } from './notifications.service';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('NotificationsService', () => {
  function createService(tasks: Task[]) {
    const notifications: Notification[] = [];
    const emittedPings: Array<{ userId: string; id: string }> = [];

    const notifRepo = {
      find: async ({ where }: any) =>
        notifications.filter(
          (n) =>
            n.userId === where.userId &&
            (where.isRead === undefined || n.isRead === where.isRead),
        ),
      findOne: async ({ where }: any) =>
        notifications.find((n) => {
          if (where.id && n.id !== where.id) return false;
          if (where.userId && n.userId !== where.userId) return false;
          if (where.taskId && n.taskId !== where.taskId) return false;
          if (where.type && n.type !== where.type) return false;
          if (where.dueDateKey && n.dueDateKey !== where.dueDateKey) return false;
          return true;
        }) ?? null,
      count: async ({ where }: any) =>
        notifications.filter(
          (n) => n.userId === where.userId && n.isRead === where.isRead,
        ).length,
      create: (data: Partial<Notification>) => ({
        id: `notif-${notifications.length + 1}`,
        createdAt: new Date(),
        ...data,
      }),
      save: async (entity: Notification) => {
        const idx = notifications.findIndex((n) => n.id === entity.id);
        if (idx >= 0) notifications[idx] = entity;
        else notifications.push(entity);
        return entity;
      },
      update: async () => ({ affected: 0 }),
      remove: async (entity: Notification) => {
        const idx = notifications.findIndex((n) => n.id === entity.id);
        if (idx >= 0) notifications.splice(idx, 1);
      },
    };

    const taskRepo = {
      find: async ({ where }: any) =>
        tasks.filter((t) => {
          if (t.status === TaskStatus.DONE) return false;
          if (where.userId && t.userId !== where.userId) return false;
          return Boolean(t.dueAt);
        }),
    };

    const gateway = {
      emitReminderPing: (userId: string, n: Notification) => {
        emittedPings.push({ userId, id: n.id });
      },
    };

    return {
      service: new NotificationsService(
        notifRepo as any,
        taskRepo as any,
        gateway as any,
      ),
      notifications,
      emittedPings,
    };
  }

  it('creates one due-today reminder per task per day and emits socket ping', async () => {
    const today = new Date('2026-01-01T10:00:00.000Z');
    const tasks: Task[] = [
      {
        id: 'task-1',
        userId: USER_A,
        user: undefined as any,
        title: 'Submit tax form',
        description: null,
        status: TaskStatus.TODO,
        dueAt: new Date('2026-01-01T18:00:00.000Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'task-2',
        userId: USER_A,
        user: undefined as any,
        title: 'Already done',
        description: null,
        status: TaskStatus.DONE,
        dueAt: new Date('2026-01-01T18:00:00.000Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const { service, notifications, emittedPings } = createService(tasks);

    const firstRun = await service.checkDueTaskReminders(undefined, today);
    assert.equal(firstRun.length, 1);
    assert.equal(notifications[0].type, NotificationType.TASK_DUE_REMINDER);
    assert.equal(notifications[0].dueDateKey, '2026-01-01');
    assert.equal(emittedPings.length, 1);

    // Second run on the same day should not duplicate or re-ping
    const secondRun = await service.checkDueTaskReminders(undefined, today);
    assert.equal(secondRun.length, 0);
    assert.equal(notifications.length, 1);
    assert.equal(emittedPings.length, 1);
  });

  it('scopes reminders and markAsRead per user', async () => {
    const today = new Date('2026-01-01T10:00:00.000Z');
    const tasks: Task[] = [
      {
        id: 'task-1',
        userId: USER_A,
        user: undefined as any,
        title: 'Call dentist',
        description: null,
        status: TaskStatus.TODO,
        dueAt: today,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const { service } = createService(tasks);
    const [created] = await service.checkDueTaskReminders(USER_A, today);

    const listA = await service.findAll(USER_A);
    assert.equal(listA.length, 1);
    assert.equal((await service.getUnreadCount(USER_A)).count, 1);

    const listB = await service.findAll(USER_B);
    assert.equal(listB.length, 0);

    await assert.rejects(
      () => service.markAsRead(USER_B, created.id),
      (err: unknown) => err instanceof NotFoundException,
    );

    const read = await service.markAsRead(USER_A, created.id);
    assert.equal(read.isRead, true);
    assert.equal((await service.getUnreadCount(USER_A)).count, 0);
  });
});

