import fs from 'node:fs';

// TRUST_PROXY: "" or "false" = do not trust forwarded IPs (default);
// a number = trust that many proxy hops (Render: 1); "true" = trust all;
// anything else is passed to Express as an address list (e.g. "loopback").
export function parseTrustProxy(raw) {
  const v = (raw ?? '').trim();
  if (v === '' || v.toLowerCase() === 'false') return false;
  if (v.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

export function parseOrigins(raw) {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

// Reads KEY=VALUE lines from a .env file without overriding variables that are
// already set. No dependency needed; works on Node 20.
export function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}
