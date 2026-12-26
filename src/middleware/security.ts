import type { NextFunction, Request, Response } from 'express';

const SENSITIVE_KEY_PATTERN =
  /^(password|passwd|secret|token|idtoken|accesstoken|refreshtoken|authorization|cookie|set-cookie|apikey|api_key|privatekey|private_key|proofimages|proofimagesjson|dataurl|data_url|sql_password|sql_admin_password|admin_bootstrap_secret)$/i;

export class AppError extends Error {
  public readonly status: number;
  public readonly expose: boolean;

  constructor(message: string, status = 400, expose = true) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.expose = expose;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export function sendSafeError(res: Response, error: unknown, fallbackMessage: string, defaultStatus = 500): void {
  if (res.headersSent) return;
  if (isAppError(error)) {
    res.status(error.status).json({ error: error.expose ? error.message : fallbackMessage });
    return;
  }
  console.error('[API error]', redactSensitiveData(error instanceof Error ? { name: error.name, message: error.message } : { error: String(error) }));
  res.status(defaultStatus).json({ error: fallbackMessage });
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('Bearer ') || value.startsWith('data:image/')) {
      return '[redacted]';
    }
    return value.length > 400 ? `${value.slice(0, 400)}…` : value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveData(item, depth + 1));
  }
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      result[key] = '[redacted]';
    } else {
      result[key] = redactSensitiveData(val, depth + 1);
    }
  }
  return result;
}

export function parsePagination(
  query: Request['query'],
  defaultLimit = 50,
  maxLimit = 100
): { limit: number; offset: number } {
  const rawLimit = typeof query.limit === 'string' ? Number(query.limit) : defaultLimit;
  const rawOffset = typeof query.offset === 'string' ? Number(query.offset) : 0;

  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, maxLimit)
      : defaultLimit;
  const offset =
    Number.isInteger(rawOffset) && rawOffset >= 0
      ? Math.min(rawOffset, 100_000)
      : 0;

  return { limit, offset };
}

export function isValidYmdDate(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
}

// Pluggable rate-limit store interface (in-memory for single-instance; drop-in Redis adapter for multi-instance)
export interface RateLimitHitResult {
  count: number;
  resetAt: number;
}

export interface RateLimitStore {
  hit(key: string, windowMs: number): RateLimitHitResult;
}

class BoundedMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, RateLimitHitResult>();
  private readonly maxEntries = 10_000;

  constructor() {
    setInterval(() => this.cleanup(), 5 * 60 * 1000).unref();
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [k, b] of this.buckets.entries()) {
      if (b.resetAt <= now) {
        this.buckets.delete(k);
      }
    }
  }

  hit(key: string, windowMs: number): RateLimitHitResult {
    const now = Date.now();
    if (this.buckets.size >= this.maxEntries) {
      this.cleanup();
      if (this.buckets.size >= this.maxEntries) {
        const firstKey = this.buckets.keys().next().value;
        if (firstKey) this.buckets.delete(firstKey);
      }
    }
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowMs };
      this.buckets.set(key, fresh);
      return fresh;
    }
    existing.count += 1;
    return existing;
  }
}

const defaultStore: RateLimitStore = new BoundedMemoryRateLimitStore();

// Sliding-window security anomaly detector (prevents log flooding while surfacing brute-force/intrusion bursts)
interface AnomalyBucket {
  count: number;
  resetAt: number;
  alerted: boolean;
}
const anomalyBuckets = new Map<string, AnomalyBucket>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of anomalyBuckets.entries()) {
    if (v.resetAt <= now) anomalyBuckets.delete(k);
  }
}, 5 * 60 * 1000).unref();

export type SecurityAuditWriter = (event: {
  actorUserId?: number | null;
  actorEmail?: string;
  action: string;
  targetEntity: string;
  targetId?: string;
  detailsJson?: Record<string, unknown>;
  ipAddress?: string;
}) => Promise<unknown>;

let securityAuditWriter: SecurityAuditWriter | null = null;

export function registerSecurityAuditWriter(writer: SecurityAuditWriter): void {
  securityAuditWriter = writer;
}

