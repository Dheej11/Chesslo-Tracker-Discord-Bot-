require("dotenv").config();

const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const cron = require("node-cron");
const { readJson, writeJson } = require("./storage");

const TRACKED_PATH = "./data/trackedUsers.json";
const SEEN_PATH = "./data/seenGames.json";

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

function channelKey(guildId, channelId) {
  return `${guildId}:${channelId}`;
}

function groupTrackedUsers(tracked) {
  const byUsername = {};

  for (const key of Object.keys(tracked)) {
    const usernames = tracked[key];

    for (const username of usernames) {
      const normalized = username.toLowerCase();

      if (!byUsername[normalized]) {
        byUsername[normalized] = [];
      }

      byUsername[normalized].push(key);
    }
  }

  return byUsername;
}

function getCurrentMonthUrl(username) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");

  return `https://api.chess.com/pub/player/${username}/games/${year}/${month}`;
}

async function fetchMonthlyGames(username) {
  try {
    const res = await fetch(getCurrentMonthUrl(username), {
      headers: {
        "User-Agent": "Chesslo Tracker Discord Bot",
      },
    });

    if (!res.ok) {
      console.log(`Chess.com fetch failed for ${username}: ${res.status}`);
      return [];
    }

    const data = await res.json();
    return data.games || [];
  } catch (err) {
    console.log(`Error fetching games for ${username}:`, err.message);
    return [];
  }
}

function getGameResult(game, username) {
  const lower = username.toLowerCase();
  const isWhite = game.white.username.toLowerCase() === lower;

  const player = isWhite ? game.white : game.black;
  const opponent = isWhite ? game.black : game.white;

  const drawResults = [
    "agreed",
    "repetition",
    "stalemate",
    "insufficient",
    "50move",
    "timevsinsufficient",
  ];

  let result = "Draw";

  if (player.result === "win") {
    result = "Victory";
  } else if (!drawResults.includes(player.result)) {
    result = "Loss";
  }

  return {
    result,
    player,
    opponent,
    color: isWhite ? "White" : "Black",
  };
}

function buildGameEmbed(game, username) {
  const { result, player, opponent, color } = getGameResult(game, username);

  return new EmbedBuilder()
    .setTitle("Chess Result")
    .setDescription(`${username} completed a ${game.time_class || "chess"} game`)
    .addFields(
      { name: "Result", value: result, inline: true },
      { name: "Rating", value: String(player.rating ?? "Unknown"), inline: true },
      {
        name: "Opponent",
        value: `${opponent.username} (${opponent.rating ?? "?"})`,
        inline: true,
      },
      { name: "Color", value: color, inline: true },
      { name: "Time Class", value: game.time_class || "Unknown", inline: true },
      { name: "View Game", value: game.url }
    )
    .setTimestamp(new Date(game.end_time * 1000));
}

async function postNewGames() {
  const tracked = readJson(TRACKED_PATH);
  const seen = readJson(SEEN_PATH);

  const grouped = groupTrackedUsers(tracked);

  for (const username of Object.keys(grouped)) {
    const games = await fetchMonthlyGames(username);
    const subscribedChannels = grouped[username];

    for (const game of games) {
      const globalSeenKey = `${username}:${game.url}`;

      if (seen[globalSeenKey]) continue;

      seen[globalSeenKey] = true;

      const embed = buildGameEmbed(game, username);

      for (const key of subscribedChannels) {
        const [, channelId] = key.split(":");

        try {
          const channel = await client.channels.fetch(channelId);
          await channel.send({ embeds: [embed] });
        } catch (err) {
          console.log(`Could not post to channel ${channelId}:`, err.message);
        }
      }
    }
  }

  writeJson(SEEN_PATH, seen);
}

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const tracked = readJson(TRACKED_PATH);
  const key = channelKey(interaction.guildId, interaction.channelId);

  if (!tracked[key]) {
    tracked[key] = [];
  }

  if (interaction.commandName === "track") {
    const username = interaction.options.getString("username").trim().toLowerCase();

    const validUsername = /^[a-zA-Z0-9_-]{3,25}$/.test(username);

    if (!validUsername) {
      await interaction.reply("That does not look like a valid Chess.com username.");
      return;
    }

    if (tracked[key].length >= 10) {
      await interaction.reply("This channel is already tracking the maximum of 10 users.");
      return;
    }

    if (!tracked[key].includes(username)) {
      tracked[key].push(username);
      writeJson(TRACKED_PATH, tracked);
    }

    await interaction.reply(`Now tracking Chess.com user **${username}** in this channel.`);
  }

  if (interaction.commandName === "untrack") {
    const username = interaction.options.getString("username").trim().toLowerCase();

    tracked[key] = tracked[key].filter(user => user !== username);
    writeJson(TRACKED_PATH, tracked);

    await interaction.reply(`Stopped tracking **${username}** in this channel.`);
  }

  if (interaction.commandName === "list") {
    const users = tracked[key];

    if (!users || users.length === 0) {
      await interaction.reply("No Chess.com users are being tracked in this channel.");
      return;
    }

    await interaction.reply(
      `Tracked users in this channel: ${users.map(user => `**${user}**`).join(", ")}`
    );
  }
});

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);

  await postNewGames();

  cron.schedule("*/5 * * * *", async () => {
    console.log("Checking for new Chess.com games...");
    await postNewGames();
  });
});

client.login(process.env.DISCORD_TOKEN);