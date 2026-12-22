import { ApiError } from './validate.js';

// ---- Security headers ------------------------------------------------------

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export function securityHeaders() {
  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

// ---- CORS: only the Capacitor app origins plus ALLOWED_ORIGINS -------------

const BUILT_IN_ORIGINS = ['https://localhost', 'capacitor://localhost'];

export function corsFor(extraOrigins = []) {
  const allowed = new Set([...BUILT_IN_ORIGINS, ...extraOrigins]);
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin) res.setHeader('Vary', 'Origin');
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  };
}

// ---- Rate limits (in memory, per process) ----------------------------------

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const DEFAULT_LIMITS = {
  signupIp: { max: 10, windowMs: HOUR },
  signupEmail: { max: 5, windowMs: HOUR },
  loginIp: { max: 30, windowMs: 15 * MINUTE },
  loginEmail: { max: 10, windowMs: 15 * MINUTE },
  general: { max: 600, windowMs: MINUTE }, // every other /api call, per IP
};

// overrides: { name: number } changes the maximum only (used by tests).
export function createLimiters(overrides = {}) {
  const cfg = {};
  for (const [name, def] of Object.entries(DEFAULT_LIMITS)) {
    const o = overrides[name];
    cfg[name] = typeof o === 'number' ? { ...def, max: o } : def;
  }
  const stores = Object.fromEntries(Object.keys(cfg).map((k) => [k, new Map()]));
  let calls = 0;

  function prune(now) {
    for (const m of Object.values(stores)) {
      for (const [key, e] of m) if (e.reset <= now) m.delete(key);
      if (m.size > 50000) m.clear(); // hard cap against memory growth
    }
  }

  return {
    // Throws a 429 ApiError when `key` is over the limit `name`.
    check(name, key) {
      const { max, windowMs } = cfg[name];
      const now = Date.now();
      if (++calls % 1000 === 0) prune(now);
      const m = stores[name];
      const k = String(key ?? 'unknown');
      let e = m.get(k);
      if (!e || e.reset <= now) {
        e = { n: 0, reset: now + windowMs };
        m.set(k, e);
      }
      e.n += 1;
      if (e.n > max) {
        throw new ApiError(429, 'slow_down', 'Too many tries. Wait a few minutes and try again.');
      }
    },
  };
}
