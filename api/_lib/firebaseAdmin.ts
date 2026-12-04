import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage, type Storage } from 'firebase-admin/storage';

export const AUTHORIZED_ADMIN_EMAILS = [
  'shaniltyra62@gmail.com',
  'jaydenfilms@movies.com',
  'ashibufilms@movies.com',
] as const;

export interface ServerFirebaseConfig {
  projectId: string;
  storageBucket: string;
  firestoreDatabaseId: string;
  clientEmail: string;
  privateKey: string;
  hasServiceAccount: boolean;
}

interface FirebaseAppletConfigFile {
  projectId?: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
}

function readAppletConfigFile(): FirebaseAppletConfigFile {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfigFile;
    }
  } catch {
    // Ignore missing or unreadable fallback config file
  }
  return {};
}

function normalizePrivateKey(raw: string | undefined): string {
  if (!raw) return '';
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  return key.replace(/\\n/g, '\n');
}

export function getServerFirebaseConfig(): ServerFirebaseConfig {
  const fileConfig = readAppletConfigFile();
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const isCustomProjectOverride = Boolean(
    envProjectId && envProjectId !== fileConfig.projectId
  );

  const projectId = envProjectId || fileConfig.projectId || '';
  const storageBucket =
    (
      process.env.FIREBASE_STORAGE_BUCKET ||
      process.env.VITE_FIREBASE_STORAGE_BUCKET ||
      ''
    ).trim() ||
    fileConfig.storageBucket ||
    (projectId ? `${projectId}.firebasestorage.app` : '');

  const firestoreDatabaseId =
    (
      process.env.FIREBASE_DATABASE_ID ||
      process.env.VITE_FIREBASE_DATABASE_ID ||
      ''
    ).trim() ||
    (isCustomProjectOverride ? '(default)' : fileConfig.firestoreDatabaseId) ||
    '(default)';

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
  const hasServiceAccount = Boolean(
    projectId &&
      clientEmail &&
      privateKey &&
      privateKey.includes('BEGIN PRIVATE KEY')
  );

  return {
    projectId,
    storageBucket,
    firestoreDatabaseId,
    clientEmail,
    privateKey,
    hasServiceAccount,
  };
}

const ADMIN_SERVICE_APP_NAME = 'jaydflix-admin-service';
const TOKEN_VERIFY_APP_NAME = 'jaydflix-token-verifier';

function getOrInitServiceAccountApp(cfg: ServerFirebaseConfig): App {
  const existing = getApps().find((a) => a.name === ADMIN_SERVICE_APP_NAME);
  if (existing) return existing;

  return initializeApp(
    {
      credential: cert({
        projectId: cfg.projectId,
        clientEmail: cfg.clientEmail,
        privateKey: cfg.privateKey,
      }),
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket || undefined,
    },
    ADMIN_SERVICE_APP_NAME
  );
}

function getOrInitTokenVerifyApp(cfg: ServerFirebaseConfig): App {
  const existing = getApps().find((a) => a.name === TOKEN_VERIFY_APP_NAME);
  if (existing) return existing;
  if (getApps().length > 0 && cfg.hasServiceAccount) {
    return getOrInitServiceAccountApp(cfg);
  }
  return initializeApp(
    {
      projectId: cfg.projectId,
      storageBucket: cfg.storageBucket || undefined,
    },
    TOKEN_VERIFY_APP_NAME
  );
}

export function isAdminSdkReady(): boolean {
  return getServerFirebaseConfig().hasServiceAccount;
}

export function getAdminAuthInstance(): Auth | null {
  const cfg = getServerFirebaseConfig();
  if (!cfg.projectId) return null;
  const app = cfg.hasServiceAccount
    ? getOrInitServiceAccountApp(cfg)
    : getOrInitTokenVerifyApp(cfg);
  return getAuth(app);
}

export function getAdminFirestoreInstance(): Firestore | null {
  const cfg = getServerFirebaseConfig();
  if (!cfg.hasServiceAccount) return null;
  const app = getOrInitServiceAccountApp(cfg);
  return cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);
}

export function getAdminStorageInstance(): Storage | null {
  const cfg = getServerFirebaseConfig();
  if (!cfg.hasServiceAccount) return null;
  const app = getOrInitServiceAccountApp(cfg);
  return getStorage(app);
}

export function extractBearerToken(req: any): string {
  const rawHeader = String(
    req?.headers?.authorization || req?.headers?.Authorization || ''
  ).trim();
  if (!rawHeader.toLowerCase().startsWith('bearer ')) return '';
  return rawHeader.slice(7).trim();
}

export async function verifyBearerIdToken(
  req: any
): Promise<DecodedIdToken | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const adminAuth = getAdminAuthInstance();
  if (!adminAuth) return null;

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded || decoded.firebase?.sign_in_provider === 'anonymous') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function isBootstrapAdminEmail(email: string | undefined): boolean {
  if (!email) return false;
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(
    email.trim().toLowerCase()
  );
}

export async function verifyCallerIsAdmin(
  decoded: DecodedIdToken
): Promise<boolean> {
  if (!decoded || decoded.email_verified !== true) {
    return false;
  }
  if (decoded.firebase?.sign_in_provider === 'anonymous') {
    return false;
  }

  // 1. Trusted Firebase Auth custom claim set exclusively by the server
  if (decoded.admin === true || decoded.role === 'admin') {
    return true;
  }

  // 2. Primary bootstrap administrator emails
  const normalizedEmail = (decoded.email || '').trim().toLowerCase();
  if (isBootstrapAdminEmail(normalizedEmail)) {
    return true;
  }

  // 3. Server-verified Firestore /admins and /adminEmails allowlists
  const db = getAdminFirestoreInstance();
  if (db) {
    try {
      const adminUidDoc = await db.collection('admins').doc(decoded.uid).get();
      if (adminUidDoc.exists) return true;

      if (normalizedEmail) {
        const allowDoc = await db
          .collection('adminEmails')
          .doc(normalizedEmail)
          .get();
        if (allowDoc.exists) return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

export { getApp, getApps };
