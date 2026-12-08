// embedsplit — split long text into valid Discord embeds.
//
// One import for everything:
//
//   import { splitText, splitEmbed, validateEmbed } from "embedsplit";
//
// Discord's limits, for reference: title 256, description 4,096, field
// name 256, field value 1,024, footer 2,048, author 256, 25 fields per
// embed, 6,000 characters total per message, 10 embeds per message.
// This package knows all of them so your bot doesn't have to.

export { LIMITS } from "./limits.js";
export { splitText, splitPlainText, segmentize, splitCodeBlock } from "./splitter.js";
export { validateEmbed, isValidEmbed, countEmbedChars } from "./validate.js";
export { splitEmbed, packEmbeds, truncate } from "./embed.js";
