import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { authRoutes } from './auth.js';
import { ensureIndexes } from './db.js';
import { photoRoutes } from './photos.js';
import { createLimiters, corsFor, securityHeaders } from './security.js';
import { syncRoutes } from './sync.js';
import { ApiError, fail } from './validate.js';

// createApp({db, webDir, allowedOrigins, trustProxy, limits})
//   db              a mongodb Db object (a real server, or an in-memory one for tests)
//   webDir          folder with the website (index.html, app.js ...); optional
//   allowedOrigins  extra CORS origins, on top of the Capacitor ones
//   trustProxy      Express trust proxy value (see config.parseTrustProxy)
//   limits          optional rate limit overrides (see security.js)
export async function createApp({ db, webDir, allowedOrigins = [], trustProxy = false, limits = {} }) {
  await ensureIndexes(db);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.set('query parser', 'simple'); // query values are always strings, never objects

  const limiters = createLimiters(limits);

  app.use(securityHeaders());
  app.use(corsFor(allowedOrigins));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use('/api', (req, res, next) => {
    try {
      limiters.check('general', req.ip);
      next();
    } catch (err) {
      next(err);
    }
  });

  // Sync batches can be large (200 changes of up to 32 KB). Everything else is small.
  // body-parser skips a body that is already parsed, so this order matters.
  app.use('/api/sync', express.json({ limit: '8mb' }));
  app.use('/api', express.json({ limit: '16kb' }));

  app.use('/api', authRoutes({ db, limiters }));
  app.use('/api', syncRoutes({ db }));
  app.use('/api', photoRoutes({ db }));
  app.use('/api', (req, res, next) => next(fail(404, 'not_found', 'There is nothing at this address.')));

  if (webDir && fs.existsSync(webDir)) {
    app.use(express.static(webDir, { index: 'index.html', dotfiles: 'ignore', setHeaders: cacheHeaders }));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    if (typeof err.status === 'number' && err.status >= 400 && err.status < 500 && err.expose) {
      if (err.status === 413) {
        return res.status(413).json({ error: { code: 'too_large', message: 'That is too big to send.' } });
      }
      return res.status(400).json({ error: { code: 'invalid', message: 'The request could not be read.' } });
    }
    // Log only the error type: messages can contain connection details.
    console.error('Unexpected error:', err.code || err.name || 'unknown');
    return res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong on our side. Try again in a moment.' } });
  });

  return app;
}

// html and sw.js are never cached. Scripts and styles are revalidated.
// Images and fonts can be cached for a day.
function cacheHeaders(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const base = path.basename(filePath).toLowerCase();
  if (ext === '.html' || base === 'sw.js') {
    res.setHeader('Cache-Control', 'no-store');
  } else if (['.js', '.css', '.webmanifest', '.json'].includes(ext)) {
    res.setHeader('Cache-Control', 'no-cache');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}
