"use client";

import type { Theme, UserProfile } from "@lextera/shared";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { fetchCurrentUser, updateUserPreferences } from "@/lib/api";
import { isFirebaseConfigured } from "@/lib/env";
import { createGoogleProvider, getFirebaseAuth } from "@/lib/firebase";

const DEV_TOKEN_KEY = "lextera.devToken";
const THEME_STORAGE_KEY = "lextera.theme";

interface AuthContextValue {
  mode: "firebase" | "dev";
  loading: boolean;
  token: string | null;
  profile: UserProfile | null;
  emailVerified: boolean;
  profileError: string | null;
  theme: Theme;
  setTheme: (next: Theme) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInAsDevUser: (handle: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  checkVerificationStatus: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function applyThemeClass(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const mode: "firebase" | "dev" = isFirebaseConfigured() ? "firebase" : "dev";

  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [theme, setThemeState] = useState<Theme>("light");

  // Load persisted theme early to prevent flash.
  useEffect(() => {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light") {
      setThemeState(stored);
      applyThemeClass(stored);
    } else {
      applyThemeClass("light");
    }
  }, []);

  const bootstrapProfile = useCallback(async (idToken: string) => {
    setProfileError(null);
    try {
      const { user } = await fetchCurrentUser(idToken);
      setProfile(user);
      setEmailVerified(user.emailVerified);
      setThemeState(user.preferences.theme);
      applyThemeClass(user.preferences.theme);
      window.localStorage.setItem(THEME_STORAGE_KEY, user.preferences.theme);
    } catch (err) {
      setProfileError(
        err instanceof Error
          ? err.message
          : "Unable to load your account. Please try again.",
      );
    }
  }, []);

  useEffect(() => {
    if (mode === "firebase") {
      const auth = getFirebaseAuth();
      if (!auth) {
        setLoading(false);
        return;
      }

      const unsubscribe = onAuthStateChanged(auth, async (user) => {
        setFirebaseUser(user);
        if (!user) {
          setToken(null);
          setProfile(null);
          setEmailVerified(false);
          setProfileError(null);
          setLoading(false);
          return;
        }

        try {
          const idToken = await user.getIdToken();
          setToken(idToken);
          setEmailVerified(user.emailVerified);
          await bootstrapProfile(idToken);
        } finally {
          setLoading(false);
        }
      });

      return () => unsubscribe();
    }

    // Local dev mode stand-in (never active when Firebase is configured).
    const saved = window.localStorage.getItem(DEV_TOKEN_KEY);
    if (saved && saved.startsWith("dev:")) {
      setToken(saved);
      setEmailVerified(true);
      void bootstrapProfile(saved).finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [bootstrapProfile, mode]);

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    await bootstrapProfile(token);
  }, [bootstrapProfile, token]);

  const setTheme = useCallback(
    async (next: Theme) => {
      setThemeState(next);
      applyThemeClass(next);
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
      if (!token) return;
      try {
        const { user } = await updateUserPreferences(token, {
          preferences: { theme: next },
        });
        setProfile(user);
      } catch {
        // Keep local preference applied even if API is momentarily unreachable.
      }
    },
    [token],
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const auth = getFirebaseAuth();
      if (!auth) {
        throw new Error("Firebase Auth is not configured. Use local dev sign-in.");
      }
      await signInWithEmailAndPassword(auth, email, password);
    },
    [],
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const auth = getFirebaseAuth();
      if (!auth) {
        throw new Error("Firebase Auth is not configured. Use local dev sign-in.");
      }
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
      await sendEmailVerification(cred.user);
    },
    [],
  );

  const signInWithGoogle = useCallback(async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error("Firebase Auth is not configured. Use local dev sign-in.");
    }
    await signInWithPopup(auth, createGoogleProvider());
  }, []);

  const signInAsDevUser = useCallback(
    async (handle: string) => {
      if (mode !== "dev") {
        throw new Error("Dev sign-in is disabled in Firebase mode.");
      }
      const clean = handle
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, "");
      if (!clean) {
        throw new Error("Enter a valid developer handle (e.g. alice).");
      }
      const devToken = `dev:${clean}`;
      window.localStorage.setItem(DEV_TOKEN_KEY, devToken);
      setToken(devToken);
      setEmailVerified(true);
      await bootstrapProfile(devToken);
    },
    [bootstrapProfile, mode],
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    const auth = getFirebaseAuth();
    if (!auth) {
      throw new Error("Password reset requires Firebase Auth configuration.");
    }
    await sendPasswordResetEmail(auth, email);
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!firebaseUser) {
      throw new Error("No signed-in Firebase user.");
    }
    await sendEmailVerification(firebaseUser);
  }, [firebaseUser]);

  const checkVerificationStatus = useCallback(async () => {
    if (mode !== "firebase") return true;
    const auth = getFirebaseAuth();
    if (!auth?.currentUser) return false;
    await reload(auth.currentUser);
    const verified = auth.currentUser.emailVerified;
    setEmailVerified(verified);
    if (verified) {
      const freshToken = await auth.currentUser.getIdToken(true);
      setToken(freshToken);
      await bootstrapProfile(freshToken);
    }
    return verified;
  }, [bootstrapProfile, mode]);

  const signOut = useCallback(async () => {
    if (mode === "firebase") {
      const auth = getFirebaseAuth();
      if (auth) await firebaseSignOut(auth);
    } else {
      window.localStorage.removeItem(DEV_TOKEN_KEY);
    }
    setToken(null);
    setFirebaseUser(null);
    setProfile(null);
    setEmailVerified(false);
    setProfileError(null);
  }, [mode]);

  const value = useMemo<AuthContextValue>(
    () => ({
      mode,
      loading,
      token,
      profile,
      emailVerified,
      profileError,
      theme,
      setTheme,
      refreshProfile,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signInAsDevUser,
      sendPasswordReset,
      resendVerificationEmail,
      checkVerificationStatus,
      signOut,
    }),
    [
      mode,
      loading,
      token,
      profile,
      emailVerified,
      profileError,
      theme,
      setTheme,
      refreshProfile,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signInAsDevUser,
      sendPasswordReset,
      resendVerificationEmail,
      checkVerificationStatus,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
