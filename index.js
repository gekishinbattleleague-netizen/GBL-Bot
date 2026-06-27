require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const AIRTABLE_TOKEN = process.env.AIRTABLE_TOKEN;
const AIRTABLE_BASE_ID = process.env.AIRTABLE_BASE_ID;

const LEADERBOARD_STATS = {
  "power score": "Power Score",
  kos: "KOs",
  assists: "Assists",
  mvps: "MVPs",
  gp: "GP",
  defeats: "Defeats",
  "ko avg": "KO Avg",
  "assist avg": "Assist Avg",
  "k/d": "K/D Ratio",
  "god kos": "GoD KOs",
  "boss kos": "Boss KOs",
  "boss assists": "Boss Assists",
  "gekishin bursts": "Gekishin Bursts",
};

const commands = [
  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("View a player's Gekishin League stats")
    .addStringOption(option =>
      option
        .setName("player")
        .setDescription("Player name")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .toJSON(),

  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("View a Gekishin League leaderboard")
    .addStringOption(option =>
      option
        .setName("stat")
        .setDescription("Which stat to rank")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .toJSON(),

  new SlashCommandBuilder()
    .setName("standings")
    .setDescription("View the current Gekishin League standings")
    .toJSON(),

  new SlashCommandBuilder()
    .setName("team")
    .setDescription("View a team's Gekishin League profile")
    .addStringOption(option =>
      option
        .setName("team")
        .setDescription("Team name")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .toJSON(),

  new SlashCommandBuilder()
    .setName("compare")
    .setDescription("Compare two Gekishin League players")
    .addStringOption(option =>
      option
        .setName("player1")
        .setDescription("First player")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addStringOption(option =>
      option
        .setName("player2")
        .setDescription("Second player")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .toJSON(),
];

const rest = new REST({ version: "10" }).setToken(TOKEN);

async function registerCommands() {
  console.log("Registering slash commands...");
  await rest.put(
    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
    { body: commands }
  );
  console.log("Slash commands registered!");
}

async function fetchPlayers() {
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/Players?maxRecords=100`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${AIRTABLE_TOKEN}` },
  });

  const data = await response.json();
  return data.records || [];
}

async function fetchStandings() {
  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/Standings?maxRecords=100`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${AIRTABLE_TOKEN}` },
  });

  const data = await response.json();
  return data.records || [];
}

async function getPlayerStats(playerName) {
  const records = await fetchPlayers();

  const match = records.find(record =>
    record.fields["Player Name"]?.toLowerCase() === playerName.toLowerCase()
  );

  return match ? match.fields : null;
}

async function searchPlayers(query) {
  const records = await fetchPlayers();
  const lowerQuery = query.toLowerCase();

  return records
    .map(record => record.fields["Player Name"])
    .filter(Boolean)
    .filter(name => name.toLowerCase().includes(lowerQuery))
    .slice(0, 25);
}

function searchStats(query) {
  const lowerQuery = query.toLowerCase();

  return Object.keys(LEADERBOARD_STATS)
    .filter(stat => stat.includes(lowerQuery))
    .slice(0, 25);
}

async function searchTeams(query) {
  const records = await fetchStandings();
  const lowerQuery = query.toLowerCase();

  return records
    .map(record => record.fields["Team"])
    .filter(Boolean)
    .filter(name => name.toLowerCase().includes(lowerQuery))
    .slice(0, 25);
}

function getTeamDisplayName(player) {
  if (Array.isArray(player["Team Name"])) {
    return player["Team Name"][0] || "N/A";
  }

  if (player["Team Name"]) {
    return player["Team Name"];
  }

  return "N/A";
}

async function buildLeaderboard(statInput) {
  const statKey = statInput.toLowerCase();
  const airtableField = LEADERBOARD_STATS[statKey];

  if (!airtableField) return null;

  const records = await fetchPlayers();

  const players = records
    .map(record => record.fields)
    .filter(player => player["Player Name"])
    .sort((a, b) => {
      const aValue = Number(a[airtableField] ?? 0);
      const bValue = Number(b[airtableField] ?? 0);
      return bValue - aValue;
    })
    .slice(0, 5);

  return {
    statName: airtableField,
    players,
  };
}

async function buildStandings() {
  const records = await fetchStandings();

  const teams = records
    .map(record => record.fields)
    .filter(team => team["Team"])
    .sort((a, b) => {
      const pointsDiff = Number(b["Pts"] ?? 0) - Number(a["Pts"] ?? 0);
      if (pointsDiff !== 0) return pointsDiff;

      return Number(b["KO Diff"] ?? 0) - Number(a["KO Diff"] ?? 0);
    });

  return teams;
}

