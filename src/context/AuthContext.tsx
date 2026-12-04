import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  fetchUserLibraryFromFirestore,
  syncUserProfileToFirestore,
  toggleWatchlistInFirestore,
  updateUserDisplayNameInFirestore,
} from '../lib/cinevaFirebase';
import {
  auth,
  firebaseConfigStatus,
  formatReadableFirebaseError,
  googleAuthProvider,
} from '../lib/firebase';
import type { Movie, UserLibrary, UserProfile } from '../types';

export { formatReadableFirebaseError as formatAuthError };

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  library: UserLibrary;
  watchlistIds: Set<string>;
  setCatalogMovies: (movies: Movie[]) => void;
  refreshSession: () => Promise<void>;
  refreshLibrary: (moviesOverride?: Movie[]) => Promise<void>;
  signInWithGoogle: () => Promise<UserProfile | null>;
  signInWithEmail: (email: string, password: string) => Promise<UserProfile | null>;
  signUpWithEmail: (
    displayName: string,
    email: string,
    password: string
  ) => Promise<{ profile: UserProfile | null; verificationEmailSent: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  toggleWatchlist: (movieId: string) => Promise<boolean>;
}

const EMPTY_LIBRARY: UserLibrary = {
  watchlist: [],
  continueWatching: [],
  watchHistory: [],
  downloads: [],
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [library, setLibrary] = useState<UserLibrary>(EMPTY_LIBRARY);
  const catalogMoviesRef = useRef<Movie[]>([]);
  const activeUidRef = useRef<string | null>(null);

  const refreshLibrary = useCallback(async (moviesOverride?: Movie[]) => {
    const uid = activeUidRef.current;
    if (!uid) {
      setLibrary(EMPTY_LIBRARY);
      return;
    }
    const moviesList = moviesOverride || catalogMoviesRef.current;
    try {
      const data = await fetchUserLibraryFromFirestore(uid, moviesList);
      setLibrary(data);
    } catch {
      setLibrary(EMPTY_LIBRARY);
    }
  }, []);

  const setCatalogMovies = useCallback(
    (movies: Movie[]) => {
      catalogMoviesRef.current = movies;
      if (activeUidRef.current) {
        refreshLibrary(movies).catch(() => {});
      }
    },
    [refreshLibrary]
  );

  const hydrateFromFirebaseUser = useCallback(
    async (fbUser: User | null): Promise<UserProfile | null> => {
      if (!fbUser) {
        activeUidRef.current = null;
        setUser(null);
        setLibrary(EMPTY_LIBRARY);
        return null;
      }
      activeUidRef.current = fbUser.uid;

      // Sync trusted server admin claim when verified user signs in
      let serverVerifiedAdmin = false;
      if (fbUser.emailVerified) {
        try {
          const token = await fbUser.getIdToken();
          const claimRes = await fetch('/api/admin/bootstrap-claim', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
            },
          });
          if (claimRes.ok) {
            const claimData = await claimRes.json();
            if (claimData?.isAdmin) {
              serverVerifiedAdmin = true;
            }
            if (claimData?.customClaimsSynced) {
              await fbUser.getIdToken(true).catch(() => {});
            }
          }
        } catch {
          // Non-admin or preview offline fallback
        }
      }

      const tokenResult = await fbUser.getIdTokenResult().catch(() => null);
      const hasAdminClaim =
        tokenResult?.claims?.admin === true ||
        tokenResult?.claims?.role === 'admin' ||
        serverVerifiedAdmin;

      const profile = await syncUserProfileToFirestore(fbUser, hasAdminClaim);
      setUser(profile);
      await refreshLibrary(catalogMoviesRef.current);
      return profile;
    },
    [refreshLibrary]
  );

  const refreshSession = useCallback(async () => {
    try {
      const current = auth.currentUser;
      if (current) {
        await current.reload().catch(() => {});
        await current.getIdToken(true).catch(() => {});
      }
      await hydrateFromFirebaseUser(auth.currentUser);
    } catch {
      // ignore refresh failure
    } finally {
      setLoading(false);
    }
  }, [hydrateFromFirebaseUser]);

  useEffect(() => {
    if (!firebaseConfigStatus.valid) {
      setLoading(false);
      return;
    }

    let active = true;

    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        await result.user.getIdToken(true).catch(() => {});
        await hydrateFromFirebaseUser(result.user);
      })
      .catch(() => {
        // Redirect result errors will surface on explicit sign-in attempts
      });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      try {
        await hydrateFromFirebaseUser(fbUser);
      } catch {
        if (active) {
          setUser(null);
          setLibrary(EMPTY_LIBRARY);
        }
      } finally {
        if (active) setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [hydrateFromFirebaseUser]);

  const signInWithGoogle = async (): Promise<UserProfile | null> => {
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      await credential.user.getIdToken(true).catch(() => {});
      return await hydrateFromFirebaseUser(credential.user);
    } catch (error) {
      const code = String((error as any)?.code || '').toLowerCase();
      if (
        (code.includes('popup-blocked') ||
          code.includes('operation-not-supported-in-this-environment')) &&
        !isInsideIframe()
      ) {
        await signInWithRedirect(auth, googleAuthProvider);
        return null;
      }
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const signInWithEmail = async (
    email: string,
    password: string
  ): Promise<UserProfile | null> => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      throw new Error('Enter both your email and password.');
    }
    try {
      const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      return await hydrateFromFirebaseUser(credential.user);
    } catch (error) {
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const signUpWithEmail = async (
    displayName: string,
    email: string,
    password: string
  ): Promise<{ profile: UserProfile | null; verificationEmailSent: boolean }> => {
    const cleanName = displayName.trim().slice(0, 80);
    const cleanEmail = email.trim();
    if (cleanName.length < 2) {
      throw new Error('Display name must be at least 2 characters.');
    }
    if (!cleanEmail) {
      throw new Error('Please enter a valid email address.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    try {
      const credential = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password
      );
      await updateProfile(credential.user, { displayName: cleanName }).catch(
        () => {}
      );
      await updateUserDisplayNameInFirestore(credential.user.uid, cleanName).catch(
        () => {}
      );
      const verificationEmailSent = await sendEmailVerification(credential.user)
        .then(() => true)
        .catch(() => false);
      const profile = await hydrateFromFirebaseUser(credential.user);
      return { profile, verificationEmailSent };
    } catch (error) {
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const sendPasswordReset = async (email: string): Promise<void> => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('Enter your account email address first.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (error) {
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const resendVerificationEmail = async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('Sign in first to send a verification email.');
    }
    try {
      await sendEmailVerification(current);
    } catch (error) {
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<void> => {
    const current = auth.currentUser;
    if (!current || !current.email) {
      throw new Error('Sign in with an email account to update your password.');
    }
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    try {
      const credential = EmailAuthProvider.credential(current.email, currentPassword);
      await reauthenticateWithCredential(current, credential);
      await updatePassword(current, newPassword);
    } catch (error) {
      throw new Error(formatReadableFirebaseError(error));
    }
  };

  const logout = async () => {
    await signOut(auth).catch(() => {});
    activeUidRef.current = null;
    setUser(null);
    setLibrary(EMPTY_LIBRARY);
  };

  const watchlistIds = new Set(library.watchlist.map((m) => m.id));

  const toggleWatchlist = async (movieId: string): Promise<boolean> => {
    if (!user) {
      throw new Error('AUTH_REQUIRED');
    }
    const currentlySaved = watchlistIds.has(movieId);
    const nextState = await toggleWatchlistInFirestore(
      user.uid,
      movieId,
      currentlySaved
    );
    await refreshLibrary();
    return nextState;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        library,
        watchlistIds,
        setCatalogMovies,
        refreshSession,
        refreshLibrary,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        changePassword,
        logout,
        toggleWatchlist,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
