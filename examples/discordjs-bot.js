// Example: a discord.js v14 bot command that posts long text as embeds.
//
// Install the pieces first:
//   npm install discord.js embedsplit
//
// Then register this as a slash command (e.g. /announce) and let members
// paste as much text as they like — the bot splits it into valid embeds
// instead of erroring out on the 4,096-character wall.

import { Client, Events, GatewayIntentBits, EmbedBuilder } from "discord.js";
import { splitText, splitEmbed, packEmbeds } from "embedsplit";

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// --- Option A: plain long text -> one embed per chunk -----------------
// Good for announcements, rules, changelogs: one title, the text flows
// across embeds numbered (1/3), (2/3), (3/3).
export async function sendLongText(channel, title, text, color = 0x5865f2) {
  const chunks = splitText(text);
  const embeds = chunks.map((description, i) => {
    const embed = new EmbedBuilder()
      .setColor(color)
      .setDescription(description);
    if (i === 0 && title) embed.setTitle(title);
    if (i > 0 && title) embed.setTitle(`${title} (${i + 1}/${chunks.length})`);
    return embed;
  });

  // packEmbeds() groups embeds into messages Discord accepts (10 embeds
  // and 6,000 characters per message). Send each group in order.
  for (const group of packEmbeds(embeds)) {
    await channel.send({ embeds: group });
  }
}

// --- Option B: a whole embed object that is over the limits -----------
// Good when the embed is built from user input or a database and you
// can't promise it fits: splitEmbed() fixes it for you.
export async function sendEmbedSafely(channel, embedJson) {
  const embeds = splitEmbed(embedJson);
  for (const group of packEmbeds(embeds)) {
    await channel.send({ embeds: group });
  }
}

client.once(Events.ClientReady, (ready) => {
  console.log(`Logged in as ${ready.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "announce") return;
  const text = interaction.options.getString("text", true);
  const title = interaction.options.getString("title") ?? "Announcement";
  await interaction.deferReply();
  await sendLongText(interaction.channel, title, text);
  await interaction.deleteReply();
});

// client.login(process.env.DISCORD_TOKEN);
