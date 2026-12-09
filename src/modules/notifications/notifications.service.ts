import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, LessThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Task, TaskStatus } from '../tasks/entities/task.entity';
import { Notification, NotificationType } from './entities/notification.entity';
import { NotificationsGateway } from './notifications.gateway';

const REMINDER_POLL_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private intervalHandle: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(Notification)
    private readonly notificationsRepository: Repository<Notification>,
    @InjectRepository(Task)
    private readonly tasksRepository: Repository<Task>,
    private readonly notificationsGateway: NotificationsGateway,
  ) {}

  onModuleInit(): void {
    void this.checkDueTaskReminders();
    this.intervalHandle = setInterval(() => {
      void this.checkDueTaskReminders();
    }, REMINDER_POLL_INTERVAL_MS);
    this.intervalHandle.unref();
  }

  onModuleDestroy(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  findAll(userId: string, unreadOnly = false): Promise<Notification[]> {
    const where: Record<string, unknown> = { userId };
    if (unreadOnly) {
      where.isRead = false;
    }
    return this.notificationsRepository.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async getUnreadCount(userId: string): Promise<{ count: number }> {
    const count = await this.notificationsRepository.count({
      where: { userId, isRead: false },
    });
    return { count };
  }

  async markAsRead(userId: string, id: string): Promise<Notification> {
    const notification = await this.notificationsRepository.findOne({
      where: { id, userId },
    });
    if (!notification) {
      throw new NotFoundException(`Reminder ${id} was not found`);
    }
    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      return this.notificationsRepository.save(notification);
    }
    return notification;
  }

  async markAllAsRead(userId: string): Promise<{ updated: number }> {
    const result = await this.notificationsRepository.update(
      { userId, isRead: false },
      { isRead: true, readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async remove(userId: string, id: string): Promise<void> {
    const notification = await this.notificationsRepository.findOne({
      where: { id, userId },
    });
    if (!notification) {
      throw new NotFoundException(`Reminder ${id} was not found`);
    }
    await this.notificationsRepository.remove(notification);
  }

  async checkDueTaskReminders(
    forUserId?: string,
    referenceDate: Date = new Date(),
  ): Promise<Notification[]> {
    try {
      const startOfDay = new Date(
        Date.UTC(
          referenceDate.getUTCFullYear(),
          referenceDate.getUTCMonth(),
          referenceDate.getUTCDate(),
          0,
          0,
          0,
          0,
        ),
      );
      const startOfNextDay = new Date(startOfDay.getTime() + 86_400_000);
      const dueDateKey = startOfDay.toISOString().slice(0, 10);

      const where: Record<string, unknown> = {
        status: Not(TaskStatus.DONE),
        dueAt: And(MoreThanOrEqual(startOfDay), LessThan(startOfNextDay)),
      };
      if (forUserId) {
        where.userId = forUserId;
      }

      const dueTasks = await this.tasksRepository.find({ where });
      const created: Notification[] = [];

      for (const task of dueTasks) {
        const existing = await this.notificationsRepository.findOne({
          where: {
            userId: task.userId,
            taskId: task.id,
            type: NotificationType.TASK_DUE_REMINDER,
            dueDateKey,
          },
        });
        if (existing) {
          continue;
        }

        const notification = this.notificationsRepository.create({
          userId: task.userId,
          taskId: task.id,
          type: NotificationType.TASK_DUE_REMINDER,
          title: `Task due today: ${task.title}`,
          message: `Your task "${task.title}" is due today (${dueDateKey}).`,
          dueDateKey,
          isRead: false,
          readAt: null,
        });

        const saved = await this.notificationsRepository.save(notification);
        created.push(saved);
        this.notificationsGateway.emitReminderPing(task.userId, saved);
      }

      return created;
    } catch (error) {
      this.logger.warn(
        `Failed to check due task reminders: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }
}

