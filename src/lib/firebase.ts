import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const AUTHORIZED_ADMIN_EMAILS = [
  'shaniltyra62@gmail.com',
  'jaydenfilms@movies.com',
  'ashibufilms@movies.com',
] as const;

const overrideProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
const isCustomProjectOverride = Boolean(
  overrideProjectId && overrideProjectId !== firebaseConfig.projectId
);

const resolvedFirebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || firebaseConfig.apiKey || '',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || firebaseConfig.authDomain || '',
  projectId: overrideProjectId || firebaseConfig.projectId || '',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
    firebaseConfig.storageBucket ||
    '',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    firebaseConfig.messagingSenderId ||
    '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || firebaseConfig.appId || '',
  measurementId:
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim() ||
    firebaseConfig.measurementId ||
    '',
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL?.trim() || undefined,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
    (isCustomProjectOverride ? '(default)' : firebaseConfig.firestoreDatabaseId) ||
    '(default)',
};

const REQUIRED_ENV_MAP: Array<[keyof typeof resolvedFirebaseConfig, string]> = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
];

const missingConfigVars = REQUIRED_ENV_MAP.filter(([field]) => {
  const val = String(resolvedFirebaseConfig[field] || '').trim();
  return (
    !val ||
    val.includes('remixed-') ||
    val.includes('YOUR_') ||
    val.includes('MY_')
  );
}).map(([, envName]) => envName);

export const firebaseConfigStatus = {
  valid: missingConfigVars.length === 0,
  missingVars: missingConfigVars,
  message:
    missingConfigVars.length > 0
      ? `Firebase configuration is incomplete. Missing or placeholder environment variables: ${missingConfigVars.join(', ')}.`
      : null,
};

if (!firebaseConfigStatus.valid) {
  console.error(firebaseConfigStatus.message);
}

// Prevent duplicate Firebase app initialization across hot reloads or bundled chunks
const app: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp({
      apiKey: resolvedFirebaseConfig.apiKey || 'missing-api-key',
      authDomain: resolvedFirebaseConfig.authDomain || 'missing-auth-domain',
      projectId: resolvedFirebaseConfig.projectId || 'missing-project-id',
      storageBucket: resolvedFirebaseConfig.storageBucket || undefined,
      messagingSenderId: resolvedFirebaseConfig.messagingSenderId || undefined,
      appId: resolvedFirebaseConfig.appId || 'missing-app-id',
      measurementId: resolvedFirebaseConfig.measurementId || undefined,
      databaseURL: resolvedFirebaseConfig.databaseURL,
    });

export let analytics: Analytics | null = null;
export const analyticsPromise: Promise<Analytics | null> =
  firebaseConfigStatus.valid &&
  typeof window !== 'undefined' &&
  Boolean(resolvedFirebaseConfig.measurementId)
    ? isSupported()
        .then((supported) => {
          if (!supported) return null;
          analytics = getAnalytics(app);
          return analytics;
        })
        .catch(() => null)
    : Promise.resolve(null);

export const FIREBASE_PROJECT_ID = resolvedFirebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = resolvedFirebaseConfig.firestoreDatabaseId || '(default)';

function createResilientFirestore(): Firestore {
  const customDbId =
    FIREBASE_DATABASE_ID && FIREBASE_DATABASE_ID !== '(default)'
      ? FIREBASE_DATABASE_ID
      : undefined;
  try {
    return customDbId
      ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, customDbId)
      : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
  } catch {
    return customDbId ? getFirestore(app, customDbId) : getFirestore(app);
  }
}

export const db: Firestore = createResilientFirestore();
export const auth: Auth = getAuth(app);
export const storage: FirebaseStorage = getStorage(app);

if (typeof window !== 'undefined' && firebaseConfigStatus.valid) {
  void setPersistence(auth, browserLocalPersistence).catch(() => {});
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export async function testConnection(): Promise<void> {
  if (!firebaseConfigStatus.valid) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn(
        `Firestore database "${FIREBASE_DATABASE_ID}" in project "${FIREBASE_PROJECT_ID}" is unreachable or not created yet. Open https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore to create it and deploy firestore.rules.`
      );
    }
  }
}

void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isAuthorizedAdminEmail(
  email: string | null | undefined,
  emailVerified: boolean | undefined
): boolean {
  if (!email || !emailVerified) return false;
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(
    email.trim().toLowerCase()
  );
}

export function getConfiguredMaxVideoBytes(): number {
  const raw = Number(import.meta.env.VITE_MAX_VIDEO_UPLOAD_BYTES || 5368709120);
  return Number.isFinite(raw) && raw >= 10 * 1024 * 1024
    ? Math.floor(raw)
    : 5 * 1024 * 1024 * 1024;
}

export function formatReadableFirebaseError(error: unknown): string {
  const code = String((error as any)?.code || '').toLowerCase();
  const raw = String((error as any)?.message || error || 'Unexpected error occurred.');
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      const inner = parsed.error.toLowerCase();
      if (inner.includes('permission') || inner.includes('insufficient')) {
        return 'You do not have permission to perform this action.';
      }
      return parsed.error;
    }
  } catch {
    // Not a JSON FirestoreErrorInfo payload
  }

  const lower = `${code} ${raw.toLowerCase()}`;
  if (lower.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not enabled yet in Firebase Authentication. Enable the Email/Password provider in Firebase Console (Authentication → Sign-in method) or use Google Sign-In.';
  }
  if (lower.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (
    lower.includes('auth/invalid-credential') ||
    lower.includes('auth/wrong-password') ||
    lower.includes('auth/user-not-found')
  ) {
    return 'Incorrect email or password. Double-check your credentials or reset your password.';
  }
  if (lower.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('auth/weak-password')) {
    return 'Password is too weak. Use at least 6 characters.';
  }
  if (lower.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('auth/requires-recent-login')) {
    return 'For your security, please sign out and sign back in before changing your password.';
  }
  if (lower.includes('auth/user-disabled')) {
    return 'This account has been disabled. Contact an administrator for assistance.';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'your deployment domain';
    return `Sign-in is blocked because "${host}" is not listed under Firebase Authorized Domains. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (lower.includes('auth/account-exists-with-different-credential')) {
    return 'An account already exists for this email with a different sign-in method. Sign in using Email & Password instead.';
  }
  if (lower.includes('auth/operation-not-supported-in-this-environment')) {
    return 'Google popup sign-in is not supported in this embedded frame. Open the app directly in your browser or sign in with Email & Password.';
  }
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'You do not have permission to perform this action.';
  }
  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return 'Sign-in popup was closed before completing.';
  }
  if (lower.includes('popup-blocked')) {
    return 'Popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (lower.includes('network-request-failed')) {
    return 'Network error while reaching Firebase services. Check your connection and try again.';
  }
  if (lower.includes('client is offline') || lower.includes('does not exist') || lower.includes('not-found')) {
    return `Firestore database "${FIREBASE_DATABASE_ID}" was not found or is offline in project "${FIREBASE_PROJECT_ID}". Create the (default) Firestore database in Firebase Console and deploy firestore.rules.`;
  }
  if (lower.includes('storage/unauthorized')) {
    return 'Firebase Storage denied this upload. Verify Storage Rules allow verified admin writes or publish using an authorized https:// link.';
  }
  if (lower.includes('storage/bucket-not-found') || lower.includes('storage/project-not-found')) {
    return 'Firebase Storage is not initialized in Firebase Console yet (note: Firebase Storage buckets may require upgrading the project to the Blaze pay-as-you-go plan). You can also publish anytime using an external https:// URL.';
  }
  return raw;
}
