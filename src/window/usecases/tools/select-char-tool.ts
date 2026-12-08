// 白矢印 (Direct Selection) ツール。
//
// 役割:
//   - アウトライン化済 fabric.Path のアンカー / ベジェハンドルを掴んでドラッグ移動
//   - スムーズポイント (2 本のハンドルが一直線) のハンドルは、反対側も一直線を保つよう
//     回転して追従する (長さはそのまま、Illustrator と同じ)。Alt+ドラッグで連動を切る
//   - アンカーの複数選択: Shift+クリック、または何も無い所からのドラッグで範囲選択
//     (marquee、Shift で追加)。選択中アンカーのどれかを掴んで動かすと全部まとめて動く
//   - 何にもヒットしない時はホストの選択 (= パス全体ドラッグ) に道を譲る
//   - ホバー時にアンカー/ハンドル上ならカーソルを切替
//   - パス全体ドラッグ中はグリッドスナップ (Alt で一時バイパス、GridSnap を黒矢印と共有)
//
// 入力 (PointerInput) は core/tools/tool-interface.ts、State / PathHandle は
// core/state.ts で抽象化されており、本クラスは fabric / DOM を一切知らない。
// テストは FakePathHandle と FakeState を渡すだけで全挙動を検証可能。
//
// 中間ドラッグ更新は path.setPath() で頻繁に呼び、bbox 再計算は
// pointerUp で 1 回だけ path.finalizeEdit() を呼ぶ (コスト集約)。

import type { Point, HandleRef } from '../../core/path/types';
import { Path } from '../../core/path/path';
import { worldDeltaToPathLocalDelta } from '../../core/path/coords';
import { isSmoothAt, rotateOppositeHandle } from '../../core/path/smooth-handle';
import {
  anchorsInScreenRect,
  computeOverlayLayout,
  hitTestAnchorAt,
  hitTestHandleAt,
  type ScreenRect,
} from '../../core/path/overlay-layout';
import type {
  Tool,
  ToolDescriptor,
  PointerInput,
  PointerHandled,
  MovingTarget,
  CanvasMouseDownInput,
} from './tool-interface';
import type { State, PathHandle } from '../../core/state-interface';
import type { ObjectSnapshot } from '../../core/history/types';
import selectCharToolIcon from './icons/select-char-tool.svg';
import selectCharCursor from './icons/select-char-cursor.svg';
import { GridSnap } from './grid-snap';

type SelectCharDragState =
  | {
      // 1 個 or 複数アンカーを同時に剛体移動。selectedAnchors 全件を動かす。
      readonly kind: 'anchors';
      readonly anchorIndices: ReadonlyArray<number>;
      readonly startWorld: Point;
      // pointerDown 時点の Path snapshot。pointerMove の度に「累積 delta を
      // original から再適用」するモデル。これにより Shift 軸ロックの mid-drag
      // 切替が破綻せず、浮動小数点の累積誤差も防げる。
      readonly originalPath: Path;
    }
  | {
      readonly kind: 'handle';
      readonly handle: HandleRef;
      readonly startWorld: Point;
      readonly originalPath: Path;
      // ドラッグ開始時にスムーズポイントだった場合の反対側ハンドル (連動先)。
      // コーナーポイント / 長さ 0 のハンドルなら null (= 掴んだハンドルだけ動く)。
      // 連動するかは移動のたびに Alt で決める (途中で押しても離しても破綻しない)。
      readonly link: {
        readonly opposite: HandleRef;
        readonly anchor: Point;
        readonly oppositeOriginal: Point;
      } | null;
    }
  | {
      // 範囲選択 (marquee)。スクリーン座標で矩形を持ち、囲んだアンカーを選択する。
      // パスは変更しないので history には乗らない (選択は camera 層)。
      readonly kind: 'marquee';
      readonly startScreen: { readonly x: number; readonly y: number };
      current: { x: number; y: number };
      // Shift 開始なら開始時の選択に追加 (baseSelection = 開始時の選択)、そうでなければ置き換え
      readonly additive: boolean;
      readonly baseSelection: ReadonlySet<number>;
    };

// これ未満の移動で離したら「ドラッグ」ではなく「空きエリアのクリック」とみなす (screen px)
const MARQUEE_CLICK_TOLERANCE = 3;

