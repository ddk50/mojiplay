// 投げ縄ツール (Illustrator の Lasso 相当)。outline 化済 path のアンカーを自由曲線で囲って
// 選択する。**選択するだけ** で、移動は白矢印 (ドラッグ) か矢印キーで行う。
//
//   - アンカー選択は白矢印と共有 (AnchorSelection)。投げ縄 → 白矢印に持ち替えても残る
//   - 矢印キーで選択中アンカーを動かせる (nudge)
//   - Shift+ドラッグで既存の選択に追加、通常は置き換え
//   - ドラッグせずにクリックしたら (Shift なしなら) アンカー選択を解除。path の選択は残す
//     (続けて投げ縄し直せるように)
//   - 事前に path を選んでいなくてよい: 囲んだアンカーを持つ path を自動で active にする。
//     アンカー選択は 1 path 分だけ (複数 path にまたがる選択は前提外、selectTarget 参照)
//
// 選択は camera 層なので history には積まない。fabric / DOM は知らない。

import type { Point } from '../../core/path/types';
import { anchorsInScreenPolygon, computeOverlayLayout } from '../../core/path/overlay-layout';
import type {
  Tool,
  ToolDescriptor,
  AnchorOverlayView,
  PointerInput,
  PointerHandled,
  MovingTarget,
  CanvasMouseDownInput,
} from './tool-interface';
import type { State, PathHandle } from '../../core/state-interface';
import type { ObjectId } from '../../core/object-id';
import { AnchorSelection } from './anchor-selection';
import { moveSelectedAnchors } from './move-selected-anchors';
import lassoToolIcon from './icons/lasso-tool.svg';
import lassoCursor from './icons/lasso-cursor.svg';

interface LassoDragState {
  // screen 座標の軌跡 (最後の点 → 最初の点を暗黙に結んで閉じる)
  readonly points: Point[];
  // Shift 開始なら開始時の選択に追加、そうでなければ置き換え (空から)。
  // baseSelection は開始時の active path (basePathId) のアンカー番号なので、投げ縄の結果
  // 別の path に移ったら使わない。
  readonly additive: boolean;
  readonly basePathId: ObjectId | null;
  readonly baseSelection: ReadonlySet<number>;
}

// これ未満の移動で離したら「ドラッグ」ではなく「クリック」とみなす (screen px)。
// 白矢印の範囲選択と同じ値。
const CLICK_TOLERANCE = 3;
// 軌跡の点を間引く距離 (screen px)。マウスの mousemove 1 回ごとに積むと点が無駄に多い
const MIN_POINT_SPACING = 2;

export class LassoTool implements Tool {
  readonly descriptor: ToolDescriptor = {
    id: 'lasso',
    label: '投げ縄 (アンカーを囲って選択)',
    iconSvg: lassoToolIcon,
    // クリック点 = 縄の先端 (左下)
    cursor: { kind: 'svg', svg: lassoCursor, hotX: 2, hotY: 22 },
  };

  private drag: LassoDragState | null = null;

  /** @param selectedAnchors 白矢印と共有するアンカー選択。 */
  constructor(private readonly selectedAnchors: AnchorSelection = new AnchorSelection()) {}

  isDragging(): boolean {
    return this.drag !== null;
  }

  getAnchorOverlay(): AnchorOverlayView {
    return {
      selectedAnchors: this.selectedAnchors.values(),
      // なぞった軌跡だけ見せる (始点と今の位置を結ぶ線は描かない、Illustrator 同様)
      selectionOutline: this.drag ? { points: this.drag.points, closed: false } : null,
    };
  }

  onActivate(_state: State): void {
    /* no-op */
  }

  onDeactivate(state: State): void {
    this.drag = null;
    state.setCursor('');
  }

  onPointerDown(e: PointerInput, state: State): PointerHandled {
    this.drag = {
      points: [{ x: e.screenX, y: e.screenY }],
      additive: e.shiftKey,
      basePathId: state.getActivePath()?.getId() ?? null,
      baseSelection: e.shiftKey ? new Set(this.selectedAnchors.values()) : new Set(),
    };
    return 'consumed';
  }

