import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateEmbed, isValidEmbed, countEmbedChars } from "../src/validate.js";
import { LIMITS } from "../src/limits.js";

const validEmbed = {
  title: "Hello",
  description: "A short description.",
  color: 0x5865f2,
  fields: [{ name: "One", value: "1", inline: true }],
  footer: { text: "Footer" },
};

describe("countEmbedChars", () => {
  it("sums title, description, fields, footer and author", () => {
    assert.equal(countEmbedChars(validEmbed), 5 + 20 + 3 + 1 + 6);
  });

  it("returns 0 for null or a non-object", () => {
    assert.equal(countEmbedChars(null), 0);
    assert.equal(countEmbedChars("nope"), 0);
  });
});

describe("validateEmbed", () => {
  it("passes a valid embed", () => {
    assert.deepEqual(validateEmbed(validEmbed), []);
    assert.equal(isValidEmbed(validEmbed), true);
  });

  it("passes an empty embed", () => {
    assert.deepEqual(validateEmbed({}), []);
  });

  it("flags each over-long part with field, limit and actual", () => {
    const violations = validateEmbed({
      title: "T".repeat(300),
      description: "D".repeat(5000),
      fields: [{ name: "N".repeat(300), value: "V".repeat(2000) }],
      footer: { text: "F".repeat(3000) },
    });
    const fields = violations.map((v) => v.field);
    assert.ok(fields.includes("title"));
    assert.ok(fields.includes("description"));
    assert.ok(fields.includes("fields[0].name"));
    assert.ok(fields.includes("fields[0].value"));
    assert.ok(fields.includes("footer.text"));
    assert.ok(fields.includes("total"));
    const titleViolation = violations.find((v) => v.field === "title");
    assert.equal(titleViolation.limit, LIMITS.TITLE);
    assert.equal(titleViolation.actual, 300);
  });

  it("flags too many fields", () => {
    const fields = Array.from({ length: 26 }, (_, i) => ({ name: `F${i}`, value: "x" }));
    const violations = validateEmbed({ fields });
    assert.ok(violations.some((v) => v.field === "fields" && v.actual === 26));
  });

  it("flags a non-object embed", () => {
    const violations = validateEmbed("not an embed");
    assert.equal(violations.length, 1);
    assert.equal(violations[0].field, "embed");
  });

  it("flags fields that are not an array", () => {
    const violations = validateEmbed({ fields: "nope" });
    assert.ok(violations.some((v) => v.field === "fields"));
  });

  it("flags a non-object field", () => {
    const violations = validateEmbed({ fields: ["nope"] });
    assert.ok(violations.some((v) => v.field === "fields[0]"));
  });

  it("flags an embed over the 6,000 total even when every part is in range", () => {
    const fields = Array.from({ length: 6 }, () => ({
      name: "N".repeat(200),
      value: "V".repeat(900),
    }));
    const violations = validateEmbed({ description: "D".repeat(100), fields });
    assert.ok(violations.some((v) => v.field === "total"));
    assert.ok(!violations.some((v) => v.field.startsWith("fields[0]")));
  });

  it("accepts an embed exactly at every limit", () => {
    const embed = {
      title: "T".repeat(256),
      description: "D".repeat(4096),
      author: { name: "A".repeat(256) },
      footer: { text: "F".repeat(2048) },
    };
    // Total is 256+4096+256+2048 = 6656, over 6000 — so this is NOT valid
    // as a whole, even though every part is at its own limit. That is the
    // point: per-part limits and the total limit are separate checks.
    const violations = validateEmbed(embed);
    assert.deepEqual(
      violations.map((v) => v.field),
      ["total"],
    );
  });
});
