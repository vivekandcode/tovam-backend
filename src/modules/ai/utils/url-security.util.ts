import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface ValidateBaseUrlOptions {
  allowLocalhost?: boolean;
  requireHttpsInProduction?: boolean;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fe80:')) return true; // link-local
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (isIP(v4) === 4) return isPrivateOrReservedIpv4(v4);
  }
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

export type DnsLookupFn = (hostname: string) => Promise<{ address: string }[]>;

const defaultLookup: DnsLookupFn = (hostname) =>
  lookup(hostname, { all: true, verbatim: true });

export async function validateSafeBaseUrl(
  rawUrl: string,
  options: ValidateBaseUrlOptions = {},
  lookupFn: DnsLookupFn = defaultLookup,
): Promise<string> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException('Invalid custom Base URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Base URL must use http:// or https://.');
  }

  if (
    options.requireHttpsInProduction &&
    process.env.NODE_ENV === 'production' &&
    !options.allowLocalhost &&
    parsed.protocol !== 'https:'
  ) {
    throw new BadRequestException(
      'Base URL must use https:// in production.',
    );
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestException('Base URL must not contain embedded credentials.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new BadRequestException('Invalid Base URL hostname.');
  }

  if (!options.allowLocalhost) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      throw new BadRequestException(
        'Localhost and internal hostnames are not allowed for this provider.',
      );
    }

    if (isIP(hostname) !== 0) {
      if (isPrivateOrReservedIp(hostname)) {
        throw new BadRequestException(
          'Private or reserved IP addresses are not allowed for this provider.',
        );
      }
    } else {
      let addresses: { address: string }[];
      try {
        addresses = await lookupFn(hostname);
      } catch {
        throw new BadRequestException(
          'Could not resolve Base URL hostname.',
        );
      }
      if (!addresses.length || addresses.some((a) => isPrivateOrReservedIp(a.address))) {
        throw new BadRequestException(
          'Base URL resolves to a restricted private or internal network address.',
        );
      }
    }
  }

  return trimmed.replace(/\/+$/, '');
}

