// Validation against Discord's embed limits.
//
// validateEmbed() never throws on a bad embed — it returns the list of
// problems, so a bot can log them, show them to the user, or hand the
// embed to splitEmbed() for fixing. Each violation names the field, the
// limit, and the actual size, because "too long" on its own is useless
// when you're staring at an embed with 25 fields.

import { LIMITS } from "./limits.js";

/**
 * Count the characters Discord counts toward the 6,000-per-message total:
 * title, description, every field name and value, footer text, and author
 * name. (Discord's own counting includes exactly these parts.)
 */
export function countEmbedChars(embed) {
  if (!embed || typeof embed !== "object") return 0;
  let total = 0;
  if (typeof embed.title === "string") total += embed.title.length;
  if (typeof embed.description === "string") total += embed.description.length;
  if (embed.footer && typeof embed.footer.text === "string") total += embed.footer.text.length;
  if (embed.author && typeof embed.author.name === "string") total += embed.author.name.length;
  if (Array.isArray(embed.fields)) {
    for (const field of embed.fields) {
      if (field && typeof field.name === "string") total += field.name.length;
      if (field && typeof field.value === "string") total += field.value.length;
    }
  }
  return total;
}

function checkLength(violations, field, value, limit) {
  if (typeof value !== "string") return;
  if (value.length > limit) {
    violations.push({
      field,
      limit,
      actual: value.length,
      message: `${field} is ${value.length} characters, over the limit of ${limit} by ${value.length - limit}.`,
    });
  }
}

/**
 * List every way `embed` breaks Discord's limits. Returns an array of
 * { field, limit, actual, message }. An empty array means the embed is
 * valid and Discord will accept it (limits-wise — it says nothing about
 * whether your URLs work or your colour is in range).
 */
export function validateEmbed(embed) {
  if (!embed || typeof embed !== "object" || Array.isArray(embed)) {
    return [
      {
        field: "embed",
        limit: 0,
        actual: 0,
        message: "Embed must be an object, got " + (Array.isArray(embed) ? "array" : typeof embed) + ".",
      },
    ];
  }

  const violations = [];
  checkLength(violations, "title", embed.title, LIMITS.TITLE);
  checkLength(violations, "description", embed.description, LIMITS.DESCRIPTION);
  checkLength(violations, "author.name", embed.author && embed.author.name, LIMITS.AUTHOR_NAME);
  checkLength(violations, "footer.text", embed.footer && embed.footer.text, LIMITS.FOOTER_TEXT);

  if (embed.fields !== undefined) {
    if (!Array.isArray(embed.fields)) {
      violations.push({
        field: "fields",
        limit: LIMITS.FIELDS_PER_EMBED,
        actual: 0,
        message: "fields must be an array.",
      });
    } else {
      if (embed.fields.length > LIMITS.FIELDS_PER_EMBED) {
        violations.push({
          field: "fields",
          limit: LIMITS.FIELDS_PER_EMBED,
          actual: embed.fields.length,
          message:
            `Embed has ${embed.fields.length} fields, over the limit of ${LIMITS.FIELDS_PER_EMBED}.`,
        });
      }
      embed.fields.forEach((field, i) => {
        if (!field || typeof field !== "object") {
          violations.push({
            field: `fields[${i}]`,
            limit: 0,
            actual: 0,
            message: `fields[${i}] must be an object.`,
          });
          return;
        }
        checkLength(violations, `fields[${i}].name`, field.name, LIMITS.FIELD_NAME);
        checkLength(violations, `fields[${i}].value`, field.value, LIMITS.FIELD_VALUE);
      });
    }
  }

  const total = countEmbedChars(embed);
  if (total > LIMITS.TOTAL_PER_MESSAGE) {
    violations.push({
      field: "total",
      limit: LIMITS.TOTAL_PER_MESSAGE,
      actual: total,
      message:
        `Embed totals ${total} characters, over the 6,000-character per-message limit by ${total - LIMITS.TOTAL_PER_MESSAGE}.`,
    });
  }

  return violations;
}

/** True when validateEmbed() finds nothing wrong. */
export function isValidEmbed(embed) {
  return validateEmbed(embed).length === 0;
}
