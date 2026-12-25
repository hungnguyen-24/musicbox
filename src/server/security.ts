import type { NextFunction, Request, RequestHandler, Response } from 'express';

// @trace: REQ-011
export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
}

// @trace: REQ-011
export interface SlidingWindowOptions {
  windowMs: number;
  maxRequests: number;
  maxKeysBeforeSweep?: number;
}

/**
 * Bộ giới hạn tần suất sliding-window in-memory (có tự dọn bộ nhớ để tránh rò rỉ).
 */
// @trace: REQ-011
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxKeysBeforeSweep: number;

  constructor(options: SlidingWindowOptions) {
    this.windowMs = Math.max(1, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxKeysBeforeSweep = options.maxKeysBeforeSweep ?? 500;
  }

  get limit(): number {
    return this.maxRequests;
  }

  get size(): number {
    return this.hits.size;
  }

  private pruneKey(key: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(key);
    if (!existing) return [];
    const active = existing.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      this.hits.delete(key);
    } else if (active.length !== existing.length) {
      this.hits.set(key, active);
    }
    return active;
  }

  private sweepExpired(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, active);
      }
    }
  }

  // @trace: REQ-011
  consume(key: string, now = Date.now()): RateLimitDecision {
    if (this.hits.size >= this.maxKeysBeforeSweep) {
      this.sweepExpired(now);
    }

    const active = this.pruneKey(key, now);
    if (active.length >= this.maxRequests) {
      const oldest = active[0];
      const resetAt = oldest + this.windowMs;
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetAt,
        retryAfterSec,
      };
    }

    active.push(now);
    this.hits.set(key, active);
    const oldest = active[0];
    const resetAt = oldest + this.windowMs;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - active.length),
      resetAt,
      retryAfterSec: 0,
    };
  }

  // @trace: REQ-011
  reset(key?: string): void {
    if (key !== undefined) {
      this.hits.delete(key);
    } else {
      this.hits.clear();
    }
  }
}

/**
 * Middleware gắn các HTTP Security Headers cơ bản, cho phép micro cho chính origin.
 */
// @trace: REQ-011
export function securityHeadersMiddleware(): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    next();
  };
}

/**
 * Đọc danh sách origins hợp lệ từ biến môi trường ALLOWED_ORIGINS (phân tách bằng dấu phẩy).
 */
// @trace: REQ-011
export function parseAllowedOrigins(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
}

const LOCALHOST_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/**
 * Kiểm tra origin cho cả Express CORS và Socket.IO CORS.
 * Mặc định cho phép same-origin (không có header Origin) và localhost/127.0.0.1.
 */
// @trace: REQ-011
export function isOriginAllowed(origin: string | undefined, allowedOrigins: string[]): boolean {
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '').toLowerCase();
  if (allowedOrigins.length === 0) {
    return LOCALHOST_ORIGIN_RE.test(normalized);
  }
  if (allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(normalized);
}

/**
 * Tạo callback `origin` tương thích thư viện `cors` và Socket.IO.
 */
// @trace: REQ-011
export function createCorsOriginChecker(
  allowedOrigins: string[]
): (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void {
  return (origin, callback) => {
    callback(null, isOriginAllowed(origin, allowedOrigins));
  };
}

/**
 * Lấy định danh client an toàn cho rate-limiter HTTP.
 */
// @trace: REQ-011
export function extractClientKey(req: Request): string {
  const forwarded = req.header('x-forwarded-for');
  if (forwarded) {
    const firstIp = forwarded.split(',')[0]?.trim();
    if (firstIp) return firstIp;
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export interface HttpRateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  message?: string;
  limiter?: SlidingWindowRateLimiter;
}

/**
 * Middleware giới hạn tần suất HTTP sliding-window trả về 429 JSON chuẩn.
 */
// @trace: REQ-011
export function createHttpRateLimitMiddleware(options: HttpRateLimitOptions): RequestHandler {
  const limiter =
    options.limiter ??
    new SlidingWindowRateLimiter({
      windowMs: options.windowMs,
      maxRequests: options.maxRequests,
    });
  const keyPrefix = options.keyPrefix ?? 'global';
  const message =
    options.message ??
    'Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.';

  return (req: Request, res: Response, next: NextFunction) => {
    const clientKey = `${keyPrefix}:${extractClientKey(req)}`;
    const decision = limiter.consume(clientKey);

    res.setHeader('X-RateLimit-Limit', String(decision.limit));
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1000)));

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSec));
      res.status(429).json({
        ok: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message,
        },
      });
      return;
    }

    next();
  };
}

