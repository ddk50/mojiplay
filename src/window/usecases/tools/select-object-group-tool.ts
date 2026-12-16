// 黒矢印 (SelectObjectGroup) ツール。
//
// 1 文字をクリック / marquee 範囲選択した時に、同じ最外のオブジェクトグループ (data.groups[0]) に
// 属する全オブジェクトに選択を自動展開する。これにより「オブジェクトグループ単位」が選択粒度になる
// (規則は core/object-groups.ts、作成 / 解除は usecases/menu/object-group.ts)。
//
// pointer 系イベント (down/move/up) はすべて no-op で、fabric の通常選択動作に
// 任せる。展開は selection:created / selection:updated 後に host が呼ぶ
// onSelectionChanged で行う。
//
// ドラッグ移動中はグリッドスナップ (白矢印と同じ GridSnap を共有、Alt で一時バイパス)。
//
// 中核ロジックは core/object-group-selection.ts の expandToOutermostObjectGroups (純粋関数)。
// 本クラスは host 越しに ObjectHandle の取得 / 設定を行うだけ。

import { expandToOutermostObjectGroups } from '../../core/object-group-selection';
import type {
  Tool,
  ToolDescriptor,
  AnchorOverlayView,
  PointerInput,
  PointerHandled,
  MovingTarget,
  CanvasMouseDownInput,
} from './tool-interface';
import type { State, ObjectHandle } from '../../core/state-interface';
import selectObjectGroupToolIcon from './icons/select-object-group-tool.svg';
import selectObjectGroupCursor from './icons/select-object-group-cursor.svg';
import { GridSnap } from './grid-snap';

export class SelectObjectGroupTool implements Tool {
  readonly descriptor: ToolDescriptor = {
    id: 'select-object-group',
    label: 'オブジェクトグループ選択/移動 (黒矢印)',
    iconSvg: selectObjectGroupToolIcon,
    cursor: { kind: 'svg', svg: selectObjectGroupCursor, hotX: 6, hotY: 3 },
  };

  /** @param snap 白矢印と共有するグリッドスナップ。 */
  constructor(private readonly snap: GridSnap = new GridSnap()) {}

  onActivate(_state: State): void {
    /* no-op */
  }
  onDeactivate(_state: State): void {
    /* no-op */
  }

  onPointerDown(_e: PointerInput, _state: State): PointerHandled {
    return 'pass';
  }
  onPointerMove(_e: PointerInput, _state: State): void {
    /* no-op */
  }
  onPointerUp(_e: PointerInput, _state: State): void {
    /* no-op */
  }

  isDragging(): boolean {
    return false;
  }

  onObjectMoving(target: MovingTarget, e: { altKey: boolean }, _state: State): void {
    this.snap.apply(target, e);
  }
  onCanvasMouseDown(_e: CanvasMouseDownInput, _state: State): void {
    /* no-op */
  }

  onSelectionChanged(state: State): void {
    const current = state.getActiveObjects();
    if (current.length === 0) return;

    const all = state.getAllObjects();
    const r = expandToOutermostObjectGroups(current, all, (o: ObjectHandle) =>
      o.getOutermostObjectGroupId(),
    );

    // 既に完全展開済みなら setActiveSelection を呼ばない (selection:updated の
    // 再帰発火を防ぐ)。
    if (r.alreadyExpanded) return;
    state.setActiveSelection(r.expanded);
  }

  getAnchorOverlay(): AnchorOverlayView | null {
    return null; // アンカーを扱わない
  }

  nudge(_worldDx: number, _worldDy: number, _state: State): boolean {
    return false; // object の矢印キー移動は未対応
  }
}
