// 選択中アンカーを world delta で剛体移動して history に push する (白矢印 / 投げ縄の
// 矢印キー移動で共有)。旧 SelectCharTool.moveSelectedAnchorsBy を抽出。

import { worldDeltaToPathLocalDelta } from '../../core/path/coords';
import type { State } from '../../core/state-interface';
import type { AnchorSelection } from './anchor-selection';

/** @returns 動かしたら true。選択ゼロ / active path 無しなら何もせず false。 */
export function moveSelectedAnchors(
  state: State,
  selection: AnchorSelection,
  worldDx: number,
  worldDy: number,
): boolean {
  if (selection.size === 0) return false;
  const path = state.getActivePath();
  if (!path) return false;

  const before = path.captureForHistory();
  const snapshot = path.snapshot();
  const localDelta = worldDeltaToPathLocalDelta({ x: worldDx, y: worldDy }, snapshot.pathMatrix);

  let updated = snapshot.path;
  for (const idx of selection.values()) {
    updated = updated.moveAnchor(idx, localDelta.x, localDelta.y);
  }
  path.setPath(updated);
  path.finalizeEdit();
  state.requestRerender();

  const after = path.captureForHistory();
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    state.pushCommand({ kind: 'objectChanged', objectId: path.getId(), before, after });
  }
  return true;
}
