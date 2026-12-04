import path from 'path';
import dotenv from 'dotenv';
import express from 'express';
import {
  handleAdminManageRequest,
  handleAuthCallbackRequest,
  handleBootstrapAdminClaimRequest,
  handleConfigRequest,
  handleHealthRequest,
  handleMoviesApiRequest,
  handleStatsRequest,
  handleStreamRequest,
  handleUploadAuthRequest,
} from './api/_lib/cinevaApi.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (req, res) => {
    void handleHealthRequest(req, res);
  });

  app.get('/api/config', (req, res) => {
    void handleConfigRequest(req, res);
  });

  app.all('/api/stream', (req, res) => {
    void handleStreamRequest(req, res);
  });

  app.post('/api/upload-auth', (req, res) => {
    void handleUploadAuthRequest(req, res);
  });

  app.all('/api/movies', (req, res) => {
    void handleMoviesApiRequest(req, res);
  });

  app.post('/api/stats', (req, res) => {
    void handleStatsRequest(req, res);
  });

  app.post('/api/admin/bootstrap-claim', (req, res) => {
    void handleBootstrapAdminClaimRequest(req, res);
  });

  app.all('/api/admin/manage', (req, res) => {
    void handleAdminManageRequest(req, res);
  });

  app.get(['/auth/callback', '/auth/callback/', '/api/auth-callback'], (req, res) => {
    void handleAuthCallbackRequest(req, res);
  });

  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JaydFlix server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start JaydFlix server:', err);
  process.exit(1);
});
