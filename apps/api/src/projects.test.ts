import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { zipSync } from "fflate";
import { StubAiProviderAdapter } from "./adapters/ai.js";
import { DevAuthVerifier } from "./adapters/auth.js";
import { MemoryQueueAdapter } from "./adapters/queue.js";
import { MemoryStorageAdapter } from "./adapters/storage.js";
import { loadEnv } from "./env.js";
import { MemoryAiRepository } from "./repositories/ai-repository.js";
import { MemoryCompileJobRepository } from "./repositories/compile-repository.js";
import { MemoryProjectRepository } from "./repositories/project-repository.js";
import { MemoryUserRepository } from "./repositories/user-repository.js";
import { buildServer } from "./server.js";
import { AiRateLimiter } from "./services/ai-rate-limiter.js";
import { CompileService } from "./services/compile-service.js";
import { inspectAndExtractZip } from "./services/zip-service.js";

/** Crafts a minimal valid ZIP buffer with explicit Unix external attributes (e.g. symlink). */
function buildRawZipWithSymlink(entryName: string): Buffer {
  const nameBuf = Buffer.from(entryName, "utf8");
  const dataBuf = Buffer.from("/etc/passwd", "utf8");
  const lfh = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 6);
  lfh.writeUInt16LE(0, 8);
  lfh.writeUInt32LE(dataBuf.length, 18);
  lfh.writeUInt32LE(dataBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lfh, 30);
  dataBuf.copy(lfh, 30 + nameBuf.length);

  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE(0x0314, 4); // Unix creator
  cdh.writeUInt16LE(20, 6);
  cdh.writeUInt32LE(dataBuf.length, 20);
  cdh.writeUInt32LE(dataBuf.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  // Unix symlink mode: 0o120777 shifted into high 16 bits
  cdh.writeUInt32LE((0o120777 << 16) >>> 0, 38);
  cdh.writeUInt32LE(0, 42);
  nameBuf.copy(cdh, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdh.length, 12);
  eocd.writeUInt32LE(lfh.length, 16);

  return Buffer.concat([lfh, cdh, eocd]);
}