async function getTeamProfile(teamName) {
  const standingsRecords = await fetchStandings();
  const playerRecords = await fetchPlayers();

  const team = standingsRecords
    .map(record => record.fields)
    .find(fields => fields["Team"]?.toLowerCase() === teamName.toLowerCase());

  if (!team) return null;

  const roster = playerRecords
    .map(record => record.fields)
    .filter(player => {
      const displayTeam = getTeamDisplayName(player);
      return displayTeam.toLowerCase() === teamName.toLowerCase();
    })
    .map(player => player["Player Name"])
    .filter(Boolean);

  return { team, roster };
}

function formatSignedNumber(value) {
  const number = Number(value ?? 0);
  return number > 0 ? `+${number}` : `${number}`;
}

function formatStat(value) {
  if (value === undefined || value === null || value === "") return "0";
  return `${value}`;
}

function compareLine(label, player1, player2, field) {
  const value1 = formatStat(player1[field]);
  const value2 = formatStat(player2[field]);

  return `**${label}**\n${value1}  |  ${value2}`;
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once(Events.ClientReady, readyClient => {
  console.log(`Logged in as ${readyClient.user.tag}`);
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isAutocomplete()) {
      const focusedValue = interaction.options.getFocused();
      const commandName = interaction.commandName;

      if (commandName === "stats" || commandName === "compare") {
        const players = await searchPlayers(focusedValue);

        await interaction.respond(
          players.map(player => ({
            name: player,
            value: player,
          }))
        );

        return;
      }

      if (commandName === "leaderboard") {
        const stats = searchStats(focusedValue);

        await interaction.respond(
          stats.map(stat => ({
            name: LEADERBOARD_STATS[stat],
            value: stat,
          }))
        );

        return;
      }

      if (commandName === "team") {
        const teams = await searchTeams(focusedValue);

        await interaction.respond(
          teams.map(team => ({
            name: team,
            value: team,
          }))
        );

        return;
      }
    }

    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === "stats") {
      const playerName = interaction.options.getString("player");

      await interaction.deferReply();

      const player = await getPlayerStats(playerName);

      if (!player) {
        await interaction.editReply(`I couldn't find **${playerName}**.`);
        return;
      }

      const teamName = getTeamDisplayName(player);

      const embed = new EmbedBuilder()
        .setTitle(`⚡ ${player["Player Name"]}`)
        .setDescription(`Team: **${teamName}**`)
        .addFields(
          { name: "Power Score", value: `${player["Power Score"] ?? 0}`, inline: true },
          { name: "KOs", value: `${player["KOs"] ?? 0}`, inline: true },
          { name: "Assists", value: `${player["Assists"] ?? 0}`, inline: true },
          { name: "Defeats", value: `${player["Defeats"] ?? 0}`, inline: true },
          { name: "MVPs", value: `${player["MVPs"] ?? 0}`, inline: true },
          { name: "GP", value: `${player["GP"] ?? 0}`, inline: true }
        )
        .setColor(0xff6a00);

      await interaction.editReply({ embeds: [embed] });
    }

    if (interaction.commandName === "leaderboard") {
      const statInput = interaction.options.getString("stat");

      await interaction.deferReply();

      const leaderboard = await buildLeaderboard(statInput);

      if (!leaderboard) {
        await interaction.editReply("That leaderboard stat is not supported yet.");
        return;
      }

      const lines = leaderboard.players.map((player, index) => {
        const medals = ["🥇", "🥈", "🥉", "4.", "5."];
        const value = player[leaderboard.statName] ?? 0;
        return `${medals[index]} **${player["Player Name"]}** — ${value}`;
      });

      const embed = new EmbedBuilder()
        .setTitle(`🏆 ${leaderboard.statName} Leaderboard`)
        .setDescription(lines.join("\n") || "No players found.")
        .setColor(0xff6a00);

      await interaction.editReply({ embeds: [embed] });
    }

    if (interaction.commandName === "standings") {
      await interaction.deferReply();

      const teams = await buildStandings();

      const lines = teams.map((team, index) => {
        const medals = ["🥇", "🥈", "🥉", "4.", "5.", "6.", "7.", "8.", "9.", "10."];
        const name = team["Team"];
        const pts = team["Pts"] ?? 0;
        const wins = team["W"] ?? 0;
        const losses = team["L"] ?? 0;
        const gp = team["GP"] ?? 0;
        const koDiff = formatSignedNumber(team["KO Diff"]);

        return `${medals[index] || `${index + 1}.`} **${name}** — ${pts} pts | ${wins}-${losses} | GP ${gp} | KO Diff ${koDiff}`;
      });

      const embed = new EmbedBuilder()
        .setTitle("🏆 GBL Standings")
        .setDescription(lines.join("\n") || "No teams found.")
        .setColor(0xff6a00);

      await interaction.editReply({ embeds: [embed] });
    }

    if (interaction.commandName === "team") {
      const teamName = interaction.options.getString("team");

      await interaction.deferReply();

      const profile = await getTeamProfile(teamName);

      if (!profile) {
        await interaction.editReply(`I couldn't find **${teamName}**.`);
        return;
      }

      const { team, roster } = profile;

      const embed = new EmbedBuilder()
        .setTitle(`⚡ ${team["Team"]}`)
        .setDescription("Gekishin League Team Profile")
        .addFields(
          { name: "Record", value: `${team["W"] ?? 0}-${team["L"] ?? 0}`, inline: true },
          { name: "Points", value: `${team["Pts"] ?? 0}`, inline: true },
          { name: "GP", value: `${team["GP"] ?? 0}`, inline: true },
          { name: "Win %", value: `${team["Win %"] ?? 0}`, inline: true },
          { name: "KO Diff", value: `${formatSignedNumber(team["KO Diff"])}`, inline: true },
          { name: "KOs", value: `${team["KOs"] ?? 0}`, inline: true },
          {
            name: "Roster",
            value: roster.length ? roster.map(name => `• ${name}`).join("\n") : "No players found.",
            inline: false,
          }
        )
        .setColor(0xff6a00);

      await interaction.editReply({ embeds: [embed] });
    }

    if (interaction.commandName === "compare") {
      const player1Name = interaction.options.getString("player1");
      const player2Name = interaction.options.getString("player2");

      await interaction.deferReply();

      const player1 = await getPlayerStats(player1Name);
      const player2 = await getPlayerStats(player2Name);

      if (!player1 || !player2) {
        await interaction.editReply("I couldn't find one or both players.");
        return;
      }

      const player1Team = getTeamDisplayName(player1);
      const player2Team = getTeamDisplayName(player2);

      const embed = new EmbedBuilder()
        .setTitle(`⚔️ ${player1["Player Name"]} vs ${player2["Player Name"]}`)
        .setDescription(`**${player1Team}** vs **${player2Team}**`)
        .addFields(
          {
            name: "Players",
            value: `**${player1["Player Name"]}**  |  **${player2["Player Name"]}**`,
            inline: false,
          },
          {
            name: "Power Score",
            value: `${formatStat(player1["Power Score"])}  |  ${formatStat(player2["Power Score"])}`,
            inline: true,
          },
          {
            name: "KOs",
            value: `${formatStat(player1["KOs"])}  |  ${formatStat(player2["KOs"])}`,
            inline: true,
          },
          {
            name: "Assists",
            value: `${formatStat(player1["Assists"])}  |  ${formatStat(player2["Assists"])}`,
            inline: true,
          },
          {
            name: "Defeats",
            value: `${formatStat(player1["Defeats"])}  |  ${formatStat(player2["Defeats"])}`,
            inline: true,
          },
          {
            name: "MVPs",
            value: `${formatStat(player1["MVPs"])}  |  ${formatStat(player2["MVPs"])}`,
            inline: true,
          },
          {
            name: "GP",
            value: `${formatStat(player1["GP"])}  |  ${formatStat(player2["GP"])}`,
            inline: true,
          },
          {
            name: "KO Avg",
            value: `${formatStat(player1["KO Avg"])}  |  ${formatStat(player2["KO Avg"])}`,
            inline: true,
          },
          {
            name: "Assist Avg",
            value: `${formatStat(player1["Assist Avg"])}  |  ${formatStat(player2["Assist Avg"])}`,
            inline: true,
          },
          {
            name: "K/D",
            value: `${formatStat(player1["K/D Ratio"])}  |  ${formatStat(player2["K/D Ratio"])}`,
            inline: true,
          }
        )
        .setColor(0xff6a00);

      await interaction.editReply({ embeds: [embed] });
    }
  } catch (error) {
    console.error("Bot error:", error);

    if (interaction.isChatInputCommand()) {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply("Something went wrong.");
      } else {
        await interaction.reply("Something went wrong.");
      }
    }
  }
});

registerCommands();
client.login(TOKEN);