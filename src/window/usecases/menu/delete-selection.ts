// 選択オブジェクト削除 (Edit メニュー / Delete キーから呼ばれる)。
//
// 役割分担 (複製 = duplicate-selection.ts と同型):
//   - State (canvas Gateway) … 選択の取得、削除 (削除前の世界座標 snapshot を返す)、選択解除
//   - ここ (use case)        … 手順の組み立てと history への push
//
// 削除前 snapshot は必ず世界座標で撮る (removeObjectsById が複数選択を解除してから撮る)。
// 複数選択中に撮ると left/top が選択範囲の中心からの相対値になり、取り消しで別の位置に
// 復活してしまう (旧 State.removeActiveObjects がそうだった)。

import type { State } from '../../core/state-interface';
import type { Command } from '../../core/history/types';
import type { ObjectId } from '../../core/object-id';
import { composeCommands } from '../../core/history/compose';

export function deleteSelection(state: State): void {
  const ids = state
    .getActiveObjects()
    .map((h) => h.getObjectId())
    .filter((id): id is ObjectId => id !== undefined);
  if (ids.length === 0) return;

  const removed = state.removeObjectsById(ids);
  state.selectObjectsById([]);

  const cmd = composeCommands(
    removed.map((before): Command => ({
      kind: 'objectDeleted',
      objectId: before.data.objectId,
      before,
    })),
  );
  if (cmd) state.pushCommand(cmd);
}