describe("Phase 2: Projects, Files, Conflict-Safe Autosave, IDOR & ZIP I/O", () => {
  let app: FastifyInstance;
  const alice = { authorization: "Bearer dev:alice" };
  const bob = { authorization: "Bearer dev:bob" };

  before(async () => {
    const env = loadEnv({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      AUTH_MODE: "dev",
      STORAGE_MODE: "memory",
      QUEUE_MODE: "memory",
      AI_MODE: "stub",
    });

    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
    });

    app = await buildServer({
      env,
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: new StubAiProviderAdapter(),
      aiRepo: new MemoryAiRepository(),
      aiRateLimiter: new AiRateLimiter(20),
      database: null,
      users: new MemoryUserRepository(),
      projects,
      compileJobs,
      compile,
    });
  });

  after(async () => {
    await app.close();
  });

  it("creates project with starter main.tex and blocks cross-user IDOR access", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/v1/projects",
      headers: alice,
      payload: { name: "Thesis Draft" },
    });
    assert.equal(createRes.statusCode, 201);
    const { project } = createRes.json<{
      project: { id: string; mainNodeId: string };
    }>();
    assert.ok(project.mainNodeId);

    // Bob cannot read, modify, delete, or export Alice's project
    assert.equal(
      (
        await app.inject({
          method: "GET",
          url: `/v1/projects/${project.id}`,
          headers: bob,
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await app.inject({
          method: "PATCH",
          url: `/v1/projects/${project.id}`,
          headers: bob,
          payload: { name: "Hacked" },
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await app.inject({
          method: "DELETE",
          url: `/v1/projects/${project.id}`,
          headers: bob,
        })
      ).statusCode,
      404,
    );
    assert.equal(
      (
        await app.inject({
          method: "GET",
          url: `/v1/projects/${project.id}/export-zip`,
          headers: bob,
        })
      ).statusCode,
      404,
    );
  });

  it("enforces conflict-safe autosave (409 on stale version, force overwrite works)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/v1/projects",
      headers: alice,
      payload: { name: "Conflict Test" },
    });
    const { project } = createRes.json<{
      project: { id: string; mainNodeId: string };
    }>();

    // First save succeeds (v1 -> v2)
    const save1 = await app.inject({
      method: "PUT",
      url: `/v1/projects/${project.id}/nodes/${project.mainNodeId}/content`,
      headers: alice,
      payload: { content: "Version 2 text", expectedVersion: 1 },
    });
    assert.equal(save1.statusCode, 200);
    assert.equal(save1.json<{ node: { version: number } }>().node.version, 2);

    // Stale save with expectedVersion: 1 returns 409 Conflict with server content
    const stale = await app.inject({
      method: "PUT",
      url: `/v1/projects/${project.id}/nodes/${project.mainNodeId}/content`,
      headers: alice,
      payload: { content: "My stale edit", expectedVersion: 1 },
    });
    assert.equal(stale.statusCode, 409);
    const conflict = stale.json<{
      error: string;
      currentVersion: number;
      currentContent: string;
    }>();
    assert.equal(conflict.error, "version_conflict");
    assert.equal(conflict.currentVersion, 2);
    assert.equal(conflict.currentContent, "Version 2 text");

    // Force overwrite resolves conflict cleanly (v2 -> v3)
    const forced = await app.inject({
      method: "PUT",
      url: `/v1/projects/${project.id}/nodes/${project.mainNodeId}/content`,
      headers: alice,
      payload: { content: "Kept mine", expectedVersion: 1, force: true },
    });
    assert.equal(forced.statusCode, 200);
    assert.equal(forced.json<{ node: { version: number } }>().node.version, 3);
  });

  it("renames folders and moves descendant paths atomically", async () => {
    const { project } = (
      await app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: alice,
        payload: { name: "Move Test", includeStarter: false },
      })
    ).json<{ project: { id: string } }>();

    const folder = (
      await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/nodes`,
        headers: alice,
        payload: { path: "chapters", kind: "folder" },
      })
    ).json<{ node: { id: string } }>().node;

    await app.inject({
      method: "POST",
      url: `/v1/projects/${project.id}/nodes`,
      headers: alice,
      payload: {
        path: "chapters/intro.tex",
        kind: "file",
        content: "\\section{Intro}",
      },
    });

    const renameRes = await app.inject({
      method: "PATCH",
      url: `/v1/projects/${project.id}/nodes/${folder.id}`,
      headers: alice,
      payload: { newPath: "sections" },
    });
    assert.equal(renameRes.statusCode, 200);

    const detail = (
      await app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}`,
        headers: alice,
      })
    ).json<{ nodes: Array<{ path: string }> }>();

    const paths = detail.nodes.map((n) => n.path).sort();
    assert.deepEqual(paths, ["sections", "sections/intro.tex"]);
  });

  it("soft-deletes projects and hides them from listing", async () => {
    const { project } = (
      await app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: alice,
        payload: { name: "Temp Project" },
      })
    ).json<{ project: { id: string } }>();

    const del = await app.inject({
      method: "DELETE",
      url: `/v1/projects/${project.id}`,
      headers: alice,
    });
    assert.equal(del.statusCode, 204);

    assert.equal(
      (
        await app.inject({
          method: "GET",
          url: `/v1/projects/${project.id}`,
          headers: alice,
        })
      ).statusCode,
      404,
    );
  });

  it("round-trips ZIP export and import preserving tree and main.tex", async () => {
    const { project } = (
      await app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: alice,
        payload: { name: "Export Source" },
      })
    ).json<{ project: { id: string } }>();

    await app.inject({
      method: "POST",
      url: `/v1/projects/${project.id}/nodes`,
      headers: alice,
      payload: { path: "refs.bib", kind: "file", content: "@article{a, title={T}}" },
    });

    const exportRes = await app.inject({
      method: "GET",
      url: `/v1/projects/${project.id}/export-zip`,
      headers: alice,
    });
    assert.equal(exportRes.statusCode, 200);
    assert.equal(exportRes.headers["content-type"], "application/zip");

    const importRes = await app.inject({
      method: "POST",
      url: "/v1/projects/import-zip?name=Imported+Paper",
      headers: { ...alice, "content-type": "application/zip" },
      payload: exportRes.rawPayload,
    });
    assert.equal(importRes.statusCode, 201);
    const imported = importRes.json<{
      project: { id: string; mainNodeId: string };
      mainFilePath: string;
    }>();
    assert.equal(imported.mainFilePath, "main.tex");
    assert.ok(imported.project.mainNodeId);

    const detail = (
      await app.inject({
        method: "GET",
        url: `/v1/projects/${imported.project.id}`,
        headers: alice,
      })
    ).json<{ nodes: Array<{ path: string }> }>();
    assert.deepEqual(
      detail.nodes.map((n) => n.path).sort(),
      ["main.tex", "refs.bib"],
    );
  });

  it("rejects malicious ZIPs: zip-slip, absolute paths, and symlinks", () => {
    const traversalZip = Buffer.from(
      zipSync({ "../evil.tex": Buffer.from("boom") }),
    );
    assert.throws(() => inspectAndExtractZip(traversalZip), /traversal/i);

    const absZip = Buffer.from(
      zipSync({ "/etc/passwd": Buffer.from("root") }),
    );
    assert.throws(() => inspectAndExtractZip(absZip), /absolute/i);

    const symlinkZip = buildRawZipWithSymlink("leak.tex");
    assert.throws(() => inspectAndExtractZip(symlinkZip), /symbolic link/i);
  });

  it("rejects zip bombs exceeding uncompressed size limit", () => {
    const big = Buffer.alloc(2 * 1024 * 1024, "A");
    const bomb = Buffer.from(zipSync({ "bomb.tex": big }, { level: 9 }));
    assert.throws(
      () =>
        inspectAndExtractZip(bomb, {
          maxZipUploadBytes: 5 * 1024 * 1024,
          maxZipUncompressedBytes: 512 * 1024,
          maxProjectEntries: 100,
          maxZipCompressionRatio: 10,
          maxTextFileBytes: 5 * 1024 * 1024,
          maxBinaryAssetBytes: 5 * 1024 * 1024,
        }),
      /exceeds/i,
    );
  });

  it("supports project-wide search and version-checked replace", async () => {
    const { project } = (
      await app.inject({
        method: "POST",
        url: "/v1/projects",
        headers: alice,
        payload: { name: "Search Test" },
      })
    ).json<{ project: { id: string; mainNodeId: string } }>();

    const ch1 = (
      await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/nodes`,
        headers: alice,
        payload: { path: "ch1.tex", kind: "file", content: "Hello Foo and foo." },
      })
    ).json<{ node: { id: string } }>().node;

    const searchRes = await app.inject({
      method: "GET",
      url: `/v1/projects/${project.id}/search?q=foo`,
      headers: alice,
    });
    assert.equal(searchRes.statusCode, 200);
    const matches = searchRes.json<{ matches: Array<{ path: string; column: number }> }>().matches;
    assert.equal(matches.length, 2);
    assert.equal(matches[0]?.path, "ch1.tex");

    // Stale nodeVersion triggers conflict instead of overwriting silently
    const conflictedRes = await app.inject({
      method: "POST",
      url: `/v1/projects/${project.id}/replace`,
      headers: alice,
      payload: {
        query: "foo",
        replacement: "bar",
        nodeVersions: { [ch1.id]: 99 },
      },
    });
    assert.equal(conflictedRes.statusCode, 200);
    assert.equal(conflictedRes.json<{ conflicted: unknown[] }>().conflicted.length, 1);

    // Current version replaces cleanly
    const replaceRes = await app.inject({
      method: "POST",
      url: `/v1/projects/${project.id}/replace`,
      headers: alice,
      payload: { query: "foo", replacement: "bar", caseSensitive: true },
    });
    assert.equal(replaceRes.statusCode, 200);
    assert.equal(
      replaceRes.json<{ updated: Array<{ replacements: number }> }>().updated[0]?.replacements,
      1,
    );
  });
});
