// Example: send a long embed through a Discord webhook.
//
// No discord.js needed — just fetch and embedsplit. The webhook endpoint
// enforces the same limits as the gateway, so an over-long embed gets
// rejected with a 400 unless you split it first.
//
//   node examples/webhook.js "https://discord.com/api/webhooks/..."
//   echo '{"title":"...","description":"..."}' | node examples/webhook.js "$URL"

import { readFileSync } from "node:fs";
import { splitEmbed, packEmbeds } from "embedsplit";

const webhookUrl = process.argv[2];
if (!webhookUrl) {
  console.error("Usage: node examples/webhook.js <webhook-url> [embed-json-file]");
  console.error("With no file, the embed JSON is read from stdin.");
  process.exit(1);
}

const input = process.argv[3]
  ? readFileSync(process.argv[3], "utf8")
  : readFileSync(0, "utf8"); // fd 0 = stdin

const embed = JSON.parse(input);
const embeds = splitEmbed(embed);

for (const group of packEmbeds(embeds)) {
  const response = await fetch(webhookUrl + "?wait=true", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ embeds: group }),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error(`Webhook failed (${response.status}): ${detail}`);
    process.exit(1);
  }
  console.log(`Sent ${group.length} embed(s).`);
}
