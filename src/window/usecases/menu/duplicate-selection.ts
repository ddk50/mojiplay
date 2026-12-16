// 選択オブジェクトを複製 (Edit メニュー / Ctrl+D から呼ばれる)。
//
// Affinity / Sketch 風の Ctrl+D = duplicate。連続押下で step-and-repeat に
// なるよう、複製後の選択を新オブジェクトに付け替える。
//
// オフセットは「画面上 10px」相当 (= 10 / zoom の canvas 座標)。zoom 倍率に
// 関わらず一貫して "ややずれて見える" よう viewport 倍率を加味する。
//
// 役割分担 (旧 State.duplicateActiveObjects を 3 層に分解):
//   - core/duplicate-snapshots.ts … 複製の規則 (ID 振り直し / groupId 再マップ / offset)
//   - State (canvas Gateway)      … 世界座標 snapshot の取得 / 構築・追加 / 選択
//   - ここ (use case)             … 手順の組み立てと history への push

import type { State } from '../../core/state-interface';
import type { Command } from '../../core/history/types';
import { composeCommands } from '../../core/history/compose';
import { duplicateSnapshots } from '../../core/duplicate-snapshots';
import { newObjectId } from '../../core/object-id';
import { newObjectGroupId } from '../../core/object-group-id';

const SCREEN_PX_OFFSET = 10;

export function duplicateSelection(state: State): void {
  const sources = state.getSelectedSnapshots();
  if (sources.length === 0) return;

  const zoom = state.getZoom();
  const offset = { x: SCREEN_PX_OFFSET / zoom, y: SCREEN_PX_OFFSET / zoom };
  const clones = duplicateSnapshots(sources, offset, {
    newObjectId,
    newObjectGroupId: newObjectGroupId,
  });

  const added = state.addObjects(clones);
  state.selectObjectsById(added.map((s) => s.data.objectId));

  const cmd = composeCommands(
    added.map((s): Command => ({ kind: 'objectCreated', objectId: s.data.objectId, after: s })),
  );
  if (cmd) state.pushCommand(cmd);
}
