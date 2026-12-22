// Small, strict input helpers. Every value from a client is checked for its
// JSON type before use, so an object where a string is expected is rejected
// (this blocks NoSQL operator injection such as {"$ne": null}).

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const fail = (status, code, message) => new ApiError(status, code, message);

export const invalid = (message = 'Some information is missing or not in the right form.') =>
  new ApiError(400, 'invalid', message);

export const LISTS = Object.freeze(['goals', 'tasks', 'notes', 'vision']);
export const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The request body must be a JSON object (not an array, not a string).
export function bodyOf(req) {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw invalid();
  return b;
}

// Returns the value only if it is a string within the length limits.
export function textField(obj, key, { min = 0, max = Infinity, trim = false, message } = {}) {
  let v = obj[key];
  if (typeof v !== 'string') throw invalid(message);
  if (trim) v = v.trim();
  if (v.length < min || v.length > max) throw invalid(message);
  return v;
}

export function normalizeEmail(raw) {
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) throw invalid('Enter a valid email address.');
  return e;
}

// A safe integer >= min, or null.
export function safeInt(v, min = 0) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min ? v : null;
}
