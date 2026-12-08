const SENSITIVE_KEY_PATTERN =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[-_]?key|access[-_]?token|refresh[-_]?token|secret|password|encrypted[-_]?api[-_]?key|x-auth-token)$/i;

const SENSITIVE_SUBSTRING_PATTERN =
  /(api[-_]?key|secret|password|authorization|token|cookie)/i;

const REDACTED = '[REDACTED]';

export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const [key] of parsed.searchParams.entries()) {
      if (key === 'key' || SENSITIVE_SUBSTRING_PATTERN.test(key)) {
        parsed.searchParams.set(key, REDACTED);
      }
    }
    return parsed.toString().slice(0, 500);
  } catch {
    return rawUrl.slice(0, 500);
  }
}

export function redactHeaders(
  headers?: Record<string, string> | Headers | null,
): Record<string, string> | null {
  if (!headers) return null;

  const entries: Array<[string, string]> =
    headers instanceof Headers
      ? Array.from(headers.entries())
      : Object.entries(headers);

  if (!entries.length) return null;

  const result: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (
      SENSITIVE_KEY_PATTERN.test(key) ||
      SENSITIVE_SUBSTRING_PATTERN.test(key)
    ) {
      result[key] = REDACTED;
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function redactPayload(
  value: unknown,
  depth = 0,
): Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'object' && !Array.isArray(value)) {
    return sanitizeValue(value, depth) as Record<string, unknown>;
  }
  return { data: sanitizeValue(value, depth) };
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ')) return 'Bearer [REDACTED]';
    return value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (
      SENSITIVE_KEY_PATTERN.test(key) ||
      SENSITIVE_SUBSTRING_PATTERN.test(key)
    ) {
      out[key] = REDACTED;
    } else {
      out[key] = sanitizeValue(val, depth + 1);
    }
  }
  return out;
}

