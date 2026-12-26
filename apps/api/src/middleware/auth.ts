import type { AuthenticatedUser, AuthVerifier, UserProfile } from "@lextera/shared";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserRepository } from "../repositories/user-repository.js";

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthenticatedUser;
    currentUser?: UserProfile;
  }
}

export interface AuthMiddlewareDeps {
  auth: AuthVerifier;
  users: UserRepository;
}

/**
 * Verifies Firebase ID token (and optional App Check token), then idempotently
 * bootstraps/loads the internal user profile on first sign-in (PRD §7.1, §10).
 */
export function createRequireAuth(deps: AuthMiddlewareDeps) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (deps.auth.verifyAppCheck) {
      const appCheckHeader = request.headers["x-firebase-appcheck"];
      const appCheckToken =
        typeof appCheckHeader === "string" ? appCheckHeader.trim() : undefined;
      try {
        await deps.auth.verifyAppCheck(appCheckToken);
      } catch (err) {
        request.log.warn(
          { err, requestId: request.id },
          "App Check verification failed",
        );
        await reply.status(401).send({
          error: "invalid_app_check",
          message: "App Check verification failed.",
          requestId: request.id,
        });
        return;
      }
    }

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      await reply.status(401).send({
        error: "unauthorized",
        message: "Missing or malformed Authorization bearer token.",
        requestId: request.id,
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      await reply.status(401).send({
        error: "unauthorized",
        message: "Bearer token cannot be empty.",
        requestId: request.id,
      });
      return;
    }

    let authUser: AuthenticatedUser;
    try {
      authUser = await deps.auth.verifyIdToken(token);
    } catch (err) {
      request.log.warn(
        { err, requestId: request.id },
        "ID token verification failed",
      );
      await reply.status(401).send({
        error: "invalid_token",
        message: "Authentication token is invalid or expired.",
        requestId: request.id,
      });
      return;
    }

    const profile = await deps.users.findOrCreateByAuth(authUser);
    request.authUser = authUser;
    request.currentUser = profile;
  };
}
