// 選択中 object へのプロパティ一括適用 (サイドバーのフォント / 色 / 回転から呼ばれる)。
//
//   - 単体選択: そのまま当てる (angle も絶対値)
//   - 複数選択 + angle: 選択全体を 1 つの群として外接矩形の中心周りに angle 度「相対」回転
//     (マウスでの回転と同じ感覚。適用のたびに入力角度ぶん回る)。他の props は各 object に当てる
//
// 役割分担 (複製 = menu/duplicate-selection.ts と同型):
//   - core/rotate-selection.ts … 回転の幾何 (pivot / 点の回転 / 角度の正規化)
//   - State (canvas Gateway)   … 世界座標の幾何の取得と、props の適用 (before/after snapshot)
//   - ここ (use case)          … 何をどう変えるかの組み立てと history への push
//
// snapshot は State が世界座標で撮る (複数選択中の相対座標で撮ると、取り消しで別の位置に
// 戻ってしまう)。

import type { State, SelectionProps, ObjectPropsChange } from '../core/state-interface';
import type { ObjectId } from '../core/object-id';
import type { Command } from '../core/history/types';
import { composeCommands } from '../core/history/compose';
import { selectionPivot, rotatePointAround, normalizeAngle } from '../core/rotate-selection';

export function applyPropsToSelection(state: State, props: SelectionProps): void {
  const geoms = state.getSelectedGeometries();
  if (geoms.length === 0) return;

  let changes: { objectId: ObjectId; props: ObjectPropsChange }[];
  if (props.angle !== undefined && geoms.length > 1) {
    const { angle: theta, ...style } = props;
    const pivot = selectionPivot(geoms.map((g) => g.bounds));
    changes = geoms.map((g) => ({
      objectId: g.objectId,
      // theta === 0 は幾何を触らない (浮動小数の誤差で「変化なし」判定が壊れるのを防ぐ)
      props:
        theta !== 0 && pivot
          ? {
              ...style,
              angle: normalizeAngle(g.angle + theta),
              center: rotatePointAround(g.center, pivot, theta),
            }
          : style,
    }));
  } else {
    changes = geoms.map((g) => ({ objectId: g.objectId, props }));
  }

  const done = state.setObjectProps(changes);
  const cmd = composeCommands(done.map((d): Command => ({ kind: 'objectChanged', ...d })));
  if (cmd) state.pushCommand(cmd);
}
