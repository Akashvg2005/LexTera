import {
  DEFAULT_LIMITS,
  getParentPath,
  inferContentType,
  normalizeProjectPath,
} from "@lextera/shared";
import { unzipSync, zipSync, type Zippable } from "fflate";
import { HttpDomainError } from "../repositories/project-repository.js";

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;
const UNIX_FILE_TYPE_MASK = 0o170000;
const UNIX_SYMLINK_MODE = 0o120000;

export interface ParsedZipEntry {
  path: string;
  kind: "file" | "folder";
  contentType: "text" | "binary" | null;
  data: Buffer;
}

export interface HardenedZipResult {
  entries: ParsedZipEntry[];
  mainFilePath: string | null;
  totalBytes: number;
}

export interface ZipLimits {
  maxZipUploadBytes: number;
  maxZipUncompressedBytes: number;
  maxProjectEntries: number;
  maxZipCompressionRatio: number;
  maxTextFileBytes: number;
  maxBinaryAssetBytes: number;
}

const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxZipUploadBytes: DEFAULT_LIMITS.maxZipUploadBytes,
  maxZipUncompressedBytes: DEFAULT_LIMITS.maxZipUncompressedBytes,
  maxProjectEntries: DEFAULT_LIMITS.maxProjectEntries,
  maxZipCompressionRatio: DEFAULT_LIMITS.maxZipCompressionRatio,
  maxTextFileBytes: DEFAULT_LIMITS.maxTextFileBytes,
  maxBinaryAssetBytes: DEFAULT_LIMITS.maxBinaryAssetBytes,
};

/**
 * Inspects the ZIP Central Directory BEFORE decompression to reject symlinks,
 * path traversal, absolute paths, drive letters, excessive entry counts, and
 * zip bombs (PRD §10: uploaded projects are untrusted input).
 */
