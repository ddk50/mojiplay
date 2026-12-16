// グループ化 / グループ解除 (Edit メニュー / Ctrl+G / Ctrl+Shift+G)。
//
// 役割分担 (複製 = duplicate-selection.ts と同型):
//   - core/object-groups.ts … 規則 (どの object の groups をどう書き換えるか)
//   - State (canvas Gateway) … 選択 / 全 object の所属読み取り、data.groups の書き換え
//   - ここ (use case)        … 手順の組み立て、history への push、トースト
//
// グループは data.groups (入れ子スタック) で表し、fabric.Group は使わない。
// アトム (最終単位) は canvas 上の 1 object で、解除してもそれ以上はばらさない。

import type { State, ObjectHandle } from '../../core/state-interface';
import type { UIPort } from '../ui-port-interface';
import type { Command } from '../../core/history/types';
import type { ObjectId } from '../../core/object-id';
import { composeCommands } from '../../core/history/compose';
import {
  planGroup,
  planUngroup,
  type GroupChanges,
  type GroupMember,
} from '../../core/object-groups';
import { generateGroupId, type GroupId } from '../../core/group-id';

function members(state: State): GroupMember<ObjectHandle>[] {
  return state.getAllObjects().map((h) => ({ key: h, groups: h.getGroupPath() }));
}

/** 計画の結果を State に書き込み、objectChanged の束を 1 履歴として push。 */
function applyChanges(state: State, changes: GroupChanges<ObjectHandle>): void {
  const req: { objectId: ObjectId; groups: ReadonlyArray<GroupId> }[] = [];
  for (const [h, groups] of changes) {
    const objectId = h.getObjectId();
    if (objectId) req.push({ objectId, groups });
  }
  const done = state.setObjectGroups(req);
  const cmd = composeCommands(done.map((d): Command => ({ kind: 'objectChanged', ...d })));
  if (cmd) state.pushCommand(cmd);
}

/** 今の選択でグループ化できるか (右クリックメニューの有効 / 無効表示用)。 */
export function canGroupSelection(state: State): boolean {
  return planGroup(state.getActiveObjects(), members(state), generateGroupId()).kind === 'ok';
}

/** 今の選択でグループ解除できるか (右クリックメニューの有効 / 無効表示用)。 */
export function canUngroupSelection(state: State): boolean {
  return planUngroup(state.getActiveObjects(), members(state)).kind === 'ok';
}

export function groupSelection(state: State, ui: UIPort): void {
  const plan = planGroup(state.getActiveObjects(), members(state), generateGroupId());
  switch (plan.kind) {
    case 'too-few':
      ui.showToast('グループ化するオブジェクトを 2 つ以上選択してください', true);
      return;
    case 'already-grouped':
      ui.showToast('選択はすでに 1 つのグループです', true);
      return;
    case 'ok':
      applyChanges(state, plan.changes);
      return;
  }
}

export function ungroupSelection(state: State, ui: UIPort): void {
  const plan = planUngroup(state.getActiveObjects(), members(state));
  if (plan.kind === 'no-group') {
    ui.showToast('解除できるグループが選択されていません', true);
    return;
  }
  applyChanges(state, plan.changes);
}
