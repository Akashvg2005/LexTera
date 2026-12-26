"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/auth-card";
import { useAuth } from "@/components/auth-provider";

export default function VerifyEmailPage() {
  const router = useRouter();
  const {
    loading,
    token,
    profile,
    emailVerified,
    resendVerificationEmail,
    checkVerificationStatus,
    signOut,
  } = useAuth();

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!token) {
      router.replace("/login");
    } else if (emailVerified) {
      router.replace("/dashboard");
    }
  }, [emailVerified, loading, router, token]);

  async function handleCheck() {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const ok = await checkVerificationStatus();
      if (ok) {
        router.replace("/dashboard");
      } else {
        setMessage("Email is not verified yet. Please click the link in your inbox.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await resendVerificationEmail();
      setMessage("Verification email sent again.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not resend email.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Verify your email"
      subtitle={`We sent a verification link to ${profile?.email ?? "your email address"}.`}
      footer={
        <button
          type="button"
          onClick={() => void signOut().then(() => router.replace("/login"))}
          className="font-medium text-slate-600 hover:underline dark:text-slate-400"
        >
          Sign out and use another account
        </button>
      }
    >
      <div className="space-y-4">
        {message && (
          <div
            role="status"
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200"
          >
            {message}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
          >
            {error}
          </div>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleCheck()}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
        >
          I&apos;ve verified my email
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleResend()}
          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          Resend verification email
        </button>
      </div>
    </AuthCard>
  );
}
