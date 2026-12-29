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
  private requestCount = 0;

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

    this.requestCount++;
    if (this.requestCount >= 1000) {
      this.cleanup(now);
      this.requestCount = 0;
    }

    return true;
  }

  private cleanup(now: number): void {
    const windowStart = now - this.windowMs;

    for (const [key, timestamps] of this.hits.entries()) {
      const recent = timestamps.filter(
        (timestamp) => timestamp > windowStart,
      );

      if (recent.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, recent);
      }
    }
  }
}