// @trace: REQ-011
export interface SocketThrottleRule {
  windowMs: number;
  maxEvents: number;
}

// @trace: REQ-011
export interface SocketThrottleConfig {
  chat?: SocketThrottleRule;
  reaction?: SocketThrottleRule;
  order?: SocketThrottleRule;
  queue?: SocketThrottleRule;
}

const DEFAULT_SOCKET_RULES: Required<SocketThrottleConfig> = {
  chat: { windowMs: 5_000, maxEvents: 10 },
  reaction: { windowMs: 5_000, maxEvents: 20 },
  order: { windowMs: 10_000, maxEvents: 8 },
  queue: { windowMs: 10_000, maxEvents: 10 },
};

/**
 * Bộ chống spam sự kiện thời gian thực theo từng kết nối Socket.IO và nhóm sự kiện.
 */
// @trace: REQ-011
export class SocketFloodGuard {
  private readonly limiters: Record<keyof SocketThrottleConfig, SlidingWindowRateLimiter>;

  constructor(config?: SocketThrottleConfig) {
    this.limiters = {
      chat: new SlidingWindowRateLimiter({
        windowMs: config?.chat?.windowMs ?? DEFAULT_SOCKET_RULES.chat.windowMs,
        maxRequests: config?.chat?.maxEvents ?? DEFAULT_SOCKET_RULES.chat.maxEvents,
      }),
      reaction: new SlidingWindowRateLimiter({
        windowMs: config?.reaction?.windowMs ?? DEFAULT_SOCKET_RULES.reaction.windowMs,
        maxRequests: config?.reaction?.maxEvents ?? DEFAULT_SOCKET_RULES.reaction.maxEvents,
      }),
      order: new SlidingWindowRateLimiter({
        windowMs: config?.order?.windowMs ?? DEFAULT_SOCKET_RULES.order.windowMs,
        maxRequests: config?.order?.maxEvents ?? DEFAULT_SOCKET_RULES.order.maxEvents,
      }),
      queue: new SlidingWindowRateLimiter({
        windowMs: config?.queue?.windowMs ?? DEFAULT_SOCKET_RULES.queue.windowMs,
        maxRequests: config?.queue?.maxEvents ?? DEFAULT_SOCKET_RULES.queue.maxEvents,
      }),
    };
  }

  // @trace: REQ-011
  allow(socketId: string, bucket: keyof SocketThrottleConfig, now = Date.now()): boolean {
    return this.limiters[bucket].consume(socketId, now).allowed;
  }

  // @trace: REQ-011
  clearSocket(socketId: string): void {
    this.limiters.chat.reset(socketId);
    this.limiters.reaction.reset(socketId);
    this.limiters.order.reset(socketId);
    this.limiters.queue.reset(socketId);
  }
}

/**
 * Handler 404 có cấu trúc JSON cho các đường dẫn `/api/*` không tồn tại.
 */
// @trace: REQ-013
export function notFoundApiHandler(req: Request, res: Response): void {
  res.status(404).json({
    ok: false,
    error: {
      code: 'NOT_FOUND',
      message: `Không tìm thấy API endpoint: ${req.method} ${req.path}`,
    },
  });
}

/**
 * Error middleware trả về JSON có cấu trúc, tuyệt đối không làm lộ stack trace ở production.
 */
// @trace: REQ-011, REQ-013
export function structuredErrorHandler(isProduction = process.env.NODE_ENV === 'production') {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (res.headersSent) return;

    const maybeErr = err as { status?: number; statusCode?: number; type?: string; message?: string };
    if (
      err instanceof SyntaxError &&
      (maybeErr.status === 400 || maybeErr.statusCode === 400 || maybeErr.type === 'entity.parse.failed')
    ) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Dữ liệu JSON gửi lên không hợp lệ.',
        },
      });
      return;
    }

    if (!isProduction && maybeErr?.message) {
      console.error('[KTVgo Error]', err);
    }

    res.status(500).json({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi hệ thống nội bộ. Vui lòng thử lại sau.',
      },
    });
  };
}
