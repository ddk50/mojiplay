// 複数 Command を履歴 1 エントリにまとめる規則。
//
// 0 個 → null (push しない) / 1 個 → そのまま / 2 個以上 → compound。
// State 内の各操作 (削除 / 複製 / outline / sidebar 適用) にコピペされていた
// `cmds.length === 1 ? ... : compound` 分岐を 1 か所に集約するためのもの。

import type { Command } from './types';

export function composeCommands(cmds: ReadonlyArray<Command>): Command | null {
  if (cmds.length === 0) return null;
  if (cmds.length === 1) return cmds[0];
  return { kind: 'compound', commands: cmds };
}
