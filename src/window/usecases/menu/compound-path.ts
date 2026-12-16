// 複合パスを解除 / 作成 (Edit メニュー / 右クリック / Ctrl+Alt+Shift+8 / Ctrl+8)。
//
// 用語 (CLAUDE.md「用語」): 複合パス = 輪郭をまとめた 1 つのオブジェクト (アウトライン化した
// 文字 1 つ = 複合パス 1 本、輪郭が 1 本でも)。オブジェクトグループ (複数のオブジェクトの束、
// object-group.ts) とは別の概念。
//
// 解除: 複合パスを部品 (外側の輪郭 + その穴) ごとの別の複合パスに分ける。
//       「ガ」→「カ」の部分 + 濁点の点。「あ」「B」の穴は外側と一緒に残る (塗りつぶれない)。
//       部品は元の複合パスと同じオブジェクトグループに属したまま (= オブジェクトグループの
//       解除とは別の操作)。
// 作成: 選んだ複合パスを 1 本の複合パスにまとめる。入れ子になった輪郭は穴になる。
//       一番奥 (重なり順) の複合パスの色・変形・data を引き継ぐ (Illustrator と同じ)。
//
// 役割分担 (オブジェクトグループ = object-group.ts と同型):
//   - core/path/compound.ts … 規則 (部品への分け方 / 輪郭の向きのそろえ方)
//   - State                 … 世界座標を保ったコマンド差し替え / 部品の追加 / 削除 / 選択
//   - ここ (use case)       … 座標系の変換、手順の組み立て、history への push、トースト

import type { State, PathHandle } from '../../core/state-interface';
import type { UIPort } from '../ui-port-interface';
import type { Command } from '../../core/history/types';
import { newObjectId, type ObjectId } from '../../core/object-id';
import { composeCommands } from '../../core/history/compose';
import { splitIntoRegions, composeCompound, mapCommandPoints } from '../../core/path/compound';
import { applyMatrix, invertMatrix } from '../../core/path/coords';
import { commonObjectGroupPath } from '../../core/object-groups';

/** 選択中の複合パス (重なり順: 奥 → 手前) と、選択全体の件数。 */
function selectedPaths(state: State): { paths: PathHandle[]; selectedCount: number } {
  const selected = new Set(state.getActiveObjects().map((h) => h.getObjectId()));
  const paths = state.getOutlinedPaths().filter((p) => selected.has(p.getId()));
  return { paths, selectedCount: selected.size };
}

/** 部品に分けられる複合パス (部品 2 個以上) と、その部品のコマンド列。 */
function splittable(state: State) {
  return selectedPaths(state)
    .paths.map((p) => ({ id: p.getId(), regions: splitIntoRegions(p.snapshot().path.commands) }))
    .filter((x) => x.regions.length >= 2);
}

/** 今の選択で複合パスを解除できるか (メニューの有効 / 無効表示用)。 */
export function canReleaseCompoundPath(state: State): boolean {
  return splittable(state).length > 0;
}

/** 今の選択で複合パスを作成できるか: アウトライン化済みパスだけを 2 つ以上選んでいる。 */
export function canMakeCompoundPath(state: State): boolean {
  const { paths, selectedCount } = selectedPaths(state);
  return paths.length >= 2 && paths.length === selectedCount;
}

export function releaseCompoundPath(state: State, ui: UIPort): void {
  const targets = splittable(state);
  if (targets.length === 0) {
    ui.showToast(
      '解除できる複合パスが選択されていません (アウトライン化した文字を選んでください)',
      true,
    );
    return;
  }

  const cmds: Command[] = [];
  const resultIds: ObjectId[] = [];
  for (const { id, regions } of targets) {
    // 1 個目の部品は元のオブジェクトに残し (ID を保つ)、残りを新しいオブジェクトにする
    const [first, ...rest] = regions;
    const changed = state.replacePathCommands(id, first);
    if (!changed) continue;
    cmds.push({ kind: 'objectChanged', objectId: id, ...changed });
    resultIds.push(id);
    const added = state.addPathPieces(
      id,
      rest.map((commands) => ({ objectId: newObjectId(), commands })),
    );
    for (const after of added) {
      cmds.push({ kind: 'objectCreated', objectId: after.data.objectId, after });
      resultIds.push(after.data.objectId);
    }
  }

  state.selectObjectsById(resultIds);
  const cmd = composeCommands(cmds);
  if (cmd) state.pushCommand(cmd);
}

export function makeCompoundPath(state: State, ui: UIPort): void {
  if (!canMakeCompoundPath(state)) {
    ui.showToast('複合パス (アウトライン化した文字) だけを 2 つ以上選択してください', true);
    return;
  }
  const objectGroupPaths = state.getActiveObjects().map((h) => h.getObjectGroupPath());
  const [target, ...others] = selectedPaths(state).paths;
  const t = target.snapshot();
  const worldToTarget = invertMatrix(t.pathMatrix);

  // 全複合パスの輪郭を target のローカル座標 (pathOffset 込み) に写して 1 本にする。
  // ローカル → 世界は pathMatrix·(pt - pathOffset)。
  const combined = [target, ...others].flatMap((p) => {
    const s = p.snapshot();
    return mapCommandPoints(s.path.commands, (pt) => {
      const world = applyMatrix(
        { x: pt.x - s.pathOffset.x, y: pt.y - s.pathOffset.y },
        s.pathMatrix,
      );
      const local = applyMatrix(world, worldToTarget);
      return { x: local.x + t.pathOffset.x, y: local.y + t.pathOffset.y };
    });
  });

  const targetId = target.getId();
  const changed = state.replacePathCommands(targetId, composeCompound(combined));
  if (!changed) return;
  const removed = state.removeObjectsById(others.map((p) => p.getId()));
  // 全員が共有していた外側のオブジェクトグループにだけ残る
  const [regrouped] = state.setObjectGroups([
    { objectId: targetId, groups: commonObjectGroupPath(objectGroupPaths) },
  ]);

  state.selectObjectsById([targetId]);
  const cmd = composeCommands([
    {
      kind: 'objectChanged',
      objectId: targetId,
      before: changed.before,
      after: regrouped?.after ?? changed.after,
    },
    ...removed.map((before): Command => ({
      kind: 'objectDeleted',
      objectId: before.data.objectId,
      before,
    })),
  ]);
  if (cmd) state.pushCommand(cmd);
}
