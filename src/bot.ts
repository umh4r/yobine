import type { Interaction } from 'discord.js';
import type { Engine } from './engine.ts';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { buildCommands, retiredCommands } from './commands.ts';
import { botConfig, chatConfig } from './config.ts';
import { Controller } from './controller.ts';
import { startEngine } from './engine.ts';
import { persona } from './persona.ts';

function loadConfig() {
  const bot = botConfig();
  // TONE の既定値が characters.json にあることを起動時に確認する。
  persona({}, bot.defaults);
  return { ...bot, chat: chatConfig() };
}

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : '設定エラー');
  process.exit(1);
}
const { token, guildId, allowed, silenceMs, defaults, chat } = config;
const commands = buildCommands();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let engine: Engine | undefined;
let controller: Controller | undefined;
let stopping = false;

async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  controller?.call?.close();
  await client.destroy();
  await engine?.worker.terminate();
  process.exitCode = code;
}

function fail(message: string) {
  if (stopping) return;
  console.error(message);
  void shutdown(1);
}

async function registerCommands() {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    fail('対象サーバーがありません。GUILD_ID と Bot の招待状況を確認してください。');
    return;
  }
  try {
    // 同名コマンドだけを登録・更新する。
    for (const command of commands) await guild.commands.create(command.toJSON());
    // 廃止したコマンドが候補に残ると、実行しても応答できない。この Bot がサーバーに登録した分だけ削除する。
    for (const command of (await guild.commands.fetch()).values()) {
      if (command.applicationId === client.application?.id && retiredCommands.includes(command.name)) await command.delete();
    }
    console.log(allowed ? '個人専用モード' : '同じVCの人全員に自動応答します。');
    console.log('準備完了。ボイスチャンネルに参加して /join を実行してください。');
  } catch {
    fail('コマンド登録に失敗しました。applications.commands の設定を確認してください。');
  }
}

async function runCommand(handler: Controller, interaction: Interaction) {
  if (!interaction.isChatInputCommand() || !interaction.inCachedGuild() || interaction.guildId !== guildId ||
      !commands.some(command => command.name === interaction.commandName)) return;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(await handler.handle(interaction));
  } catch {
    console.warn('コマンド実行に失敗しました。');
    if (interaction.deferred) {
      await interaction.editReply('実行に失敗しました。日本語の入力と接続状態を確認してください。').catch(() => {});
    }
  }
}

function listen(handler: Controller) {
  client.once(Events.ClientReady, () => void registerCommands());
  client.on(Events.InteractionCreate, interaction => void runCommand(handler, interaction));
  client.on(Events.VoiceStateUpdate, (_, state) => {
    if (state.guild.id === guildId) handler.voiceChanged(state);
  });
  client.on(Events.GuildDelete, guild => {
    if (guild.id === guildId) handler.call?.close();
  });
  client.on(Events.Error, () => console.warn('Discord 接続エラー'));
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void shutdown());

try {
  engine = await startEngine(chat);
  engine.worker.on('error', () => fail('音声処理に失敗しました。再起動してください。'));
  engine.worker.on('exit', () => fail('音声処理が終了しました。再起動してください。'));
  controller = new Controller({ defaults, allowed, silenceMs, model: chat.modelId }, engine.run);
  listen(controller);
  // モデルの準備中に終了を指示された場合は、Discord に接続しない。
  if (stopping) await engine.worker.terminate();
  else await client.login(token);
} catch {
  fail(engine ? 'Discord に接続できません。トークンと通信環境を確認してください。' :
    'モデルの準備に失敗しました。音声デモで取得状況を確認してください。');
}
