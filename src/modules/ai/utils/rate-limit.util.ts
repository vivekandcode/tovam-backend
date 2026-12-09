import { QuotaSnapshot } from '../entities/ai-provider-config.entity';

function toNumber(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parses provider duration strings such as "2m59.56s", "1h30m", "7.66s",
 * "500ms", numeric seconds ("12"), or ISO timestamps into an ISO-8601 date string.
 */
export function parseResetTimestamp(
  raw: string | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds)
      ? new Date(nowMs + seconds * 1000).toISOString()
      : null;
  }

  let totalMs = 0;
  let matched = false;
  const regex = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    matched = true;
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'h') totalMs += amount * 3_600_000;
    else if (unit === 'm') totalMs += amount * 60_000;
    else if (unit === 's') totalMs += amount * 1_000;
    else if (unit === 'ms') totalMs += amount;
  }

  if (matched) {
    return new Date(nowMs + totalMs).toISOString();
  }

  const parsedDate = Date.parse(trimmed);
  return Number.isNaN(parsedDate) ? null : new Date(parsedDate).toISOString();
}

export function parseRateLimitHeaders(
  headers: Record<string, string> | Headers | null | undefined,
  status?: number | null,
  nowMs: number = Date.now(),
): QuotaSnapshot | null {
  const normalized: Record<string, string> = {};
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      normalized[key.toLowerCase()] = value;
    });
  } else if (headers && typeof headers === 'object') {
    for (const [key, value] of Object.entries(headers)) {
      if (typeof value === 'string') {
        normalized[key.toLowerCase()] = value;
      }
    }
  }

  const limitRequests = toNumber(normalized['x-ratelimit-limit-requests']);
  const remainingRequests = toNumber(normalized['x-ratelimit-remaining-requests']);
  const requestsResetAt = parseResetTimestamp(
    normalized['x-ratelimit-reset-requests'] ?? normalized['retry-after'],
    nowMs,
  );
  const limitTokens = toNumber(normalized['x-ratelimit-limit-tokens']);
  const remainingTokens = toNumber(normalized['x-ratelimit-remaining-tokens']);
  const tokensResetAt = parseResetTimestamp(
    normalized['x-ratelimit-reset-tokens'],
    nowMs,
  );

  const hasAnyHeader =
    limitRequests !== null ||
    remainingRequests !== null ||
    requestsResetAt !== null ||
    limitTokens !== null ||
    remainingTokens !== null ||
    tokensResetAt !== null;

  if (!hasAnyHeader && status !== 429) {
    return null;
  }

  return {
    source: 'headers',
    limitRequests,
    remainingRequests,
    requestsResetAt,
    limitTokens,
    remainingTokens,
    tokensResetAt,
    lastRateLimitedAt: status === 429 ? new Date(nowMs).toISOString() : null,
  };
}

