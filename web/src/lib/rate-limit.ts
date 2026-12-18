import { isIP } from "node:net";
/**
 * 内存滑动窗口限流器（按客户端 IP 维度）
 *
 * 默认每小时 20 次请求，可通过环境变量 RATE_LIMIT_MAX_PER_HOUR 覆盖。
 * BYOK 受进程入口总量限制，不消耗共享密钥额度。
 */

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix timestamp (ms)
  retryAfterSeconds: number;
  bypassed: boolean;
}

export interface RateLimitOptions {
  /** 最大窗口内请求数，默认读取 RATE_LIMIT_MAX_PER_HOUR 或 20 */
  maxRequests?: number;
  /** 滑动窗口时长（毫秒），默认 1 小时 */
  windowMs?: number;
  /** 覆盖当前时间戳（用于单元测试） */
  now?: number;
  /** 调用方是否自带 API Key（BYOK） */
  hasCustomKey?: boolean;
}

const DEFAULT_MAX_REQUESTS = 20;
const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const MAX_TRACKED_KEYS = 5_000;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly defaultWindowMs: number;
  private readonly defaultMaxRequests: number;

  constructor(
    maxRequests: number = DEFAULT_MAX_REQUESTS,
    windowMs: number = DEFAULT_WINDOW_MS
  ) {
    this.defaultMaxRequests = Math.max(1, Math.floor(maxRequests));
    this.defaultWindowMs = Math.max(1000, Math.floor(windowMs));
  }

  check(key: string, options: RateLimitOptions = {}): RateLimitResult {
    const now = options.now ?? Date.now();
    const limit = Math.max(
      1,
      Math.floor(options.maxRequests ?? this.defaultMaxRequests)
    );
    const windowMs = Math.max(
      1000,
      Math.floor(options.windowMs ?? this.defaultWindowMs)
    );

    // 用户自带 API Key 时跳过限流
    if (options.hasCustomKey) {
      return {
        allowed: true,
        limit,
        remaining: limit,
        resetAt: now + windowMs,
        retryAfterSeconds: 0,
        bypassed: true,
      };
    }

    const cutoff = now - windowMs;
    const normalizedKey = key.trim() || "unknown";
    const existing = this.buckets.get(normalizedKey) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      const oldest = active[0];
      const resetAt = oldest + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.buckets.set(normalizedKey, active);
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
        bypassed: false,
      };
    }

    active.push(now);
    this.buckets.set(normalizedKey, active);
    this.pruneIfNeeded(now, windowMs);

    const oldest = active[0];
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAt: oldest + windowMs,
      retryAfterSeconds: 0,
      bypassed: false,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }

  private pruneIfNeeded(now: number, windowMs: number): void {
    if (this.buckets.size <= MAX_TRACKED_KEYS) {
      return;
    }
    const cutoff = now - windowMs;
    for (const [k, timestamps] of this.buckets.entries()) {
      const filtered = timestamps.filter((ts) => ts > cutoff);
      if (filtered.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, filtered);
      }
    }
  }
}

export function getConfiguredRateLimit(): number {
  const raw = process.env.RATE_LIMIT_MAX_PER_HOUR;
  if (!raw) {
    return DEFAULT_MAX_REQUESTS;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_REQUESTS;
  }
  return parsed;
}

/**
 * 从 Next.js / Fetch Request 提取客户端 IP（优先反代头）。
 */
export function extractClientIp(headers: Headers): string {
  // Opt in only behind an ingress that overwrites the configured header.
  const name = process.env.TRUSTED_CLIENT_IP_HEADER?.trim();
  const ip = name && headers.get(name)?.trim();
  return ip && isIP(ip) ? ip : "unverified";
}

const globalForRateLimit = globalThis as unknown as {
  __worstcaseDuelRateLimiter?: SlidingWindowRateLimiter;
};

export const sharedRateLimiter: SlidingWindowRateLimiter =
  globalForRateLimit.__worstcaseDuelRateLimiter ??
  new SlidingWindowRateLimiter(DEFAULT_MAX_REQUESTS, DEFAULT_WINDOW_MS);

globalForRateLimit.__worstcaseDuelRateLimiter = sharedRateLimiter;

export function checkRequestRateLimit(
  headers: Headers,
  options: { hasCustomKey: boolean; scope?: string; now?: number }
): RateLimitResult {
  // One ceiling across both routes, including requests with invalid BYOK.
  const check = (key: string, maxRequests: number) =>
    sharedRateLimiter.check(key, { maxRequests, now: options.now });
  const ingress = check("global:ingress", 600);
  if (!ingress.allowed || options.hasCustomKey) return ingress;
  const global = check("global:shared", 60);
  if (!global.allowed) return global;
  const ip = extractClientIp(headers);
  return check("shared:" + ip, getConfiguredRateLimit());
}

// Production must opt in, including deployments that do not use render.yaml.
export function sharedKeysEnabled(): boolean {
  const setting = process.env.SHARED_DEMO_KEYS;
  return setting === "enabled" || (!setting && process.env.NODE_ENV !== "production");
}
