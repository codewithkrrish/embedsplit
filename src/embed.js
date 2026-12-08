// Splitting whole embeds.
//
// splitEmbed() takes one embed that breaks Discord's limits and returns an
// array of embeds that don't. The rules I settled on:
//
// - Title, author, thumbnail, image and timestamp stay on the first embed.
// - The footer moves to the last embed (or gets an embed of its own if the
//   last one is too full to hold it — an embed with only a footer is valid).
// - A long description is split with splitText(), one part per embed.
// - A long field value is split into several fields with the same name;
//   continuation fields get " (2)", " (3)" and so on after the name.
// - Fields are packed into each embed until it hits 25 fields or 6,000
//   characters, then a new embed starts.
// - Continuation embeds get "Title (2/3)" style titles when the original
//   had a title, so readers can tell the pieces belong together.
// - Titles, author names and footers that are too long on their own can't
//   be split across embeds, so they are shortened with an ellipsis. That
//   loses a few characters by design; the alternative is an embed Discord
//   rejects outright.
//
// Packing is deliberately conservative: room for each continuation title is
// reserved while packing, so adding the title afterwards can never push an
// embed back over the limit.

import { LIMITS, ELLIPSIS } from "./limits.js";
import { splitText } from "./splitter.js";
import { countEmbedChars, isValidEmbed } from "./validate.js";

/** Shorten `value` to `limit` characters, keeping an ellipsis so the cut is visible. */
export function truncate(value, limit) {
  if (value.length <= limit) return value;
  return value.slice(0, limit - 1) + ELLIPSIS;
}

/** Deep-copy an embed so callers can mutate the result freely. */
function cloneEmbed(embed) {
  return structuredClone(embed);
}

/** Name for the nth continuation of a split field, kept within the limit. */
function continuationFieldName(name, part, numbered) {
  if (!numbered) return name;
  const suffix = ` (${part})`;
  if (name.length + suffix.length <= LIMITS.FIELD_NAME) return name + suffix;
  return name.slice(0, LIMITS.FIELD_NAME - suffix.length) + suffix;
}