  onPointerMove(e: PointerInput, state: State): void {
    const drag = this.drag;
    if (!drag) return; // hover は何もしない (カーソルはツールの基本カーソルのまま)
    const last = drag.points[drag.points.length - 1];
    if (Math.hypot(e.screenX - last.x, e.screenY - last.y) < MIN_POINT_SPACING) return;
    drag.points.push({ x: e.screenX, y: e.screenY });
    // ドラッグ中も囲んだアンカーを即座に選択表示 (離す前に結果が見える)
    this.updateSelection(drag, state);
    state.requestRerender();
  }

  private updateSelection(drag: LassoDragState, state: State): void {
    const target = selectTarget(state, drag.points, drag.basePathId);
    if (!target) {
      // どの path のアンカーも囲んでいない: active path はそのまま、選択は開始時に戻す
      const activeId = state.getActivePath()?.getId() ?? null;
      this.selectedAnchors.replace(activeId === drag.basePathId ? drag.baseSelection : []);
      return;
    }
    const targetId = target.path.getId();
    if (targetId !== state.getActivePath()?.getId()) {
      // path を active に切り替える。selection イベントで CanvasInputController が
      // アンカー選択をクリアするので、選択の置き換えは必ずこの後
      state.selectObjectsById([targetId]);
    }
    const base = targetId === drag.basePathId ? drag.baseSelection : [];
    this.selectedAnchors.replace([...base, ...target.anchors]);
  }

  onPointerUp(e: PointerInput, state: State): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    const start = drag.points[0];
    const isClick =
      drag.points.length < 3 &&
      Math.hypot(e.screenX - start.x, e.screenY - start.y) < CLICK_TOLERANCE;
    if (isClick) {
      // クリック = アンカー選択の解除 (Shift クリックなら保持)
      this.selectedAnchors.replace(drag.additive ? drag.baseSelection : []);
    }
    state.requestRerender();
  }

  /** 矢印キー: 選択中アンカーを動かす (Illustrator 同様、投げ縄のままでも動かせる)。 */
  nudge(worldDx: number, worldDy: number, state: State): boolean {
    return moveSelectedAnchors(state, this.selectedAnchors, worldDx, worldDy);
  }

  onObjectMoving(_t: MovingTarget, _e: { altKey: boolean }, _state: State): void {
    /* no-op (このモードでは object は動かない) */
  }
  onSelectionChanged(_state: State): void {
    /* no-op */
  }
  onCanvasMouseDown(_e: CanvasMouseDownInput, _state: State): void {
    /* no-op */
  }
}

/**
 * 投げ縄で囲んだアンカーを持つ path を 1 つ選ぶ (アンカー選択は 1 path 分が前提)。
 *   1. ドラッグ開始時に active だった path (preferredId) のアンカーを 1 つでも囲んでいれば、それ
 *      (選んでおいた文字を囲み直しているのに、隣の文字へ跳ねない)
 *   2. そうでなければ、囲んだアンカーが最も多い path。同数なら手前 (重なり順で後) の path
 *   3. どれも囲んでいなければ null
 * 判定は「今の軌跡」だけで決まる (ドラッグ途中で一時的に移った path は優先しない)。
 */
function selectTarget(
  state: State,
  polygon: ReadonlyArray<Point>,
  preferredId: ObjectId | null,
): { path: PathHandle; anchors: number[] } | null {
  const vp = state.getViewportMatrix();
  let preferred: { path: PathHandle; anchors: number[] } | null = null;
  let best: { path: PathHandle; anchors: number[] } | null = null;
  for (const path of state.getOutlinedPaths()) {
    const anchors = anchorsInScreenPolygon(computeOverlayLayout(path.snapshot(), vp), polygon);
    if (anchors.length === 0) continue;
    if (path.getId() === preferredId) preferred = { path, anchors };
    if (!best || anchors.length >= best.anchors.length) best = { path, anchors };
  }
  return preferred ?? best;
}
