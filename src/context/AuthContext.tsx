import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  auth,
  googleProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  User,
} from '../firebase';
import { syncUserProfile } from '../services/firestoreSync';

export type SyncStatus = 'synced' | 'saving' | 'offline' | 'error' | 'local';

export interface AuthErrorInfo {
  code: string;
  message: string;
  domain?: string;
  solution?: string;
}

type BeforeLogoutCallback = (uid: string | null) => void;

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isSigningIn: boolean;
  syncStatus: SyncStatus;
  authError: AuthErrorInfo | null;
  setSyncStatus: (status: SyncStatus) => void;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  registerBeforeLogout: (cb: BeforeLogoutCallback) => () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  isSigningIn: false,
  syncStatus: 'local',
  authError: null,
  setSyncStatus: () => {},
  clearAuthError: () => {},
  signInWithGoogle: async () => {},
  logout: async () => {},
  registerBeforeLogout: () => () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [authError, setAuthError] = useState<AuthErrorInfo | null>(null);

  // Monotonic sequence counter to invalidate stale async auth operations across logout / account switch
  const authSeqRef = useRef(0);
  const beforeLogoutCallbacksRef = useRef<Set<BeforeLogoutCallback>>(new Set());

  const registerBeforeLogout = useCallback((cb: BeforeLogoutCallback) => {
    beforeLogoutCallbacksRef.current.add(cb);
    return () => {
      beforeLogoutCallbacksRef.current.delete(cb);
    };
  }, []);

  const parseAuthError = (err: any): AuthErrorInfo => {
    const code = err?.code || 'auth/unknown-error';
    const currentDomain = typeof window !== 'undefined' ? window.location.hostname : '';
    let message = 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง';
    let solution = '';

    if (code === 'auth/unauthorized-domain') {
      message = `โดเมน "${currentDomain}" ยังไม่ได้ถูกเพิ่มใน Authorized Domains ของ Firebase`;
      solution = `กรุณาเพิ่มโดเมน "${currentDomain}" ใน Firebase Console -> Authentication -> Settings -> Authorized Domains`;
    } else if (code === 'auth/network-request-failed') {
      message = 'ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้ กรุณาตรวจสอบสัญญาณแล้วลองใหม่อีกครั้ง';
    } else if (code === 'auth/account-exists-with-different-credential') {
      message = 'บัญชีอีเมลนี้ถูกเชื่อมต่อด้วยวิธีเข้าสู่ระบบอื่นแล้ว';
    } else if (err?.message) {
      message = `เข้าสู่ระบบไม่สำเร็จ (${code})`;
    }

    return {
      code,
      message,
      domain: currentDomain,
      solution,
    };
  };

  useEffect(() => {
    let isMounted = true;
    let authStateReady = false;
    let redirectReady = false;

    const finishLoadingIfReady = () => {
      if (isMounted && authStateReady && redirectReady) {
        setLoading(false);
      }
    };

    // Safety timeout so offline devices never stall waiting on getRedirectResult
    const redirectSafetyTimer = setTimeout(() => {
      if (!redirectReady) {
        redirectReady = true;
        finishLoadingIfReady();
      }
    }, 2500);

    // 1. Await redirect result on startup so redirect fallback completes cleanly
    const processRedirectResult = async () => {
      const redirectSeq = authSeqRef.current;
      try {
        const result = await getRedirectResult(auth);
        if (!isMounted) return;
        if (result?.user) {
          setUser(result.user);
          setAuthError(null);
          const targetUid = result.user.uid;
          const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
          setSyncStatus(isOffline ? 'offline' : 'saving');
          try {
            if (!isOffline) {
              await syncUserProfile(result.user);
            }
            if (isMounted && auth.currentUser?.uid === targetUid && authSeqRef.current === redirectSeq) {
              setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'synced');
            }
          } catch (e) {
            console.error('Failed to sync profile after redirect login:', e);
            if (isMounted && auth.currentUser?.uid === targetUid && authSeqRef.current === redirectSeq) {
              setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
            }
          }
        }
      } catch (error: any) {
        if (!isMounted) return;
        if (
          error?.code !== 'auth/popup-closed-by-user' &&
          error?.code !== 'auth/cancelled-popup-request'
        ) {
          console.error('Redirect sign-in error:', error);
          setAuthError(parseAuthError(error));
          setSyncStatus('error');
        }
      } finally {
        clearTimeout(redirectSafetyTimer);
        redirectReady = true;
        finishLoadingIfReady();
      }
    };

    processRedirectResult();

    // 2. Auth state observer updates user state immediately
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!isMounted) return;
      const seq = ++authSeqRef.current;
      setUser(currentUser);

      if (currentUser) {
        const targetUid = currentUser.uid;
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setSyncStatus(isOffline ? 'offline' : 'saving');
        setAuthError(null);
        try {
          if (!isOffline) {
            await syncUserProfile(currentUser);
          }
          if (!isMounted || authSeqRef.current !== seq || auth.currentUser?.uid !== targetUid) {
            return;
          }
          setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'synced');
        } catch (e) {
          console.error('Failed to sync user profile:', e);
          if (!isMounted || authSeqRef.current !== seq || auth.currentUser?.uid !== targetUid) {
            return;
          }
          setSyncStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error');
        }
      } else {
        setSyncStatus('local');
      }

      if (isMounted && authSeqRef.current === seq) {
        authStateReady = true;
        finishLoadingIfReady();
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(redirectSafetyTimer);
      unsubscribe();
    };
  }, []);

  const clearAuthError = () => {
    setAuthError(null);
  };

  // Unified Google Sign-In: Popup first (Desktop & Mobile/iOS PWA), automatic Redirect fallback only when popup is blocked or unsupported
  const signInWithGoogle = async () => {
    if (isSigningIn) return;
    setAuthError(null);
    setIsSigningIn(true);
    setSyncStatus('saving');

    googleProvider.setCustomParameters({ prompt: 'select_account' });

    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user) {
        const targetUid = res.user.uid;
        const seq = authSeqRef.current;
        await syncUserProfile(res.user);
        if (authSeqRef.current === seq && auth.currentUser?.uid === targetUid) {
          setSyncStatus('synced');
        }
      }
    } catch (error: any) {
      const code = error?.code || '';

      // Silently ignore user closing the popup window
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setSyncStatus(auth.currentUser ? 'synced' : 'local');
        return;
      }

      // Automatic redirect fallback ONLY when popup is blocked or unsupported in this environment
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError: any) {
          console.error('signInWithRedirect fallback failed:', redirectError);
          setAuthError(parseAuthError(redirectError));
          setSyncStatus('error');
          return;
        }
      }

      console.error('Google sign-in failed:', error);
      setAuthError(parseAuthError(error));
      setSyncStatus('error');
    } finally {
      setIsSigningIn(false);
    }
  };

  const logout = async () => {
    const previousUid = auth.currentUser?.uid ?? user?.uid ?? null;
    // Invalidate all in-flight async auth work immediately
    authSeqRef.current += 1;

    // Synchronously flush pending timers/offline queue & wipe UI/local display state
    beforeLogoutCallbacksRef.current.forEach((cb) => {
      try {
        cb(previousUid);
      } catch (e) {
        console.error('Error in beforeLogout callback:', e);
      }
    });

    setUser(null);
    setAuthError(null);
    setSyncStatus('local');

    try {
      await signOut(auth);
    } catch (error) {
      console.error('Sign out failed:', error);
      throw error;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isSigningIn,
        syncStatus,
        authError,
        setSyncStatus,
        clearAuthError,
        signInWithGoogle,
        logout,
        registerBeforeLogout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
