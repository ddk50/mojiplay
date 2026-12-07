// アンカー / ハンドルマーカーの contextTop 描画 (= Presenter)。
//
// select-char (白矢印) / pen-add / pen-remove モードで outline 化済 fabric.Path が
// active なときに、アンカー (正方形) と ベジェハンドル (○ + 線) を描画する。
// 元々 app.ts の drawAnchorOverlay 関数だったロジックをここに集約。
//
// 設計判断:
//   - AnchorOverlayPresenter が fabric の after:render を **自分で購読** して描画する
//     (内→外は Presenter の self-wiring。Controller は関与しない)。
//   - DPI スケーリング: contextTop は retina 対応のため canvas.getRetinaScaling() を
//     掛ける必要あり (詳細は CLAUDE.md「DPI スケーリング」)。

import type { State } from '../core/state-interface';
import type { SelectCharTool } from '../usecases/tools/select-char-tool';
import { computeOverlayLayout } from '../core/path/overlay-layout';
import { getContextTop } from './fabric-internals';

export interface AnchorOverlayPresenterDeps {
  state: State;
  selectCharTool: SelectCharTool;
  canvas: fabric.Canvas;
}

export class AnchorOverlayPresenter {
  private readonly state: State;
  private readonly selectCharTool: SelectCharTool;
  private readonly canvas: fabric.Canvas;

  constructor(deps: AnchorOverlayPresenterDeps) {
    this.state = deps.state;
    this.selectCharTool = deps.selectCharTool;
    this.canvas = deps.canvas;
  }

  attach(): void {
    this.canvas.on('after:render', this.onAfterRender);
  }

  detach(): void {
    this.canvas.off('after:render', this.onAfterRender as never);
  }

  private readonly onAfterRender = (): void => {
    drawAnchorOverlay(this.state, this.selectCharTool, this.canvas);
  };
}

const ANCHOR_MARKER_PX = 7;
const ANCHOR_FILL = '#ffffff';
const ANCHOR_STROKE = '#0066ff';
// 選択中アンカーは塗り潰しを反転 (Illustrator 流: hollow → filled)。
const ANCHOR_SELECTED_FILL = '#0066ff';

const HANDLE_LINE_COLOR = '#0066ff';
const HANDLE_LINE_WIDTH = 1;
const HANDLE_CIRCLE_R = 4;
const HANDLE_FILL = '#ffffff';
const HANDLE_STROKE = '#0066ff';

// 白矢印の範囲選択 (marquee)。黒矢印の範囲選択 (drawing-screen の fabric.Canvas
// selectionColor / selectionBorderColor / selectionDashArray) と同じ見た目に揃える。
const MARQUEE_FILL = 'rgba(0, 102, 255, 0.08)';
const MARQUEE_STROKE = '#0066ff';
const MARQUEE_DASH = [5, 3];

export function drawAnchorOverlay(
  state: State,
  selectCharTool: SelectCharTool,
  canvas: fabric.Canvas,
): void {
  // 編集モードでなければ overlay 描画は不要。fabric は contextTop に範囲選択
  // (marquee) や free-drawing を描画するので、無条件 clearContext すると
  // それらが消えてしまう (回帰防止)。
  const mode = state.getCurrentMode();
  if (mode !== 'select-char' && mode !== 'pen-add' && mode !== 'pen-remove') return;
  const path = state.getActivePath();
  if (!path) return;
  const ctx = getContextTop(canvas);
  if (!ctx) return;
  canvas.clearContext(ctx);

  const snapshot = path.snapshot();
  const half = ANCHOR_MARKER_PX / 2;
  const layout = computeOverlayLayout(snapshot, state.getViewportMatrix());
  const aCache = layout.anchors;
  const hCache = layout.handles;

  ctx.save();
  const retina = canvas.getRetinaScaling();
  ctx.setTransform(retina, 0, 0, retina, 0, 0);

  // Pass 1: ハンドル線 (最背面)
  ctx.strokeStyle = HANDLE_LINE_COLOR;
  ctx.lineWidth = HANDLE_LINE_WIDTH;
  for (const h of hCache) {
    const anchor = aCache[h.anchorIndex];
    ctx.beginPath();
    ctx.moveTo(anchor.sx, anchor.sy);
    ctx.lineTo(h.sx, h.sy);
    ctx.stroke();
  }

  // Pass 2: ハンドル円
  ctx.fillStyle = HANDLE_FILL;
  ctx.strokeStyle = HANDLE_STROKE;
  ctx.lineWidth = 1;
  for (const h of hCache) {
    ctx.beginPath();
    ctx.arc(h.sx, h.sy, HANDLE_CIRCLE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Pass 3: アンカー四角 (最前面)。select-char モードでは選択中アンカーを
  // 塗り潰し色違いで描画 (= Illustrator 流の "filled = selected")。
  const selectedSet = mode === 'select-char' ? selectCharTool.getSelectedAnchorIndices() : null;
  ctx.strokeStyle = ANCHOR_STROKE;
  ctx.lineWidth = 1;
  for (const a of aCache) {
    ctx.fillStyle =
      selectedSet && selectedSet.has(a.anchorIndex) ? ANCHOR_SELECTED_FILL : ANCHOR_FILL;
    ctx.fillRect(a.sx - half, a.sy - half, ANCHOR_MARKER_PX, ANCHOR_MARKER_PX);
    ctx.strokeRect(a.sx - half, a.sy - half, ANCHOR_MARKER_PX, ANCHOR_MARKER_PX);
  }

  // Pass 4: 範囲選択の矩形 (select-char のドラッグ中のみ)
  const marquee = mode === 'select-char' ? selectCharTool.getMarqueeRect() : null;
  if (marquee) {
    const x = Math.min(marquee.x0, marquee.x1);
    const y = Math.min(marquee.y0, marquee.y1);
    const w = Math.abs(marquee.x1 - marquee.x0);
    const h = Math.abs(marquee.y1 - marquee.y0);
    ctx.fillStyle = MARQUEE_FILL;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = MARQUEE_STROKE;
    ctx.setLineDash(MARQUEE_DASH);
    // 0.5 ずらしで 1px の線をくっきり
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.setLineDash([]);
  }

  ctx.restore();
}
