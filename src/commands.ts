import type { SlashCommandOptionsOnlyBuilder } from 'discord.js';
import { SlashCommandBuilder } from 'discord.js';
import { voices } from './persona.ts';
import { presets } from './presets.ts';

/** /say で読み上げる文の上限（文字数）。 */
export const SAY_MAX_LENGTH = 100;

/** 以前のバージョンが登録し、現在は使用しないコマンド。起動時にサーバーから削除する。 */
export const retiredCommands = ['model', 'character'];

// 口調と声の選択肢。口調は表示名と ID だけを載せ、プロフィールの本文は含めない。
function styleOptions(command: SlashCommandOptionsOnlyBuilder) {
  const tones = Object.entries(presets.tones).map(([value, tone]) => ({ name: tone.label + ' (' + value + ')', value }));
  return command
    .addStringOption(option => option.setName('tone').setDescription('口調と話す速度').addChoices(...tones))
    .addStringOption(option => option.setName('voice').setDescription('合成音声の声質')
      .addChoices(...voices.map(value => ({ name: value, value }))));
}

/** Discord に登録するスラッシュコマンド。 */
export function buildCommands() {
  const join = styleOptions(
    new SlashCommandBuilder().setName('join').setDescription('同じボイスチャンネルの参加者と日本語で通話を開始')
  );
  const style = styleOptions(
    new SlashCommandBuilder().setName('style').setDescription('口調と声を確認または変更。口調の変更時は履歴をリセット')
  ).addBooleanOption(option => option.setName('preview').setDescription('選択した声と口調で挨拶を再生する'));
  const say = new SlashCommandBuilder().setName('say').setDescription('通話中に日本語を読み上げる')
    .addStringOption(option => option.setName('text').setDescription('日本語で' + SAY_MAX_LENGTH + '文字まで')
      .setRequired(true).setMaxLength(SAY_MAX_LENGTH));
  const stop = new SlashCommandBuilder().setName('stop').setDescription('応答を停止して会話履歴をリセット');
  const leave = new SlashCommandBuilder().setName('leave').setDescription('通話を終了してBotを退出させる');
  return [join, style, say, stop, leave];
}
