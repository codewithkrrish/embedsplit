import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = new URL("../src/cli.js", import.meta.url).pathname;

function run(args, input) {
  return spawnSync(process.execPath, [CLI, ...args], {
    input,
    encoding: "utf8",
  });
}

describe("CLI", () => {
  it("splits stdin text into chunks under the default limit", () => {
    const text = "Hello world. ".repeat(500);
    const result = run([], text);
    assert.equal(result.status, 0, result.stderr);
    const chunks = JSON.parse(result.stdout);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 4096));
  });

  it("splits --text with a custom --limit", () => {
    const result = run(["--text", "one two three four five six", "--limit", "10"]);
    assert.equal(result.status, 0, result.stderr);
    const chunks = JSON.parse(result.stdout);
    assert.ok(chunks.every((c) => c.length <= 10));
    assert.equal(chunks.join(" "), "one two three four five six");
  });

  it("--field uses the 1,024 field-value limit", () => {
    const result = run(["--text", "word ".repeat(300), "--field"]);
    assert.equal(result.status, 0, result.stderr);
    const chunks = JSON.parse(result.stdout);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.length <= 1024));
  });

  it("splits an embed JSON from stdin", () => {
    const embed = { title: "Big", description: "Long. ".repeat(1000) };
    const result = run(["--embed"], JSON.stringify(embed));
    assert.equal(result.status, 0, result.stderr);
    const parts = JSON.parse(result.stdout);
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => (p.description ?? "").length <= 4096));
    assert.equal(parts[0].title, "Big");
  });

  it("--validate reports violations and exits 1", () => {
    const embed = { title: "T".repeat(300) };
    const result = run(["--embed", "--validate"], JSON.stringify(embed));
    assert.equal(result.status, 1);
    const violations = JSON.parse(result.stdout);
    assert.equal(violations[0].field, "title");
    assert.equal(violations[0].actual, 300);
  });

  it("--validate exits 0 for a valid embed", () => {
    const result = run(["--embed", "--validate"], JSON.stringify({ title: "Fine" }));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), []);
  });

  it("reads an embed from a file", () => {
    const path = join(tmpdir(), "embedsplit-test-embed.json");
    writeFileSync(path, JSON.stringify({ description: "D".repeat(5000) }));
    try {
      const result = run(["--embed", path]);
      assert.equal(result.status, 0, result.stderr);
      const parts = JSON.parse(result.stdout);
      assert.equal(parts.length, 2);
    } finally {
      unlinkSync(path);
    }
  });

  it("errors clearly on invalid JSON with --embed", () => {
    const result = run(["--embed"], "{not json");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not valid JSON/);
    assert.equal(result.stdout, "");
  });

  it("errors clearly on a missing file", () => {
    const result = run(["--embed", "/definitely/not/here.json"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /could not read/);
  });

  it("errors clearly on an unknown option", () => {
    const result = run(["--wat"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unknown option/);
  });

  it("errors clearly on a bad --limit", () => {
    const result = run(["--text", "hi", "--limit", "abc"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--limit needs/);
  });

  it("--help and --version work", () => {
    assert.equal(run(["--help"]).status, 0);
    assert.match(run(["--help"]).stdout, /Usage:/);
    assert.match(run(["--version"]).stdout, /embedsplit 1\.0\.0/);
  });
});