export function recordSecurityEvent(params: {
  type:
    | 'AUTH_TOKEN_INVALID'
    | 'AUTH_TOKEN_REVOKED'
    | 'AUTH_USER_DISABLED'
    | 'AUTH_UNVERIFIED_EMAIL'
    | 'ACCESS_DENIED_SUSPENDED'
    | 'ACCESS_DENIED_ADMIN'
    | 'ACCESS_DENIED_VIP'
    | 'ACCESS_DENIED_PROOF'
    | 'ACCESS_DENIED_BOOTSTRAP'
    | 'RATE_LIMIT_EXCEEDED'
    | 'CORS_ORIGIN_DENIED'
    | 'PRIVILEGE_ESCALATION_ATTEMPT';
  ip: string;
  path: string;
  actorUserId?: number | null;
  actorEmail?: string;
  details?: Record<string, unknown>;
  alertThreshold?: number;
  persistAudit?: boolean;
}): void {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const threshold = params.alertThreshold ?? 5;
  const key = `${params.type}:${params.ip}:${params.actorUserId ?? 'anon'}`;

  if (anomalyBuckets.size > 5000) {
    for (const [k, v] of anomalyBuckets.entries()) {
      if (v.resetAt <= now) anomalyBuckets.delete(k);
      if (anomalyBuckets.size <= 4000) break;
    }
  }

  let bucket = anomalyBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs, alerted: false };
    anomalyBuckets.set(key, bucket);
  }
  bucket.count += 1;

  const isAlert = bucket.count >= threshold && !bucket.alerted;
  if (isAlert) {
    bucket.alerted = true;
    console.warn(
      `[SECURITY ALERT] Repeated ${params.type} (${bucket.count}x in 5m) ip=${params.ip || 'unknown'} path=${params.path} user=${params.actorUserId ?? 'anon'}`
    );
  }

  // Always persist first occurrence, every anomaly alert, and critical privilege/admin events
  const shouldPersist =
    Boolean(securityAuditWriter) &&
    (params.persistAudit === true || isAlert || bucket.count === 1);

  if (shouldPersist && securityAuditWriter) {
    void securityAuditWriter({
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? 'anonymous',
      action: isAlert ? `SECURITY_ALERT_${params.type}` : params.type,
      targetEntity: 'security_event',
      targetId: params.path.slice(0, 120),
      detailsJson: {
        countInWindow: bucket.count,
        ...(params.details ? (redactSensitiveData(params.details) as Record<string, unknown>) : {}),
      },
      ipAddress: params.ip,
    });
  }
}

export function createRateLimiter(options: {
  name: string;
  maxRequests: number;
  windowMs: number;
  keyByUser?: boolean;
  store?: RateLimitStore;
}) {
  const store = options.store ?? defaultStore;
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as Request & { account?: { profile?: { id?: number; uid?: string; email?: string } } };
    const userKey = options.keyByUser && authReq.account?.profile?.uid ? `u:${authReq.account.profile.uid}` : null;
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.name}:${userKey ?? `ip:${clientIp}`}`;

    const hit = store.hit(key, options.windowMs);
    const remaining = Math.max(0, options.maxRequests - hit.count);
    const retryAfterSec = Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 1000));

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil(hit.resetAt / 1000)));

    if (hit.count > options.maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));
      recordSecurityEvent({
        type: 'RATE_LIMIT_EXCEEDED',
        ip: clientIp,
        path: `${req.baseUrl}${req.path}`,
        actorUserId: authReq.account?.profile?.id ?? null,
        actorEmail: authReq.account?.profile?.email,
        details: { limiter: options.name, maxRequests: options.maxRequests },
        alertThreshold: 3,
      });
      res.status(429).json({
        error: 'Trop de requêtes. Veuillez patienter quelques instants avant de réessayer.',
      });
      return;
    }

    next();
  };
}

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const appUrl = (process.env['APP_URL'] || '').trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.headers.host;
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'http';
  if (host) {
    allowed.add(`${proto}://${host}`);
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  return allowed;
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const isProd = process.env['NODE_ENV'] === 'production';
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim();
  const isHttps = req.secure || forwardedProto === 'https';

  const frameAncestors = isProd
    ? `'self'`
    : `'self' https://aistudio.google.com https://*.google.com`;

  // Tailored Content Security Policy for KOVIX07 (Vite + Firebase Auth + Google Fonts + ESPN team logos)
  const scriptSrc = isProd
    ? `'self' https://apis.google.com https://www.gstatic.com https://www.google.com`
    : `'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://www.google.com`;

  const csp = [
    `default-src 'self'`,
    `base-uri 'self'`,
    `object-src 'none'`,
    `frame-ancestors ${frameAncestors}`,
    `form-action 'self'`,
    `script-src ${scriptSrc}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `font-src 'self' https://fonts.gstatic.com data:`,
    `img-src 'self' data: blob: https:`,
    `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss: ws:`,
    `frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com`,
    `manifest-src 'self'`,
    `worker-src 'self'`,
  ].join('; ');

  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

export function apiCorsAndOriginGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());

  if (!origin) {
    next();
    return;
  }

  const allowedOrigins = getAllowedOrigins(req);
  if (allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  if (isMutating || req.method === 'OPTIONS') {
    recordSecurityEvent({
      type: 'CORS_ORIGIN_DENIED',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      path: `${req.baseUrl}${req.path}`,
      details: { origin },
      alertThreshold: 3,
    });
    res.status(403).json({ error: 'Origine de requête non autorisée.' });
    return;
  }

  // Non-mutating GET from unknown origin: proceed without setting CORS allow header
  next();
}
