import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import path from 'node:path';
import {createServer as createViteServer} from 'vite';
import {getDb} from './src/server/db.ts';
import {createApiRouter} from './src/server/routes.ts';

const NO_HMR_VITE_CLIENT = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`;

async function startServer() {
  // Initialize SQLite database schema on boot
  getDb();

  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({limit: '2mb'}));

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const allowedCapOrigins = new Set([
      'capacitor://localhost',
      'ionic://localhost',
      'https://localhost',
      'http://localhost',
    ]);
    const customOrigin = process.env.CORS_ORIGIN?.trim();
    if (origin && (allowedCapOrigins.has(origin) || (customOrigin && origin === customOrigin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-family-key');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  // Optional private family device key gate when FAMILY_ACCESS_KEY is configured in environment
  const familyKey = process.env.FAMILY_ACCESS_KEY?.trim();
  if (familyKey) {
    app.use('/api', (req, res, next) => {
      const supplied = req.headers['x-family-key'] || req.query.key;
      if (supplied === familyKey) {
        return next();
      }
      return res.status(403).json({error: 'Private family access key required.'});
    });
  }

  app.use('/api', createApiRouter());

  if (process.env.NODE_ENV !== 'production') {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(NO_HMR_VITE_CLIENT);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : {server: httpServer},
        ws: disableHmr ? false : {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Family Business Manager server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
