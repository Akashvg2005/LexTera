/**
 * Normalizes and validates a project-relative POSIX path to guard against
 * path traversal, absolute paths, Windows drive letters, null bytes, and
 * control characters (used by ZIP import and file/folder CRUD).
 */
export function normalizeProjectPath(rawPath: string): string {
  if (rawPath.includes("\0")) {
    throw new Error("Path contains null byte");
  }
  const replaced = rawPath.replace(/\\/g, "/").trim();
  if (!replaced) {
    throw new Error("Path cannot be empty");
  }
  if (replaced.startsWith("/")) {
    throw new Error(`Absolute paths are not allowed: ${rawPath}`);
  }
  if (/^[a-zA-Z]:/.test(replaced)) {
    throw new Error(`Drive-letter paths are not allowed: ${rawPath}`);
  }

  const parts = replaced.split("/");
  const clean: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") {
      continue;
    }
    if (part === "..") {
      throw new Error(`Path traversal is not allowed: ${rawPath}`);
    }
    if (/[\u0000-\u001f\u007f]/.test(part)) {
      throw new Error(`Path contains control characters: ${rawPath}`);
    }
    clean.push(part);
  }

  if (clean.length === 0) {
    throw new Error(`Path resolves to empty: ${rawPath}`);
  }
  return clean.join("/");
}

export function isPathSafe(rawPath: string): boolean {
  try {
    normalizeProjectPath(rawPath);
    return true;
  } catch {
    return false;
  }
}

export function getParentPath(normalizedPath: string): string | null {
  const idx = normalizedPath.lastIndexOf("/");
  if (idx === -1) return null;
  return normalizedPath.slice(0, idx);
}

export function getBasename(normalizedPath: string): string {
  const idx = normalizedPath.lastIndexOf("/");
  return idx === -1 ? normalizedPath : normalizedPath.slice(idx + 1);
}
