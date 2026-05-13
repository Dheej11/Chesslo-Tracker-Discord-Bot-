require("dotenv").config();

const { REST, Routes, SlashCommandBuilder } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("track")
    .setDescription("Track a Chess.com username in this channel")
    .addStringOption(option =>
      option.setName("username").setDescription("Chess.com username").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("untrack")
    .setDescription("Stop tracking a Chess.com username in this channel")
    .addStringOption(option =>
      option.setName("username").setDescription("Chess.com username").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("list")
    .setDescription("List Chess.com usernames tracked in this channel"),
].map(command => command.toJSON());

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  await rest.put(
    Routes.applicationCommands(process.env.CLIENT_ID),
    { body: commands }
  );

  console.log("Slash commands registered.");
})();