export function splitEmbed(embed, options = {}) {
  if (!embed || typeof embed !== "object" || Array.isArray(embed)) {
    throw new TypeError("splitEmbed expects an embed object");
  }
  const { numbered = true } = options;

  // Already fine — hand back a copy and stay out of the way.
  if (isValidEmbed(embed)) return [cloneEmbed(embed)];

  const title =
    typeof embed.title === "string" ? truncate(embed.title, LIMITS.TITLE) : undefined;
  const author =
    embed.author && typeof embed.author.name === "string"
      ? { ...embed.author, name: truncate(embed.author.name, LIMITS.AUTHOR_NAME) }
      : embed.author;
  const footer =
    embed.footer && typeof embed.footer.text === "string"
      ? { ...embed.footer, text: truncate(embed.footer.text, LIMITS.FOOTER_TEXT) }
      : embed.footer;

  // Description parts, one per embed.
  const descriptionParts =
    typeof embed.description === "string" && embed.description.length > 0
      ? splitText(embed.description, LIMITS.DESCRIPTION)
      : [];

  // Field pieces: long values become several fields.
  const fieldPieces = [];
  for (const field of Array.isArray(embed.fields) ? embed.fields : []) {
    if (!field || typeof field !== "object") continue;
    const name =
      typeof field.name === "string" ? truncate(field.name, LIMITS.FIELD_NAME) : "";
    // Discord rejects empty field values outright, so an empty one becomes
    // a zero-width space — the usual workaround bots already use.
    const rawValue = typeof field.value === "string" ? field.value : "";
    const value = rawValue.length === 0 ? "\u200b" : rawValue;
    const parts = splitText(value, LIMITS.FIELD_VALUE);
    parts.forEach((part, i) => {
      fieldPieces.push({
        name: i === 0 ? name : continuationFieldName(name, i + 1, numbered),
        value: part,
        inline: field.inline,
      });
    });
  }

  // Nothing splittable — the header/footer truncation above already fixed it.
  if (descriptionParts.length === 0 && fieldPieces.length === 0) {
    const single = {};
    if (embed.color !== undefined) single.color = embed.color;
    if (title) single.title = title;
    if (embed.url) single.url = embed.url;
    if (author) single.author = author;
    if (embed.thumbnail) single.thumbnail = embed.thumbnail;
    if (embed.image) single.image = embed.image;
    if (embed.timestamp) single.timestamp = embed.timestamp;
    if (footer) single.footer = footer;
    return [single];
  }

  // Room to reserve on continuation embeds for the "Title (2/3)" title
  // added after packing. The suffix is at most ~16 chars even for silly
  // embed counts, and the total is capped at the title limit.
  const reservedTitle =
    title && numbered ? Math.min(title.length + 16, LIMITS.TITLE) : 0;

  const embeds = [];
  let current = null;
  let currentChars = 0;
  let currentFields = 0;

  const startEmbed = (isFirst) => {
    current = {};
    if (embed.color !== undefined) current.color = embed.color;
    currentChars = 0;
    currentFields = 0;
    current.fields = [];
    if (isFirst) {
      if (title) {
        current.title = title;
        currentChars += title.length;
      }
      if (embed.url) current.url = embed.url;
      if (author) {
        current.author = author;
        currentChars += author.name.length;
      }
      if (embed.thumbnail) current.thumbnail = embed.thumbnail;
      if (embed.image) current.image = embed.image;
      if (embed.timestamp) current.timestamp = embed.timestamp;
    } else {
      currentChars += reservedTitle;
    }
    embeds.push(current);
  };

  startEmbed(true);
  const pieces = [
    ...descriptionParts.map((text) => ({ kind: "description", text })),
    ...fieldPieces.map((field) => ({ kind: "field", ...field })),
  ];

  for (const piece of pieces) {
    const cost =
      piece.kind === "description"
        ? piece.text.length
        : piece.name.length + piece.value.length;
    const needsNewEmbed =
      (piece.kind === "description" && current.description !== undefined) ||
      (piece.kind === "field" && currentFields >= LIMITS.FIELDS_PER_EMBED) ||
      currentChars + cost > LIMITS.TOTAL_PER_MESSAGE;
    if (needsNewEmbed) startEmbed(false);
    if (piece.kind === "description") {
      current.description = piece.text;
      currentChars += piece.text.length;
    } else {
      current.fields.push({
        name: piece.name,
        value: piece.value,
        ...(piece.inline !== undefined ? { inline: piece.inline } : {}),
      });
      currentChars += cost;
      currentFields += 1;
    }
  }

  // Drop the fields array when an embed ended up with none.
  for (const out of embeds) {
    if (out.fields.length === 0) delete out.fields;
  }

  // Footer goes on the last embed. If it doesn't fit there, it gets an
  // embed of its own rather than being shortened or dropped.
  if (footer) {
    const last = embeds[embeds.length - 1];
    if (countEmbedChars(last) + footer.text.length > LIMITS.TOTAL_PER_MESSAGE) {
      const footerEmbed = {};
      if (embed.color !== undefined) footerEmbed.color = embed.color;
      footerEmbed.footer = footer;
      embeds.push(footerEmbed);
    } else {
      last.footer = footer;
    }
  }

  // Continuation titles, now that the final count is known.
  if (title && numbered) {
    const total = embeds.length;
    for (let i = 1; i < total; i++) {
      const suffix = ` (${i + 1}/${total})`;
      embeds[i].title =
        title.length + suffix.length <= LIMITS.TITLE
          ? title + suffix
          : title.slice(0, LIMITS.TITLE - suffix.length) + suffix;
    }
  }

  return embeds;
}

/**
 * Group already-valid embeds into messages Discord will accept: at most
 * 10 embeds and 6,000 characters per message. Returns an array of arrays.
 * An embed that is itself over the limit is left alone in its own message —
 * run it through splitEmbed() first.
 */
export function packEmbeds(embeds) {
  if (!Array.isArray(embeds)) {
    throw new TypeError("packEmbeds expects an array of embeds");
  }
  const messages = [];
  let current = [];
  let currentChars = 0;
  for (const embed of embeds) {
    const cost = countEmbedChars(embed);
    if (
      current.length > 0 &&
      (current.length >= LIMITS.EMBEDS_PER_MESSAGE ||
        currentChars + cost > LIMITS.TOTAL_PER_MESSAGE)
    ) {
      messages.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(embed);
    currentChars += cost;
  }
  if (current.length > 0) messages.push(current);
  return messages;
}
