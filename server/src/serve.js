import { createApp } from './app.js';

// Starts the HTTP server on `port` and resolves with the Node server object.
export async function serve({ db, port, webDir, allowedOrigins, trustProxy, limits }) {
  const app = await createApp({ db, webDir, allowedOrigins, trustProxy, limits });
  return new Promise((resolve, reject) => {
    const server = app.listen(port);
    server.once('error', reject);
    server.once('listening', () => resolve(server));
  });
}

export function stopServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}
