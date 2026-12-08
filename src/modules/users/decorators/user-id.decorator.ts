import {
  BadRequestException,
  createParamDecorator,
  ExecutionContext,
} from '@nestjs/common';
import { isUUID } from 'class-validator';

export const UserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    const raw = request.headers?.['x-user-id'];
    const userId = Array.isArray(raw) ? raw[0] : raw;

    if (!userId || typeof userId !== 'string' || !isUUID(userId)) {
      throw new BadRequestException(
        'Missing or invalid "x-user-id" header (expected UUID)',
      );
    }

    return userId;
  },
);

