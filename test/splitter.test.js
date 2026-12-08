import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { splitText, splitPlainText, segmentize, splitCodeBlock } from "../src/splitter.js";

describe("splitPlainText", () => {
  it("returns short text untouched", () => {
    assert.deepEqual(splitPlainText("hello world", 100), ["hello world"]);
  });

  it("returns an empty string as a single empty chunk", () => {
    assert.deepEqual(splitPlainText("", 100), [""]);
  });

  it("prefers paragraph breaks", () => {
    const text = "First paragraph here.\n\nSecond paragraph here.";
    assert.deepEqual(splitPlainText(text, 25), ["First paragraph here.", "Second paragraph here."]);
  });

  it("prefers sentence ends over word boundaries", () => {
    const text = "Alpha beta gamma. Delta epsilon zeta. Eta theta iota.";
    const chunks = splitPlainText(text, 30);
    assert.ok(chunks.every((c) => c.length <= 30));
    assert.deepEqual(chunks, ["Alpha beta gamma.", "Delta epsilon zeta.", "Eta theta iota."]);
  });

  it("hard-cuts a single word longer than the limit", () => {
    const word = "a".repeat(50);
    assert.deepEqual(splitPlainText(word, 20), ["a".repeat(20), "a".repeat(20), "a".repeat(10)]);
  });

  it("never returns empty chunks for whitespace-heavy input", () => {
    const chunks = splitPlainText("   word   ".repeat(10), 12);
    assert.ok(chunks.every((c) => c.length > 0 && c.length <= 12));
  });

  it("rejects a non-string", () => {
    assert.throws(() => splitPlainText(42, 10), TypeError);
  });

  it("rejects a bad limit", () => {
    assert.throws(() => splitPlainText("x", 0), RangeError);
    assert.throws(() => splitPlainText("x", 2.5), RangeError);
  });
});

describe("segmentize", () => {
  it("separates fenced blocks from prose", () => {
    const text = "intro\n```js\nconst x = 1;\n```\noutro";
    const segments = segmentize(text);
    assert.equal(segments.length, 3);
    assert.equal(segments[0].type, "text");
    assert.equal(segments[1].type, "code");
    assert.equal(segments[1].lang, "js");
    assert.equal(segments[2].type, "text");
  });

  it("treats an unclosed fence as plain text", () => {
    const segments = segmentize("hello\n```js\nconst x = 1;");
    assert.equal(segments.length, 1);
    assert.equal(segments[0].type, "text");
  });

  it("handles a fence with no language tag", () => {
    const segments = segmentize("```\ncode\n```");
    assert.equal(segments[0].type, "code");
    assert.equal(segments[0].lang, "");
  });
});

describe("splitCodeBlock", () => {
  it("keeps a fitting block whole", () => {
    const block = "```js\nconst x = 1;\n```";
    assert.deepEqual(splitCodeBlock(block, 100), [block]);
  });

  it("re-fences every chunk of an over-long block", () => {
    const body = Array.from({ length: 20 }, (_, i) => `line ${i} of code here`).join("\n");
    const block = "```js\n" + body + "\n```";
    const chunks = splitCodeBlock(block, 60);
    assert.ok(chunks.length > 1);
    for (const chunk of chunks) {
      assert.ok(chunk.startsWith("```js\n"), chunk);
      assert.ok(chunk.endsWith("\n```"), chunk);
      assert.ok(chunk.length <= 60, `${chunk.length} > 60`);
    }
    // No code line is lost.
    const rejoined = chunks.map((c) => c.split("\n").slice(1, -1).join("\n")).join("\n");
    assert.equal(rejoined, body);
  });

  it("hard-cuts a single over-long code line", () => {
    const block = "```\n" + "x".repeat(100) + "\n```";
    const chunks = splitCodeBlock(block, 30);
    assert.ok(chunks.every((c) => c.length <= 30));
    assert.equal(chunks.join("").replace(/```/g, "").replace(/\n/g, ""), "x".repeat(100));
  });
});

describe("splitText", () => {
  it("returns short text as one chunk", () => {
    assert.deepEqual(splitText("short", 4096), ["short"]);
  });

  it("keeps a fitting code block whole even when the text around it splits", () => {
    const block = "```js\nconst answer = 42;\n```";
    const text = "A".repeat(40) + " " + block + " " + "B".repeat(40);
    const chunks = splitText(text, 60);
    assert.ok(chunks.some((c) => c === block), JSON.stringify(chunks));
  });

  it("splits an over-long code block with fences intact", () => {
    const lines = Array.from({ length: 10 }, (_, i) => `console.log(${i});`).join("\n");
    const text = "```js\n" + lines + "\n```";
    const chunks = splitText(text, 50);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every((c) => c.startsWith("```js") && c.endsWith("```")));
    assert.ok(chunks.every((c) => c.length <= 50));
  });

  it("works without code-block handling when asked", () => {
    const text = "word ".repeat(30);
    const chunks = splitText(text, 20, { keepCodeBlocks: false });
    assert.ok(chunks.every((c) => c.length <= 20));
  });

  it("rejects bad input", () => {
    assert.throws(() => splitText(null), TypeError);
    assert.throws(() => splitText("x", -5), RangeError);
  });
});
