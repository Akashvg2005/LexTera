import type { AuthenticatedUser, AuthVerifier } from "@lextera/shared";
import { initializeApp, getApps, applicationDefault } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getAppCheck } from "firebase-admin/app-check";

export class FirebaseAuthVerifier implements AuthVerifier {
  private readonly enforceAppCheck: boolean;
  private readonly checkRevoked: boolean;

  constructor(options: { projectId?: string; enforceAppCheck: boolean }) {
    this.enforceAppCheck = options.enforceAppCheck;
    const hasServiceCreds = Boolean(process.env["GOOGLE_APPLICATION_CREDENTIALS"]);
    const isEmulator = Boolean(process.env["FIREBASE_AUTH_EMULATOR_HOST"]);
    // Revocation checks require privileged service-account creds; signature,
    // issuer, audience, and expiry are ALWAYS verified using public JWKS certs.
    this.checkRevoked = hasServiceCreds && !isEmulator;

    if (getApps().length === 0) {
      initializeApp(
        hasServiceCreds
          ? { projectId: options.projectId, credential: applicationDefault() }
          : { projectId: options.projectId },
      );
    }
  }

  async verifyIdToken(token: string): Promise<AuthenticatedUser> {
    const decoded = await getAuth().verifyIdToken(token, this.checkRevoked);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
      displayName: decoded.name ?? null,
    };
  }

  async verifyAppCheck(token: string | undefined): Promise<void> {
    if (!this.enforceAppCheck) return;
    if (!token) {
      throw new Error("Missing Firebase App Check token");
    }
    await getAppCheck().verifyToken(token);
  }
}

/**
 * Local development stand-in strictly for Phase 0 dev/testing.
 * Never enabled in production.
 */
export class DevAuthVerifier implements AuthVerifier {
  async verifyIdToken(token: string): Promise<AuthenticatedUser> {
    if (!token.startsWith("dev:")) {
      throw new Error("Invalid dev token; expected format 'dev:<uid>'");
    }
    const uid = token.slice(4).trim();
    if (!uid) {
      throw new Error("Empty dev uid");
    }
    return {
      uid,
      email: `${uid}@local.lextera.dev`,
      emailVerified: true,
      displayName: uid,
    };
  }

  async verifyAppCheck(): Promise<void> {
    // Bypassed strictly in local dev mode.
  }
}
