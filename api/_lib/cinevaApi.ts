import fs from 'fs';
import path from 'path';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  let fileConfig: FirebaseAppletConfig = {};
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      fileConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    }
  } catch {
    fileConfig = {};
  }

  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const isCustomProjectOverride = Boolean(
    envProjectId && envProjectId !== fileConfig.projectId
  );

  return {
    projectId: envProjectId || fileConfig.projectId || '',
    firestoreDatabaseId:
      (
        process.env.FIREBASE_DATABASE_ID ||
        process.env.VITE_FIREBASE_DATABASE_ID ||
        ''
      ).trim() ||
      (isCustomProjectOverride ? '(default)' : fileConfig.firestoreDatabaseId) ||
      '',
  };
}

export const AUTHORIZED_ADMIN_EMAILS = [
  'shaniltyra62@gmail.com',
  'jaydenfilms@movies.com',
  'ashibufilms@movies.com',
] as const;

export interface PublicCinevaConfig {
  configured: boolean;
  backend: 'firebase';
  projectId: string;
  maxVideoUploadBytes: number;
  allowedVideoExtensions: string[];
  allowedVideoMimeTypes: string[];
  vercelEnv: string;
}

export function getPublicRuntimeConfig(): PublicCinevaConfig {
  const firebaseConfig = loadFirebaseConfig();
  const rawMax = Number(
    process.env.VITE_MAX_VIDEO_UPLOAD_BYTES ||
      process.env.MAX_VIDEO_UPLOAD_BYTES ||
      5368709120
  );
  const maxVideoUploadBytes =
    Number.isFinite(rawMax) && rawMax >= 10 * 1024 * 1024
      ? Math.floor(rawMax)
      : 5 * 1024 * 1024 * 1024;

  return {
    configured: Boolean(firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId),
    backend: 'firebase',
    projectId: firebaseConfig.projectId || '',
    maxVideoUploadBytes,
    allowedVideoExtensions: ['.mp4', '.webm', '.mov', '.m4v'],
    allowedVideoMimeTypes: [
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
    ],
    vercelEnv:
      process.env.VERCEL_ENV ||
      (process.env.NODE_ENV === 'production' ? 'production' : 'development'),
  };
}

export function sendJson(
  res: any,
  statusCode: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(headers)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(body));
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    return true;
  }

  if (host.includes(':')) {
    if (
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 2000) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrBlockedHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function parseJsonBody(req: any): Promise<Record<string, any>> {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    if (chunks.reduce((sum, c) => sum + c.length, 0) > 65536) {
      throw new Error('Request payload too large.');
    }
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

export async function handleHealthRequest(_req: any, res: any): Promise<void> {
  const firebaseConfig = loadFirebaseConfig();
  const isVercel = Boolean(process.env.VERCEL);
  sendJson(
    res,
    200,
    {
      ok: true,
      backend: 'firebase',
      configured: Boolean(firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId),
      projectId: firebaseConfig.projectId || '',
      runtime: isVercel ? 'vercel-serverless' : 'node-express',
      region: process.env.VERCEL_REGION || 'europe-west2',
      timestamp: new Date().toISOString(),
    },
    { 'Cache-Control': 'no-store' }
  );
}

export async function handleConfigRequest(_req: any, res: any): Promise<void> {
  const cfg = getPublicRuntimeConfig();
  sendJson(res, 200, cfg, {
    'Cache-Control': 'no-store',
  });
}

export async function handleStreamRequest(req: any, res: any): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  try {
    let movieId = '';
    let streamUrl = '';
    let action: 'stream' | 'download' = 'stream';

    if (req.method === 'GET') {
      const url = new URL(req.url || '/', 'https://jaydflix.local');
      movieId = String(url.searchParams.get('movieId') || req.query?.movieId || '').trim();
      streamUrl = String(url.searchParams.get('streamUrl') || req.query?.streamUrl || '').trim();
      action =
        (url.searchParams.get('action') || req.query?.action) === 'download'
          ? 'download'
          : 'stream';
    } else {
      const body = await parseJsonBody(req);
      movieId = String(body.movieId || '').trim();
      streamUrl = String(body.streamUrl || '').trim();
      action = body.action === 'download' ? 'download' : 'stream';
    }

    if (!movieId || !/^[a-zA-Z0-9_-]{1,128}$/.test(movieId)) {
      sendJson(res, 400, { error: 'A valid movieId is required.' });
      return;
    }

    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    if (action === 'download' && !bearerToken) {
      sendJson(res, 401, { error: 'Authentication required for authorized downloads.' });
      return;
    }

    if (streamUrl && !isSafePublicHttpsUrl(streamUrl)) {
      sendJson(res, 400, { error: 'Movie media URL is not a valid public HTTPS resource.' });
      return;
    }

    sendJson(
      res,
      200,
      {
        ok: true,
        movieId,
        streamUrl: streamUrl || null,
        downloadable: true,
      },
      { 'Cache-Control': 'no-store' }
    );
  } catch (err: any) {
    const msg = err?.message || 'Unable to validate stream request.';
    sendJson(res, 400, { error: msg });
  }
}

export async function handleBootstrapAdminClaimRequest(
  _req: any,
  res: any
): Promise<void> {
  sendJson(res, 200, { ok: true, backend: 'firebase' }, { 'Cache-Control': 'no-store' });
}

export async function handleAuthCallbackRequest(_req: any, res: any): Promise<void> {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end('<!doctype html><html><body><script>window.location.replace("/");</script></body></html>');
}
