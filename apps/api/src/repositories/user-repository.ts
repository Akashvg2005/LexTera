import { randomUUID } from "node:crypto";
import type {
  AuthenticatedUser,
  ProjectSummary,
  UserPreferences,
  UserProfile,
} from "@lextera/shared";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { DatabaseClient } from "../db/index.js";
import { projects, users } from "../db/schema.js";

export interface UserPreferencesPatch {
  displayName?: string;
  theme?: "light" | "dark";
  aiDisclosureAcceptedAt?: string;
}

export interface UserRepository {
  /** Idempotently fetches or creates a user profile on first sign-in. */
  findOrCreateByAuth(authUser: AuthenticatedUser): Promise<UserProfile>;
  updateProfile(
    userId: string,
    emailVerified: boolean,
    patch: UserPreferencesPatch,
  ): Promise<UserProfile>;
  listProjectsForUser(userId: string): Promise<ProjectSummary[]>;
}

export class PostgresUserRepository implements UserRepository {
  constructor(private readonly database: DatabaseClient) {}

  async findOrCreateByAuth(authUser: AuthenticatedUser): Promise<UserProfile> {
    const db = this.database.db;

    await db
      .insert(users)
      .values({
        firebaseUid: authUser.uid,
        email: authUser.email,
        displayName: authUser.displayName,
        preferences: { theme: "light" },
        planTier: "free",
      })
      .onConflictDoNothing({ target: users.firebaseUid });

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.firebaseUid, authUser.uid))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new Error("Failed to bootstrap user profile");
    }

    return toUserProfile(row, authUser.emailVerified);
  }

  async updateProfile(
    userId: string,
    emailVerified: boolean,
    patch: UserPreferencesPatch,
  ): Promise<UserProfile> {
    const db = this.database.db;
    const existingRows = await db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new Error("User not found");
    }

    const nextPrefs: UserPreferences = {
      theme: patch.theme ?? existing.preferences.theme ?? "light",
      ...(patch.aiDisclosureAcceptedAt ??
      existing.preferences.aiDisclosureAcceptedAt
        ? {
            aiDisclosureAcceptedAt:
              patch.aiDisclosureAcceptedAt ??
              existing.preferences.aiDisclosureAcceptedAt,
          }
        : {}),
    };

    const updatedRows = await db
      .update(users)
      .set({
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        preferences: nextPrefs,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    const updated = updatedRows[0];
    if (!updated) {
      throw new Error("Failed to update user profile");
    }

    return toUserProfile(updated, emailVerified);
  }

  async listProjectsForUser(userId: string): Promise<ProjectSummary[]> {
    const db = this.database.db;
    const rows = await db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, userId), isNull(projects.deletedAt)))
      .orderBy(desc(projects.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      engine: row.engine === "texlive" ? "texlive" : "tectonic",
      mainNodeId: row.mainNodeId,
      role: "owner",
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
}

function toUserProfile(
  row: typeof users.$inferSelect,
  emailVerified: boolean,
): UserProfile {
  return {
    id: row.id,
    firebaseUid: row.firebaseUid,
    email: row.email,
    emailVerified,
    displayName: row.displayName,
    preferences: {
      theme: row.preferences?.theme === "dark" ? "dark" : "light",
      ...(row.preferences?.aiDisclosureAcceptedAt
        ? { aiDisclosureAcceptedAt: row.preferences.aiDisclosureAcceptedAt }
        : {}),
    },
    planTier: row.planTier,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** In-memory repository for unit tests and zero-Docker local dev runs. */
export class MemoryUserRepository implements UserRepository {
  private readonly byUid = new Map<string, UserProfile>();
  private readonly byId = new Map<string, UserProfile>();
  private readonly projectsByOwner = new Map<string, ProjectSummary[]>();

  async findOrCreateByAuth(authUser: AuthenticatedUser): Promise<UserProfile> {
    const existing = this.byUid.get(authUser.uid);
    if (existing) {
      const merged: UserProfile = {
        ...existing,
        email: existing.email ?? authUser.email,
        emailVerified: authUser.emailVerified,
      };
      this.byUid.set(authUser.uid, merged);
      this.byId.set(merged.id, merged);
      return merged;
    }

    const now = new Date().toISOString();
    const created: UserProfile = {
      id: randomUUID(),
      firebaseUid: authUser.uid,
      email: authUser.email,
      emailVerified: authUser.emailVerified,
      displayName: authUser.displayName,
      preferences: { theme: "light" },
      planTier: "free",
      createdAt: now,
      updatedAt: now,
    };
    this.byUid.set(authUser.uid, created);
    this.byId.set(created.id, created);
    return created;
  }

  async updateProfile(
    userId: string,
    emailVerified: boolean,
    patch: UserPreferencesPatch,
  ): Promise<UserProfile> {
    const existing = this.byId.get(userId);
    if (!existing) {
      throw new Error("User not found");
    }

    const nextPrefs: UserPreferences = {
      theme: patch.theme ?? existing.preferences.theme,
      ...(patch.aiDisclosureAcceptedAt ??
      existing.preferences.aiDisclosureAcceptedAt
        ? {
            aiDisclosureAcceptedAt:
              patch.aiDisclosureAcceptedAt ??
              existing.preferences.aiDisclosureAcceptedAt,
          }
        : {}),
    };

    const updated: UserProfile = {
      ...existing,
      emailVerified,
      displayName:
        patch.displayName !== undefined
          ? patch.displayName
          : existing.displayName,
      preferences: nextPrefs,
      updatedAt: new Date().toISOString(),
    };
    this.byUid.set(updated.firebaseUid, updated);
    this.byId.set(updated.id, updated);
    return updated;
  }

  async listProjectsForUser(userId: string): Promise<ProjectSummary[]> {
    return [...(this.projectsByOwner.get(userId) ?? [])];
  }
}