export function inspectAndExtractZip(
  zipBuffer: Buffer,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): HardenedZipResult {
  if (zipBuffer.byteLength === 0) {
    throw new HttpDomainError(400, "invalid_zip", "ZIP archive is empty.");
  }
  if (zipBuffer.byteLength > limits.maxZipUploadBytes) {
    throw new HttpDomainError(
      413,
      "zip_too_large",
      `ZIP archive exceeds maximum size of ${limits.maxZipUploadBytes} bytes.`,
    );
  }

  const cdEntries = scanCentralDirectory(zipBuffer, limits);
  let declaredTotal = 0;

  for (const cd of cdEntries) {
    if (cd.isSymlink) {
      throw new HttpDomainError(
        400,
        "unsafe_zip",
        `Symbolic links are not permitted in ZIP imports: ${cd.rawName}`,
      );
    }

    // Validate path safety before decompressing.
    if (cd.rawName !== "/" && !cd.isDirectory) {
      try {
        normalizeProjectPath(cd.rawName);
      } catch (err) {
        throw new HttpDomainError(
          400,
          "unsafe_zip_path",
          err instanceof Error ? err.message : `Unsafe path: ${cd.rawName}`,
        );
      }
    } else if (cd.isDirectory && cd.rawName !== "./") {
      const stripped = cd.rawName.replace(/\/+$/, "");
      if (stripped) {
        try {
          normalizeProjectPath(stripped);
        } catch (err) {
          throw new HttpDomainError(
            400,
            "unsafe_zip_path",
            err instanceof Error ? err.message : `Unsafe path: ${cd.rawName}`,
          );
        }
      }
    }

    declaredTotal += cd.uncompressedSize;
    if (declaredTotal > limits.maxZipUncompressedBytes) {
      throw new HttpDomainError(
        413,
        "zip_bomb_detected",
        "ZIP uncompressed size exceeds allowed limit.",
      );
    }
    if (
      cd.compressedSize > 0 &&
      cd.uncompressedSize / cd.compressedSize > limits.maxZipCompressionRatio &&
      cd.uncompressedSize > 64 * 1024
    ) {
      throw new HttpDomainError(
        413,
        "zip_bomb_detected",
        `ZIP entry '${cd.rawName}' exceeds maximum compression ratio.`,
      );
    }
  }

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(new Uint8Array(zipBuffer), {
      filter(file) {
        if (file.originalSize > limits.maxBinaryAssetBytes) {
          throw new HttpDomainError(
            413,
            "file_too_large",
            `ZIP entry '${file.name}' exceeds max file size.`,
          );
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof HttpDomainError) throw err;
    throw new HttpDomainError(
      400,
      "invalid_zip",
      err instanceof Error ? err.message : "Failed to extract ZIP archive.",
    );
  }

  const folders = new Set<string>();
  const filesByPath = new Map<string, ParsedZipEntry>();
  let actualTotalBytes = 0;

  for (const [rawName, rawBytes] of Object.entries(extracted)) {
    // Ignore macOS metadata junk.
    if (rawName.startsWith("__MACOSX/") || rawName.endsWith("/.DS_Store")) {
      continue;
    }

    const isDir = rawName.endsWith("/");
    const trimmed = isDir ? rawName.replace(/\/+$/, "") : rawName;
    if (!trimmed || trimmed === ".") continue;

    let normalized: string;
    try {
      normalized = normalizeProjectPath(trimmed);
    } catch (err) {
      throw new HttpDomainError(
        400,
        "unsafe_zip_path",
        err instanceof Error ? err.message : `Unsafe path: ${rawName}`,
      );
    }

    if (isDir) {
      addFolderAncestors(folders, normalized);
      continue;
    }

    actualTotalBytes += rawBytes.byteLength;
    if (actualTotalBytes > limits.maxZipUncompressedBytes) {
      throw new HttpDomainError(
        413,
        "zip_bomb_detected",
        "Extracted ZIP contents exceed maximum allowed size.",
      );
    }

    const contentType = inferContentType(normalized);
    const maxSingle =
      contentType === "text"
        ? limits.maxTextFileBytes
        : limits.maxBinaryAssetBytes;
    if (rawBytes.byteLength > maxSingle) {
      throw new HttpDomainError(
        413,
        "file_too_large",
        `File '${normalized}' exceeds maximum allowed size.`,
      );
    }

    const parent = getParentPath(normalized);
    if (parent) addFolderAncestors(folders, parent);

    filesByPath.set(normalized, {
      path: normalized,
      kind: "file",
      contentType,
      data: Buffer.from(rawBytes),
    });
  }

  const totalEntries = folders.size + filesByPath.size;
  if (totalEntries > limits.maxProjectEntries) {
    throw new HttpDomainError(
      400,
      "limit_exceeded",
      `ZIP contains ${totalEntries} entries (max ${limits.maxProjectEntries}).`,
    );
  }

  const entries: ParsedZipEntry[] = [
    ...[...folders].sort().map((folderPath) => ({
      path: folderPath,
      kind: "folder" as const,
      contentType: null,
      data: Buffer.alloc(0),
    })),
    ...[...filesByPath.values()].sort((a, b) => a.path.localeCompare(b.path)),
  ];

  return {
    entries,
    mainFilePath: detectMainTexFile(entries),
    totalBytes: actualTotalBytes,
  };
}

/** Creates a standard POSIX ZIP buffer from project entries. */
export function buildProjectZip(
  entries: Array<{ path: string; kind: "file" | "folder"; data: Buffer }>,
): Buffer {
  const payload: Zippable = {};
  for (const entry of entries) {
    if (entry.kind === "folder") continue;
    payload[entry.path] = new Uint8Array(entry.data);
  }
  const zipped = zipSync(payload, { level: 6 });
  return Buffer.from(zipped);
}

function addFolderAncestors(target: Set<string>, folderPath: string) {
  const parts = folderPath.split("/");
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    target.add(acc);
  }
}

function detectMainTexFile(entries: ParsedZipEntry[]): string | null {
  const texFiles = entries.filter(
    (e) =>
      e.kind === "file" &&
      e.contentType === "text" &&
      e.path.toLowerCase().endsWith(".tex"),
  );
  if (texFiles.length === 0) return null;

  const rootMain = texFiles.find((e) => e.path.toLowerCase() === "main.tex");
  if (rootMain) return rootMain.path;

  const withDocClass = texFiles.find((e) =>
    e.data.toString("utf8").includes("\\documentclass"),
  );
  if (withDocClass) return withDocClass.path;

  return texFiles[0]?.path ?? null;
}

interface CentralDirEntry {
  rawName: string;
  compressedSize: number;
  uncompressedSize: number;
  isSymlink: boolean;
  isDirectory: boolean;
}

function scanCentralDirectory(
  buf: Buffer,
  limits: ZipLimits,
): CentralDirEntry[] {
  const minEocdOffset = Math.max(0, buf.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = buf.byteLength - 22; i >= minEocdOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new HttpDomainError(
      400,
      "invalid_zip",
      "Invalid ZIP archive: missing end of central directory record.",
    );
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntries > limits.maxProjectEntries * 2) {
    // Allow brief slack for __MACOSX entries, still reject massive entry bombs.
    throw new HttpDomainError(
      400,
      "limit_exceeded",
      `ZIP contains too many entries (${totalEntries}).`,
    );
  }

  let offset = buf.readUInt32LE(eocdOffset + 16);
  const result: CentralDirEntry[] = [];

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buf.byteLength || buf.readUInt32LE(offset) !== CDH_SIG) {
      throw new HttpDomainError(
        400,
        "invalid_zip",
        "Corrupt ZIP central directory header.",
      );
    }

    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const fileNameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const externalAttrs = buf.readUInt32LE(offset + 38);

    const nameEnd = offset + 46 + fileNameLen;
    if (nameEnd > buf.byteLength) {
      throw new HttpDomainError(400, "invalid_zip", "Truncated ZIP filename.");
    }

    const rawName = buf.subarray(offset + 46, nameEnd).toString("utf8");
    const unixMode = (externalAttrs >>> 16) & UNIX_FILE_TYPE_MASK;
    const isSymlink = unixMode === UNIX_SYMLINK_MODE;
    const isDirectory = rawName.endsWith("/");

    result.push({
      rawName,
      compressedSize,
      uncompressedSize,
      isSymlink,
      isDirectory,
    });

    offset = nameEnd + extraLen + commentLen;
  }

  return result;
}
