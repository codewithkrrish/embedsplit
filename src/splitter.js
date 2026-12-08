// Sentence-aware text splitting.
//
// The whole point of this file: Discord cuts you off at 4,096 characters
// for a description and 1,024 for a field value, but it never tells you
// where to cut. A naive slice lands mid-sentence or, worse, mid code
// block, and your members get a message that looks broken. So the splitter
// works down a preference list — paragraph break, sentence end, line break,
// word boundary — and only falls back to a hard cut when a single word (or
// a single line of code) is longer than the limit itself.
//
// Fenced code blocks (``` ... ```) are kept whole whenever they fit. When
// one doesn't fit, it is split line by line and every chunk gets its own
// opening and closing fence, so each chunk is still valid Markdown on its
// own. Inline code (single backticks) is not tracked — splitting inside
// one is cosmetically fine, and tracking it would make the splitter lie
// about chunk boundaries.

import { LIMITS } from "./limits.js";

/** A chunk must be at least this far into the limit before a "soft"
 *  break (paragraph / sentence / line / word) is accepted. Below it, the
 *  break is so early that taking the hard cut is the better trade. The
 *  cap shrinks for tiny limits so small limits can still break on words. */
const MIN_BREAK_FRACTION = 0.5;

/** Smallest chunk worth keeping on its own; guards against pathological
 *  inputs made of nothing but separators. */
const MIN_BREAK_CHARS = 16;

/**
 * Find the best place to cut `text` so the first piece is at most `limit`
 * characters long. Returns the cut index, or -1 when no good break exists
 * and the caller should hard-cut at `limit`.
 */
function findBreakPoint(text, limit) {
  const head = text.slice(0, limit);
  const minBreak = Math.min(MIN_BREAK_CHARS, Math.floor(limit * MIN_BREAK_FRACTION));

  // 1. Paragraph break — cleanest cut there is.
  const para = head.lastIndexOf("\n\n");
  if (para > minBreak) return para;

  // 2. Sentence end: a . ! ? (or …) followed by whitespace. Cut right
  // after the punctuation so the next chunk starts clean.
  const sentenceEnd = /([.!?…]["'”’)\]]*)\s/g;
  let match;
  let lastSentence = -1;
  while ((match = sentenceEnd.exec(head)) !== null) {
    lastSentence = match.index + match[1].length;
  }
  if (lastSentence > minBreak) return lastSentence;

  // 3. Single line break.
  const line = head.lastIndexOf("\n");
  if (line > minBreak) return line;

  // 4. Word boundary.
  const space = head.lastIndexOf(" ");
  if (space > minBreak) return space;

  return -1;
}

/**
 * Split plain text (no fenced code blocks) into chunks of at most `limit`
 * characters, preferring clean breaks. Every chunk is trimmed; empty
 * chunks are dropped.
 */
export function splitPlainText(text, limit) {
  if (typeof text !== "string") {
    throw new TypeError("splitPlainText expects a string");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer");
  }
  if (text.length === 0) return [""];
  if (text.length <= limit) return [text];

  const chunks = [];
  let rest = text;
  while (rest.length > limit) {
    const before = rest.length;
    let cut = findBreakPoint(rest, limit);
    if (cut <= 0) cut = limit;
    const chunk = rest.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);
    rest = rest.slice(cut).trimStart();
    // Safety net: if trimming ate the whole cut and nothing moved,
    // force a hard cut so we can never loop forever.
    if (rest.length >= before) {
      chunks.push(rest.slice(0, limit));
      rest = rest.slice(limit);
    }
  }
  const tail = rest.trim();
  if (tail) chunks.push(tail);
  return chunks.length ? chunks : [""];
}

/**
 * Split `text` into segments of fenced code blocks and plain text.
 * Returns [{ type: "code" | "text", value, lang? }]. A fence is recognised
 * wherever it appears — a ``` that opens mid-line still opens a block —
 * but it must have a language tag on the same line (or nothing) followed
 * by a newline, and a closing ``` on its own line or right after the code.
 * A fence that never closes is treated as plain text — better to split it
 * normally than to swallow the rest of the message into a "code block".
 */
export function segmentize(text) {
  const segments = [];
  const fenceRe = /```([^\n`]*)\n([\s\S]*?)(?:\n```|```)/g;
  let lastIndex = 0;
  let match;
  while ((match = fenceRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    segments.push({ type: "code", value: match[0], lang: match[1].trim() });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ type: "text", value: text.slice(lastIndex) });
  }
  return segments;
}

