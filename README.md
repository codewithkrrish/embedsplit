# embedsplit

Split long text into valid Discord embeds — sentence-aware, code-block safe, under every limit. Zero dependencies, works in Node and the browser.

```js
import { splitEmbed } from "embedsplit";

const parts = splitEmbed({
  title: "Server rules",
  description: veryLongRulesText, // 12,000 characters
  fields: [{ name: "Rule 1", value: veryLongRule }],
});
// parts: 4 valid embeds, numbered "Server rules (2/4)" and so on.
// Send them in order and Discord accepts every one.
```

## Install

This package isn't on npm (yet). Install straight from GitHub:

```bash
npm install git+https://github.com/codewithkrrish/embedsplit.git
```

Node 18 or newer. No dependencies, nothing to configure.

Or install the CLI globally so `embedsplit` is on your PATH:

```bash
npm install -g git+https://github.com/codewithkrrish/embedsplit.git
embedsplit --help
```

## Why I built this

Every bot I write hits the same wall: Discord rejects a message the moment one embed goes over 4,096 characters in the description, 1,024 in a field value, or 6,000 across the whole message — and the error tells you nothing about which part broke. My first fix was `text.slice(0, 4096)`, which chopped sentences in half and left code blocks open, so members got messages that looked broken.

embedsplit is the version I actually wanted: it cuts at paragraph breaks and sentence ends first, keeps fenced code blocks whole (and re-fences them when one is too long to stay whole), and turns one over-limit embed into a numbered run of valid ones. I use it in my own bots now instead of hand-rolling the same splitter for the fifth time.

## What it does

- **`splitText(text, limit?)`** — splits text into chunks under the limit (default 4,096). Breaks at paragraph breaks, then sentence ends, then line breaks, then word boundaries, and only hard-cuts when a single word is longer than the limit. Fenced code blocks stay whole when they fit, and get split line-by-line with fresh fences when they don't.
- **`splitEmbed(embed)`** — takes one embed that breaks Discord's limits and returns an array of valid embeds. Long descriptions split across embeds, long field values become numbered continuation fields (`Rule 1 (2)`), fields spread across embeds past 25, and the 6,000-character total is respected throughout. Title, author, thumbnail and image stay on the first embed; the footer moves to the last. Continuation embeds get `Title (2/3)` titles so readers can follow the thread.
- **`validateEmbed(embed)`** — returns a list of limit violations (`{ field, limit, actual, message }`), empty when the embed is fine. Useful for telling a user exactly what's wrong instead of just failing.
- **`packEmbeds(embeds)`** — groups valid embeds into messages of at most 10 embeds and 6,000 characters, ready to send one by one.
- **`countEmbedChars(embed)`** — the character total Discord counts toward the 6,000 cap.
- **`LIMITS`** — every Discord embed limit as named constants.

## CLI

```bash
# Split text from stdin (default limit 4,096) — prints a JSON array of chunks
cat announcement.txt | embedsplit

# Split as a field value (limit 1,024)
embedsplit --field rules.txt

# Split a whole embed JSON file into valid embeds
embedsplit --embed announcement.json --pretty > split.json

# Just check an embed and list what's wrong (exit code 1 when invalid)
cat embed.json | embedsplit --embed --validate

# Custom limit, literal text, no part numbers
embedsplit --text "a very long string..." --limit 2000 --no-numbered
```

Options: `--text <string>`, `--embed`, `--field`, `--limit <n>`, `--validate`, `--numbered` / `--no-numbered`, `--pretty`, `--help`, `--version`. Output is always JSON on stdout; errors go to stderr with a non-zero exit code, so it works in pipes and scripts.

## Try it in the browser

`demo/index.html` is a small page that runs the same code: paste text or an embed JSON, see the split embeds rendered the way Discord shows them, copy the JSON out. Serve the folder first (ES modules don't load from `file://` in most browsers):

```bash
git clone https://github.com/codewithkrrish/embedsplit.git
cd embedsplit
python3 -m http.server 8000
# open http://localhost:8000/demo/
```

## Example output

An embed with a 12,162-character description, a 1,950-character field value and a footer comes back as 5 valid embeds:

```json
[
  { "title": "Anniversary week — full schedule and rules",
    "description": "Welcome to the SYNDICATE anniversary week. … (4,076 chars)" },
  { "title": "Anniversary week — full schedule and rules (2/5)",
    "description": "Welcome to the SYNDICATE anniversary week. … (1,962 chars)" },
  { "title": "Anniversary week — full schedule and rules (3/5)",
    "description": "```js\nconst winners = await drawWinners(entries);\n```" },
  { "title": "Anniversary week — full schedule and rules (4/5)",
    "description": "Welcome to the SYNDICATE anniversary week. … (4,076 chars)" },
  { "title": "Anniversary week — full schedule and rules (5/5)",
    "description": "… (1,962 chars)",
    "fields": [
      { "name": "How to join", "value": "React below. … (1,010 chars)" },
      { "name": "How to join (2)", "value": "React below. … (940 chars)" }
    ],
    "footer": { "text": "SYNDICATE OFFICIALS — see you in game" } }
]
```

The code block got an embed of its own, intact. Nothing was lost — all 2,009 words of the original are in there.

## Using it in a bot

`examples/discordjs-bot.js` shows a `/announce` slash command that posts long text as a run of embeds, and `examples/webhook.js` posts a split embed through a webhook with plain `fetch` — no discord.js needed.

```js
import { splitEmbed, packEmbeds } from "embedsplit";

const embeds = splitEmbed(tooBigEmbed);
for (const group of packEmbeds(embeds)) {
  await channel.send({ embeds: group });
}
```

## Discord's limits, for reference

| Part | Limit |
| --- | --- |
| Title | 256 |
| Description | 4,096 |
| Field name | 256 |
| Field value | 1,024 |
| Footer text | 2,048 |
| Author name | 256 |
| Fields per embed | 25 |
| Total per message | 6,000 |
| Embeds per message | 10 |

## Limitations

- Splitting is by character count, the same way Discord counts it. A few characters of whitespace can be trimmed at a chunk boundary — words are never lost, but an exact byte-for-byte round trip isn't promised.
- Titles, author names and footers that are too long on their own can't be split across embeds, so they're shortened with an ellipsis. If you need the full text kept, put it in the description or a field instead.
- Inline code (single backticks) isn't tracked — a chunk can split inside one. Fenced blocks are the ones that matter for readability, and those are handled.
- `validateEmbed` checks limits only. It won't tell you a thumbnail URL is dead or a colour is out of range.

## Project structure

```
embedsplit/
  src/
    index.js      # public API
    limits.js     # Discord's embed limits
    splitter.js   # sentence-aware text splitting, code blocks
    validate.js   # validateEmbed / countEmbedChars
    embed.js      # splitEmbed / packEmbeds
    cli.js        # the embedsplit command
  test/           # node:test suites (60 tests)
  examples/       # discord.js bot command, webhook sender
  demo/           # try-it-in-the-browser page
```

## Tests

```bash
npm test
```

60 tests, no dependencies: splitting preferences, code-block handling, every limit in `validateEmbed`, embed splitting and packing, and the CLI end to end (exit codes included).

## License

MIT — see [LICENSE](LICENSE).

Built by [Krrish](https://github.com/codewithkrrish).