export class SelectCharTool implements Tool {
  readonly descriptor: ToolDescriptor = {
    id: 'select-char',
    label: '文字選択/カーニング (白矢印)',
    iconSvg: selectCharToolIcon,
    cursor: { kind: 'svg', svg: selectCharCursor, hotX: 6, hotY: 3 },
  };

  private drag: SelectCharDragState | null = null;
  private dragPath: PathHandle | null = null;
  // History 用: drag 開始時の snapshot を保持し、drag 終了時に Command を構築する
  private beforeSnapshot: ObjectSnapshot | null = null;
  // 永続的なアンカー選択状態 (drag 開始/終了で消えない、shift クリックで蓄積)。
  // 起点パスが切り替わったとき (object 切替 / 選択クリア) は app.ts 側から
  // clearSelectedAnchors() を呼んで明示的にリセットする。
  private selectedAnchors: Set<number> = new Set();

  /** @param snap 黒矢印と共有するグリッドスナップ (設定はサイドバーから GridSnap に入る)。 */
  constructor(private readonly snap: GridSnap = new GridSnap()) {}

  isDragging(): boolean {
    return this.drag !== null;
  }

  /** 範囲選択中の矩形 (screen 座標)。AnchorOverlayPresenter が描画する。非ドラッグ時は null。 */
  getMarqueeRect(): ScreenRect | null {
    if (this.drag?.kind !== 'marquee') return null;
    const { startScreen: s, current: c } = this.drag;
    return { x0: s.x, y0: s.y, x1: c.x, y1: c.y };
  }

  // 現在選択中のアンカー index 集合。app.ts の drawAnchorOverlay が
  // 選択中アンカーを別色で描画するために参照する。
  getSelectedAnchorIndices(): ReadonlySet<number> {
    return this.selectedAnchors;
  }

  clearSelectedAnchors(): void {
    this.selectedAnchors.clear();
  }

