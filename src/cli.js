#!/usr/bin/env node
// embedsplit CLI — split text or an embed JSON from stdin or a file.
//
//   echo "a very long message..." | embedsplit
//   embedsplit --embed embed.json --pretty
//   embedsplit --field long-field.txt
//   embedsplit --embed embed.json --validate
//
// Output is always JSON on stdout: an array of strings in text mode, an
// array of embeds in embed mode. Problems go to stderr with a non-zero
// exit code, so the CLI plays nicely in pipes and scripts.

import { readFileSync } from "node:fs";
import { splitText, splitEmbed, validateEmbed, LIMITS } from "./index.js";

const VERSION = "1.0.0";

const HELP = `embedsplit ${VERSION} — split long text into valid Discord embeds.

Usage:
  embedsplit [options] [file]

  With no file, text is read from stdin. Output is JSON on stdout.

Options:
  --text <string>   Split this literal text instead of reading a file/stdin.
  --embed           Treat the input as an embed JSON object and split it.
                    Without this, input is treated as plain text.
  --field           Split as a field value (limit 1,024 instead of 4,096).
  --limit <n>       Character limit per chunk (text mode only).
  --validate        Check an embed JSON against Discord's limits and
                    report violations instead of splitting. Exits 1 when
                    the embed is invalid.
  --numbered        Add "(1/3)" style markers (default on for embeds).
  --no-numbered     Don't add continuation markers.
  --pretty          Pretty-print the JSON output.
  --help            Show this help.
  --version         Show the version.

Exit codes:
  0  success (or a valid embed with --validate)
  1  usage error, invalid JSON, or an invalid embed with --validate
  2  could not read the input file

Examples:
  echo "Once upon a time..." | embedsplit --limit 2000
  embedsplit --embed announcement.json --pretty > split.json
  cat embed.json | embedsplit --embed --validate
`;

function fail(message, code = 1) {
  process.stderr.write(`embedsplit: ${message}\n`);
  process.exitCode = code;
}

// Piping to `head` (or a closed pipe) shouldn't crash with a stack trace.
process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

/** Read all of stdin. */
function readStdin() {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const opts = {
    embed: false,
    field: false,
    limit: null,
    validate: false,
    numbered: true,
    pretty: false,
    text: null,
  };
  let file = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--help":
      case "-h":
        process.stdout.write(HELP);
        return;
      case "--version":
      case "-v":
        process.stdout.write(`embedsplit ${VERSION}\n`);
        return;
      case "--embed":
      case "-e":
        opts.embed = true;
        break;
      case "--field":
      case "-f":
        opts.field = true;
        break;
      case "--validate":
        opts.validate = true;
        break;
      case "--numbered":
        opts.numbered = true;
        break;
      case "--no-numbered":
        opts.numbered = false;
        break;
      case "--pretty":
        opts.pretty = true;
        break;
      case "--text":
      case "-t": {
        const value = argv[++i];
        if (value === undefined) return fail("--text needs a value");
        opts.text = value;
        break;
      }
      case "--limit": {
        const value = Number(argv[++i]);
        if (!Number.isInteger(value) || value < 1) {
          return fail("--limit needs a positive integer");
        }
        opts.limit = value;
        break;
      }
      default:
        if (arg.startsWith("-")) return fail(`unknown option: ${arg}\nRun embedsplit --help for usage.`);
        if (file !== null) return fail("only one input file is allowed");
        file = arg;
    }
  }

  if (opts.text !== null && file !== null) {
    return fail("use --text or a file, not both");
  }
  if (opts.validate && !opts.embed) {
    return fail("--validate only makes sense with --embed");
  }
  if (opts.limit !== null && opts.embed) {
    return fail("--limit is for text mode; embed limits are fixed by Discord");
  }

  let input;
  try {
    if (opts.text !== null) {
      input = opts.text;
    } else if (file !== null) {
      input = readFileSync(file, "utf8");
    } else if (process.stdin.isTTY) {
      process.stdout.write(HELP);
      return;
    } else {
      input = await readStdin();
    }
  } catch (error) {
    return fail(`could not read ${file}: ${error.message}`, 2);
  }

  const stringify = (value) =>
    process.stdout.write(JSON.stringify(value, null, opts.pretty ? 2 : 0) + "\n");

  if (opts.embed) {
    let embed;
    try {
      embed = JSON.parse(input);
    } catch {
      return fail("input is not valid JSON");
    }
    if (opts.validate) {
      const violations = validateEmbed(embed);
      stringify(violations);
      if (violations.length > 0) process.exitCode = 1;
      return;
    }
    stringify(splitEmbed(embed, { numbered: opts.numbered }));
    return;
  }

  const limit = opts.limit ?? (opts.field ? LIMITS.FIELD_VALUE : LIMITS.DESCRIPTION);
  stringify(splitText(input, limit));
}

main().catch((error) => {
  // Nothing here should ever throw, but if it does, say so plainly
  // instead of dumping a stack trace on the user.
  fail(`unexpected error: ${error.message}`);
});
