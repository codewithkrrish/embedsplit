// Discord's embed limits, as documented in the Discord developer docs.
// These are the numbers Discord enforces server-side; an embed over any
// of them gets the whole message rejected, which is exactly the failure
// this package exists to prevent.
export const LIMITS = Object.freeze({
  /** Maximum characters in an embed title. */
  TITLE: 256,
  /** Maximum characters in an embed description. */
  DESCRIPTION: 4096,
  /** Maximum characters in a field name. */
  FIELD_NAME: 256,
  /** Maximum characters in a field value. */
  FIELD_VALUE: 1024,
  /** Maximum characters in footer text. */
  FOOTER_TEXT: 2048,
  /** Maximum characters in the author name. */
  AUTHOR_NAME: 256,
  /** Maximum characters across every embed in one message, combined. */
  TOTAL_PER_MESSAGE: 6000,
  /** Maximum fields on a single embed. */
  FIELDS_PER_EMBED: 25,
  /** Maximum embeds in a single message. */
  EMBEDS_PER_MESSAGE: 10,
});

/** Ellipsis appended when a short string (title, author, footer) is cut down. */
export const ELLIPSIS = "…";
