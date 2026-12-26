import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { zipSync } from "fflate";
import { buildTectonicArgs, extractSnapshotSafely } from "./compiler.js";

describe("buildTectonicArgs", () => {
  it("enforces offline cached bundle and untrusted flags", () => {
    const args = buildTectonicArgs("paper/main.tex", "/tmp/out");
    assert.ok(args.includes("--only-cached"));
    assert.ok(args.includes("--untrusted"));
    assert.ok(args.includes("--keep-logs"));
    assert.ok(args.includes("paper/main.tex"));
  });

  it("rejects path traversal in mainFilePath", () => {
    assert.throws(() => buildTectonicArgs("../escape.tex", "/tmp/out"));
  });
});

describe("extractSnapshotSafely", () => {
  it("extracts valid project files into ephemeral dir", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lextera-snap-test-"));
    try {
      const zip = Buffer.from(
        zipSync({
          "main.tex": Buffer.from("\\documentclass{article}"),
          "sections/intro.tex": Buffer.from("\\section{Intro}"),
        }),
      );
      const written = await extractSnapshotSafely(zip, dir);
      assert.deepEqual(written.sort(), ["main.tex", "sections/intro.tex"]);
      assert.equal(
        await readFile(path.join(dir, "main.tex"), "utf8"),
        "\\documentclass{article}",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("rejects path traversal inside snapshots", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lextera-snap-evil-"));
    try {
      const evil = Buffer.from(zipSync({ "../escape.tex": Buffer.from("no") }));
      await assert.rejects(() => extractSnapshotSafely(evil, dir), /traversal/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