/**
 * Split one fenced code block into chunks that each fit in `limit`,
 * re-fencing every chunk so it renders on its own. Splits on line
 * boundaries first; a single line longer than the limit is hard-cut.
 */
export function splitCodeBlock(block, limit) {
  if (block.length <= limit) return [block];
  const open = block.match(/^```([^\n`]*)\n/);
  if (!open) {
    // Not a well-formed fenced block after all — split it as plain text.
    return splitPlainText(block, limit);
  }
  const lang = open[1].trim();
  const fence = "```" + (lang ? lang : "");
  // Each chunk costs the fence line, two newlines, and the closing fence.
  const overhead = fence.length + 5;
  // Strip the opening fence line and the closing fence.
  let inner = block.slice(open[0].length);
  if (inner.endsWith("\n```")) inner = inner.slice(0, -4);
  else if (inner.endsWith("```")) inner = inner.slice(0, -3);
  const body = inner === "" ? [] : inner.split("\n");

  if (limit <= overhead + 1) {
    // Absurdly small limit; nothing sensible fits a fence, so hard-cut.
    return splitPlainText(block, limit);
  }

  const chunks = [];
  let current = [];
  let currentLen = overhead;
  const pushChunk = () => {
    if (current.length === 0) return;
    chunks.push(fence + "\n" + current.join("\n") + "\n```");
    current = [];
    currentLen = overhead;
  };

  for (const line of body) {
    if (line.length + 1 + currentLen > limit && current.length > 0) {
      pushChunk();
    }
    if (line.length + overhead > limit) {
      // One line alone is too long: hard-cut it across chunks.
      for (const piece of splitPlainText(line, limit - overhead)) {
        chunks.push(fence + "\n" + piece + "\n```");
      }
      continue;
    }
    current.push(line);
    currentLen += line.length + 1;
  }
  pushChunk();
  return chunks;
}

/**
 * Split `text` into chunks of at most `limit` characters.
 *
 * - Breaks at paragraph / sentence / line / word boundaries when possible.
 * - Fenced code blocks stay whole when they fit; otherwise they are split
 *   line by line with fences re-added on every chunk.
 * - `options.limit` defaults to the Discord description limit (4096).
 *
 * Returns an array of strings. A string already within the limit comes
 * back untouched as a single-element array.
 */
export function splitText(text, limit = LIMITS.DESCRIPTION, options = {}) {
  if (typeof text !== "string") {
    throw new TypeError("splitText expects a string");
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer");
  }
  const { keepCodeBlocks = true } = options;
  if (text.length <= limit) return [text];
  if (!keepCodeBlocks) return splitPlainText(text, limit);

  const chunks = [];
  let pending = "";
  const flushPending = () => {
    if (pending.trim()) chunks.push(...splitPlainText(pending, limit));
    pending = "";
  };

  for (const segment of segmentize(text)) {
    if (segment.type === "code") {
      flushPending();
      if (segment.value.length <= limit) {
        chunks.push(segment.value);
      } else {
        chunks.push(...splitCodeBlock(segment.value, limit));
      }
    } else if (pending.length + segment.value.length <= limit) {
      pending += segment.value;
    } else {
      flushPending();
      if (segment.value.length <= limit) {
        pending = segment.value;
      } else {
        chunks.push(...splitPlainText(segment.value, limit));
      }
    }
  }
  flushPending();
  return chunks.length ? chunks : [""];
}