  /**
   * 選択中の全アンカーを world delta (worldDx, worldDy) で剛体移動 + history
   * に push。矢印キー操作のエントリポイント。選択が空ならノーオペ。
   */
  moveSelectedAnchorsBy(state: State, worldDx: number, worldDy: number): void {
    if (this.selectedAnchors.size === 0) return;
    const path = state.getActivePath();
    if (!path) return;

    const before = path.captureForHistory();
    const snapshot = path.snapshot();
    const localDelta = worldDeltaToPathLocalDelta({ x: worldDx, y: worldDy }, snapshot.pathMatrix);

    let updated = snapshot.path;
    for (const idx of this.selectedAnchors) {
      updated = updated.moveAnchor(idx, localDelta.x, localDelta.y);
    }
    path.setPath(updated);
    path.finalizeEdit();
    state.requestRerender();

    const after = path.captureForHistory();
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      state.pushCommand({
        kind: 'objectChanged',
        objectId: path.getId(),
        before,
        after,
      });
    }
  }

  onActivate(_state: State): void {
    /* no-op */
  }

  onDeactivate(state: State): void {
    this.drag = null;
    this.dragPath = null;
    this.beforeSnapshot = null;
    this.selectedAnchors.clear();
    state.setCursor('');
  }

  onPointerDown(e: PointerInput, state: State): PointerHandled {
    const path = state.getActivePath();
    if (!path) return 'pass';

    const snapshot = path.snapshot();
    const layout = computeOverlayLayout(snapshot, state.getViewportMatrix());

    // ハンドルを優先 (アンカーと重なって見える事があるため)。ハンドルは常に
    // 単独 drag (= 複数選択非対応)。
    const hitHandle = hitTestHandleAt(layout, e.screenX, e.screenY);
    if (hitHandle) {
      this.drag = {
        kind: 'handle',
        handle: hitHandle.handle,
        startWorld: { x: e.worldX, y: e.worldY },
        originalPath: snapshot.path,
        link: findSmoothLink(
          snapshot.path,
          hitHandle.anchorIndex,
          hitHandle.which,
          hitHandle.handle,
        ),
      };
      this.dragPath = path;
      this.beforeSnapshot = path.captureForHistory();
      return 'consumed';
    }

    const aIdx = hitTestAnchorAt(layout, e.screenX, e.screenY);
    if (aIdx >= 0) {
      // アンカー選択 semantic:
      //  - shift: クリックしたアンカーを selectedAnchors に toggle
      //  - 通常 + 未選択: 既存選択をクリアし、クリックしたアンカー 1 個だけ選択
      //  - 通常 + 既選択: 選択を維持 (= 複数選択された状態のまま drag に入れる)
      if (e.shiftKey) {
        if (this.selectedAnchors.has(aIdx)) {
          this.selectedAnchors.delete(aIdx);
        } else {
          this.selectedAnchors.add(aIdx);
        }
      } else if (!this.selectedAnchors.has(aIdx)) {
        this.selectedAnchors.clear();
        this.selectedAnchors.add(aIdx);
      }

      // shift 操作で「クリックしたアンカーが解除された」ケースは drag を起こさない
      // (= ユーザは選択解除しただけで動かす意図は無い)。
      if (!this.selectedAnchors.has(aIdx)) {
        state.requestRerender();
        return 'consumed';
      }

      this.drag = {
        kind: 'anchors',
        anchorIndices: [...this.selectedAnchors],
        startWorld: { x: e.worldX, y: e.worldY },
        originalPath: snapshot.path,
      };
      this.dragPath = path;
      this.beforeSnapshot = path.captureForHistory();
      state.requestRerender();
      return 'consumed';
    }

    // 何も無い所 (どのオブジェクトの bbox にも入らない) → 範囲選択を開始。
    // ドラッグせずに離したら pointerUp で「空きエリアのクリック」として扱う。
    if (!state.isObjectAt(e.worldX, e.worldY)) {
      this.drag = {
        kind: 'marquee',
        startScreen: { x: e.screenX, y: e.screenY },
        current: { x: e.screenX, y: e.screenY },
        additive: e.shiftKey,
        baseSelection: e.shiftKey ? new Set(this.selectedAnchors) : new Set(),
      };
      this.dragPath = path;
      return 'consumed';
    }

    // パス本体 / 他のオブジェクトの上: shift なら選択保持、通常なら選択クリア。
    // どちらでも 'pass' を返してパス全体ドラッグ / fabric の選択に道を譲る。
    if (!e.shiftKey && this.selectedAnchors.size > 0) {
      this.selectedAnchors.clear();
      state.requestRerender();
    }
    return 'pass';
  }

  onPointerMove(e: PointerInput, state: State): void {
    if (this.drag?.kind === 'marquee' && this.dragPath) {
      this.drag.current = { x: e.screenX, y: e.screenY };
      // ドラッグ中も囲んだアンカーを即座に選択表示 (離す前に結果が見える)
      const layout = computeOverlayLayout(this.dragPath.snapshot(), state.getViewportMatrix());
      this.selectedAnchors = new Set([
        ...this.drag.baseSelection,
        ...anchorsInScreenRect(layout, this.getMarqueeRect()!),
      ]);
      state.requestRerender();
      return;
    }
    const drag = this.drag;
    if (drag && drag.kind !== 'marquee' && this.dragPath) {
      const path = this.dragPath;
      const snapshot = path.snapshot();
      const cumWorldDx = e.worldX - drag.startWorld.x;
      const cumWorldDy = e.worldY - drag.startWorld.y;
      const cumLocal = worldDeltaToPathLocalDelta(
        { x: cumWorldDx, y: cumWorldDy },
        snapshot.pathMatrix,
      );

      // Shift ホールド中は累積デルタの dominant axis のみ適用 (横/縦制限)。
      // axis lock は毎フレーム再評価 — ユーザが drag 軌跡の方向を変えれば
      // 切り替わる (= 「Shift を一回押し続ければ常に水平方向に固定したい」
      // ような厳格な動作ではなく、Illustrator 風の「最も大きく動いた軸」)。
      let dxLocal = cumLocal.x;
      let dyLocal = cumLocal.y;
      if (e.shiftKey) {
        if (Math.abs(cumLocal.x) >= Math.abs(cumLocal.y)) {
          dyLocal = 0;
        } else {
          dxLocal = 0;
        }
      }

      // 累積 delta を original から再適用 (= 毎フレーム original snapshot 起点)。
      // この設計により Shift 軸ロックの mid-drag 切替で破綻しない。
      let updated: Path = drag.originalPath;
      if (drag.kind === 'anchors') {
        for (const idx of drag.anchorIndices) {
          updated = updated.moveAnchor(idx, dxLocal, dyLocal);
        }
      } else {
        updated = updated.moveHandle(drag.handle, dxLocal, dyLocal);
        // スムーズポイント: 反対側を一直線に保つ (Alt 押下中は連動しない = コーナー化)
        const link = drag.link;
        const moved = updated.handlePoint(drag.handle);
        if (link && !e.altKey && moved) {
          const target = rotateOppositeHandle(link.anchor, moved, link.oppositeOriginal);
          updated = updated.moveHandle(
            link.opposite,
            target.x - link.oppositeOriginal.x,
            target.y - link.oppositeOriginal.y,
          );
        }
      }
      path.setPath(updated);
      state.requestRerender();
      return;
    }

    // ── Hover cursor ────────────────────────────────────────────────
    const path = state.getActivePath();
    if (!path) {
      state.setCursor('');
      return;
    }
    const snapshot = path.snapshot();
    const layout = computeOverlayLayout(snapshot, state.getViewportMatrix());
    if (hitTestHandleAt(layout, e.screenX, e.screenY)) {
      state.setCursor('pointer');
    } else if (hitTestAnchorAt(layout, e.screenX, e.screenY) >= 0) {
      state.setCursor('move');
    } else {
      state.setCursor('');
    }
  }

  onPointerUp(e: PointerInput, state: State): void {
    if (this.drag?.kind === 'marquee') {
      const { startScreen, baseSelection, additive } = this.drag;
      this.drag = null;
      this.dragPath = null;
      const moved = Math.hypot(e.screenX - startScreen.x, e.screenY - startScreen.y);
      if (moved < MARQUEE_CLICK_TOLERANCE) {
        // ドラッグしていない = 空きエリアのクリック。従来どおり (fabric に渡していた頃と同じ)
        // 選択解除。Shift クリックなら選択を保持する。
        this.selectedAnchors = new Set(baseSelection);
        if (!additive) {
          this.selectedAnchors.clear();
          state.setActiveSelection([]);
        }
      }
      state.requestRerender();
      return;
    }
    if (!this.drag || !this.dragPath) return;
    const p = this.dragPath;
    const before = this.beforeSnapshot;
    this.drag = null;
    this.dragPath = null;
    this.beforeSnapshot = null;
    p.finalizeEdit();
    state.requestRerender();

    // History: anchor / handle drag が完了したら Command を push。
    // before/after が同一なら drag が ノーオペだったとみなして push しない。
    if (before) {
      const after = p.captureForHistory();
      if (JSON.stringify(after) !== JSON.stringify(before)) {
        state.pushCommand({
          kind: 'objectChanged',
          objectId: p.getId(),
          before,
          after,
        });
      }
    }
  }

  onObjectMoving(target: MovingTarget, e: { altKey: boolean }, _state: State): void {
    this.snap.apply(target, e);
  }

  onSelectionChanged(_state: State): void {
    /* no-op */
  }
  onCanvasMouseDown(_e: CanvasMouseDownInput, _state: State): void {
    /* no-op */
  }
}

/**
 * 掴んだハンドルの反対側ハンドルを探し、スムーズポイント (一直線) なら連動先として返す。
 * Q の制御点は前後のアンカーで共有なので対象外 (アウトラインは C に正規化済みで通常出ない)。
 */
function findSmoothLink(
  path: Path,
  anchorIndex: number,
  which: 'in' | 'out',
  dragged: HandleRef,
): { opposite: HandleRef; anchor: Point; oppositeOriginal: Point } | null {
  const anchor = path.anchors().at(anchorIndex);
  if (!anchor) return null;
  const opposite = which === 'in' ? anchor.outgoingHandle : anchor.incomingHandle;
  if (!opposite || opposite.kind === 'Q-c' || dragged.kind === 'Q-c') return null;
  const draggedPt = path.handlePoint(dragged);
  const oppositePt = path.handlePoint(opposite);
  if (!draggedPt || !oppositePt) return null;
  if (!isSmoothAt(anchor.point, draggedPt, oppositePt)) return null;
  return { opposite, anchor: anchor.point, oppositeOriginal: oppositePt };
}
