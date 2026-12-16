// オブジェクトグループを作成 / 解除 (Edit メニュー / 右クリック / Ctrl+G / Ctrl+Shift+G)。
//
// 役割分担 (複製 = duplicate-selection.ts と同型):
//   - core/object-groups.ts … 規則 (どの object の groups をどう書き換えるか)
//   - State (canvas Gateway) … 選択 / 全 object の所属読み取り、data.groups の書き換え
//   - ここ (use case)        … 手順の組み立て、history への push、トースト
//
// オブジェクトグループは data.groups (入れ子スタック) で表し、fabric.Group は使わない。
// 最小単位はオブジェクト (1 文字 / 1 本の複合パス) で、解除してもそれ以上は分けない
// (複合パスを分けるのは compound-path.ts の「複合パスを解除」)。

import type { State, ObjectHandle } from '../../core/state-interface';
import type { UIPort } from '../ui-port-interface';
import type { Command } from '../../core/history/types';
import type { ObjectId } from '../../core/object-id';
import { composeCommands } from '../../core/history/compose';
import {
  planMakeObjectGroup,
  planReleaseObjectGroup,
  type ObjectGroupChanges,
  type ObjectGroupMember,
} from '../../core/object-groups';
import { newObjectGroupId, type ObjectGroupId } from '../../core/object-group-id';

function members(state: State): ObjectGroupMember<ObjectHandle>[] {
  return state.getAllObjects().map((h) => ({ key: h, groups: h.getObjectGroupPath() }));
}

/** 計画の結果を State に書き込み、objectChanged の束を 1 履歴として push。 */
function applyChanges(state: State, changes: ObjectGroupChanges<ObjectHandle>): void {
  const req: { objectId: ObjectId; groups: ReadonlyArray<ObjectGroupId> }[] = [];
  for (const [h, groups] of changes) {
    const objectId = h.getObjectId();
    if (objectId) req.push({ objectId, groups });
  }
  const done = state.setObjectGroups(req);
  const cmd = composeCommands(done.map((d): Command => ({ kind: 'objectChanged', ...d })));
  if (cmd) state.pushCommand(cmd);
}

/** 今の選択でオブジェクトグループを作成できるか (メニューの有効 / 無効表示用)。 */
export function canMakeObjectGroup(state: State): boolean {
  return (
    planMakeObjectGroup(state.getActiveObjects(), members(state), newObjectGroupId()).kind === 'ok'
  );
}

/** 今の選択でオブジェクトグループを解除できるか (メニューの有効 / 無効表示用)。 */
export function canReleaseObjectGroup(state: State): boolean {
  return planReleaseObjectGroup(state.getActiveObjects(), members(state)).kind === 'ok';
}

export function makeObjectGroup(state: State, ui: UIPort): void {
  const plan = planMakeObjectGroup(state.getActiveObjects(), members(state), newObjectGroupId());
  switch (plan.kind) {
    case 'too-few':
      ui.showToast('オブジェクトグループにまとめるオブジェクトを 2 つ以上選択してください', true);
      return;
    case 'already-grouped':
      ui.showToast('選択はすでに 1 つのオブジェクトグループです', true);
      return;
    case 'ok':
      applyChanges(state, plan.changes);
      return;
  }
}

export function releaseObjectGroup(state: State, ui: UIPort): void {
  const plan = planReleaseObjectGroup(state.getActiveObjects(), members(state));
  if (plan.kind === 'no-group') {
    ui.showToast('解除できるオブジェクトグループが選択されていません', true);
    return;
  }
  applyChanges(state, plan.changes);
}
