import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs = 60_000;
  private readonly maxRequests = 20;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const userId = request.user?.id ?? request.ip ?? 'anonymous';
    const routeKey = `${userId}:${request.path ?? ''}`;
    const now = Date.now();
    const windowStart = now - this.windowMs;

    const recent = (this.hits.get(routeKey) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= this.maxRequests) {
      throw new HttpException(
        'Too many requests. Please wait a minute and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    recent.push(now);
    this.hits.set(routeKey, recent);
    return true;
  }
}

