import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { splitEmbed, packEmbeds, truncate } from "../src/embed.js";
import { validateEmbed, countEmbedChars } from "../src/validate.js";
import { LIMITS } from "../src/limits.js";

describe("truncate", () => {
  it("leaves short strings alone", () => {
    assert.equal(truncate("abc", 10), "abc");
  });

  it("cuts to the limit with an ellipsis", () => {
    assert.equal(truncate("abcdef", 5), "abcd…");
    assert.equal(truncate("abcdef", 5).length, 5);
  });
});

describe("splitEmbed", () => {
  it("returns a valid embed unchanged (as a copy)", () => {
    const embed = { title: "Hi", description: "Hello there." };
    const [out] = splitEmbed(embed);
    assert.deepEqual(out, embed);
    assert.notEqual(out, embed);
  });

  it("splits a long description across embeds, all valid", () => {
    const description = "Sentence one here. Sentence two here. ".repeat(200);
    const embed = { title: "Long post", description, color: 0x5865f2 };
    const parts = splitEmbed(embed);
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.equal(parts[0].title, "Long post");
    assert.equal(parts[1].title, `Long post (2/${parts.length})`);
    assert.equal(parts[0].color, 0x5865f2);
    assert.equal(parts[1].color, 0x5865f2);
    // The full text survives, sentence by sentence.
    const joined = parts.map((p) => p.description).join(" ");
    for (const sentence of ["Sentence one here.", "Sentence two here."]) {
      assert.ok(joined.includes(sentence));
    }
  });

  it("splits a long field value into numbered continuation fields", () => {
    const embed = {
      title: "Rules",
      fields: [{ name: "Rule 1", value: "Be kind. ".repeat(300) }],
    };
    const parts = splitEmbed(embed);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    const allFields = parts.flatMap((p) => p.fields ?? []);
    assert.ok(allFields.length > 1);
    assert.equal(allFields[0].name, "Rule 1");
    assert.equal(allFields[1].name, "Rule 1 (2)");
    assert.ok(allFields.every((f) => f.value.length <= LIMITS.FIELD_VALUE));
  });

  it("spreads more than 25 fields across embeds", () => {
    const fields = Array.from({ length: 30 }, (_, i) => ({ name: `Field ${i}`, value: "x" }));
    const parts = splitEmbed({ title: "Many", fields });
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.ok(parts.every((p) => (p.fields ?? []).length <= 25));
    assert.equal(parts.flatMap((p) => p.fields ?? []).length, 30);
  });

  it("keeps the total under 6,000 even when fields alone would exceed it", () => {
    const fields = Array.from({ length: 10 }, () => ({
      name: "N".repeat(200),
      value: "V".repeat(900),
    }));
    const parts = splitEmbed({ fields });
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.equal(parts.flatMap((p) => p.fields ?? []).length, 10);
  });

  it("truncates an over-long title instead of failing", () => {
    const [out] = splitEmbed({ title: "T".repeat(500), description: "ok" });
    assert.equal(out.title.length, LIMITS.TITLE);
    assert.ok(out.title.endsWith("…"));
    assert.deepEqual(validateEmbed(out), []);
  });

  it("moves the footer to the last embed", () => {
    const description = "Word. ".repeat(900);
    const parts = splitEmbed({ description, footer: { text: "The end" } });
    assert.ok(parts.length > 1);
    assert.equal(parts.at(-1).footer.text, "The end");
    assert.equal(parts[0].footer, undefined);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
  });

  it("gives the footer its own embed when the last embed is too full", () => {
    const description = "D".repeat(4096);
    const parts = splitEmbed({ description, footer: { text: "F".repeat(2048) } });
    assert.ok(parts.length > 1);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.equal(parts.at(-1).footer.text.length, 2048);
    assert.equal(parts.at(-1).description, undefined);
  });

  it("keeps code blocks intact inside a split description", () => {
    const block = "```js\nconst x = 1;\n```";
    const description = "Intro text. ".repeat(300) + block + " Outro text. ".repeat(300);
    const parts = splitEmbed({ description });
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.ok(parts.some((p) => (p.description ?? "").includes(block)));
  });

  it("handles an embed that is only over on the total", () => {
    const embed = {
      description: "D".repeat(4096),
      fields: [
        { name: "N".repeat(256), value: "V".repeat(1024) },
        { name: "M".repeat(256), value: "W".repeat(1024) },
      ],
    };
    // Every part is within its own limit; only the 6,656 total is over.
    assert.deepEqual(
      validateEmbed(embed).map((v) => v.field),
      ["total"],
    );
    const parts = splitEmbed(embed);
    assert.ok(parts.every((p) => validateEmbed(p).length === 0));
    assert.ok(parts.length >= 2);
  });

  it("respects --no-numbered (numbered: false)", () => {
    const parts = splitEmbed({ title: "T", description: "Word. ".repeat(900) }, { numbered: false });
    assert.ok(parts.length > 1);
    assert.equal(parts[1].title, undefined);
  });

  it("throws on a non-object", () => {
    assert.throws(() => splitEmbed("nope"), TypeError);
    assert.throws(() => splitEmbed(null), TypeError);
  });
});

describe("packEmbeds", () => {
  it("packs small embeds into one message", () => {
    const embeds = [{ title: "A" }, { title: "B" }, { title: "C" }];
    assert.deepEqual(packEmbeds(embeds), [embeds]);
  });

  it("starts a new message past 10 embeds", () => {
    const embeds = Array.from({ length: 12 }, (_, i) => ({ title: `E${i}` }));
    const messages = packEmbeds(embeds);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].length, 10);
    assert.equal(messages[1].length, 2);
  });

  it("starts a new message when the 6,000 total would break", () => {
    const embeds = [
      { description: "D".repeat(4000) },
      { description: "D".repeat(4000) },
      { description: "D".repeat(100) },
    ];
    const messages = packEmbeds(embeds);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].length, 1);
    assert.equal(messages[1].length, 2);
    for (const message of messages) {
      const total = message.reduce((sum, e) => sum + countEmbedChars(e), 0);
      assert.ok(total <= LIMITS.TOTAL_PER_MESSAGE);
    }
  });

  it("throws on a non-array", () => {
    assert.throws(() => packEmbeds({}), TypeError);
  });
});
