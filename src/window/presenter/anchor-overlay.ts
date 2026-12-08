// アンカー / ハンドルマーカーの contextTop 描画 (= Presenter)。
//
// 現在のツールが getAnchorOverlay() で ViewModel (AnchorOverlayView) を返すとき、active な
// outline 化済 fabric.Path のアンカー (正方形) / ベジェハンドル (○ + 線) / 選択中アンカー /
// ドラッグ中の範囲選択の輪郭を描く。どのツールが何を出すかはツール側の責務で、ここは
// モードもツールの種類も知らない (ツールを足しても presenter は変わらない)。
//
// 設計判断:
//   - AnchorOverlayPresenter が fabric の after:render を **自分で購読** して描画する
//     (内→外は Presenter の self-wiring。Controller は関与しない)。
//   - DPI スケーリング: contextTop は retina 対応のため canvas.getRetinaScaling() を
//     掛ける必要あり (詳細は CLAUDE.md「DPI スケーリング」)。

import type { State, Mode } from '../core/state-interface';
import type { Tool } from '../usecases/tools/tool-interface';
import { computeOverlayLayout } from '../core/path/overlay-layout';
import { getContextTop } from './fabric-internals';

export interface AnchorOverlayPresenterDeps {
  state: State;
  tools: Record<Mode, Tool>;
  canvas: fabric.Canvas;
}

export class AnchorOverlayPresenter {
  private readonly state: State;
  private readonly tools: Record<Mode, Tool>;
  private readonly canvas: fabric.Canvas;

  constructor(deps: AnchorOverlayPresenterDeps) {
    this.state = deps.state;
    this.tools = deps.tools;
    this.canvas = deps.canvas;
  }

  attach(): void {
    this.canvas.on('after:render', this.onAfterRender);
  }

  detach(): void {
    this.canvas.off('after:render', this.onAfterRender as never);
  }

  private readonly onAfterRender = (): void => {
    drawAnchorOverlay(this.state, this.tools[this.state.getCurrentMode()], this.canvas);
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

// 範囲選択の輪郭 (白矢印の矩形 / 投げ縄)。黒矢印の範囲選択 (drawing-screen の fabric.Canvas
// selectionColor / selectionBorderColor / selectionDashArray) と同じ見た目に揃える。
const MARQUEE_FILL = 'rgba(0, 102, 255, 0.08)';
const MARQUEE_STROKE = '#0066ff';
const MARQUEE_DASH = [5, 3];

export function drawAnchorOverlay(state: State, tool: Tool, canvas: fabric.Canvas): void {
  // アンカーを扱わないツールなら描画しない。fabric は contextTop に範囲選択
  // (marquee) や free-drawing を描画するので、無条件 clearContext すると
  // それらが消えてしまう (回帰防止)。
  const view = tool.getAnchorOverlay();
  if (!view) return;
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

  // Pass 3: アンカー四角 (最前面)。選択中アンカーは塗り潰し色違い
  // (= Illustrator 流の "filled = selected")。
  ctx.strokeStyle = ANCHOR_STROKE;
  ctx.lineWidth = 1;
  for (const a of aCache) {
    ctx.fillStyle = view.selectedAnchors.has(a.anchorIndex) ? ANCHOR_SELECTED_FILL : ANCHOR_FILL;
    ctx.fillRect(a.sx - half, a.sy - half, ANCHOR_MARKER_PX, ANCHOR_MARKER_PX);
    ctx.strokeRect(a.sx - half, a.sy - half, ANCHOR_MARKER_PX, ANCHOR_MARKER_PX);
  }

  // Pass 4: ドラッグ中の範囲選択の輪郭 (白矢印の矩形 / 投げ縄の軌跡など、形はツール次第)。
  // 閉じた輪郭は塗り + 閉じる線あり、開いた輪郭 (投げ縄) はなぞった線だけ。
  const outline = view.selectionOutline;
  if (outline && outline.points.length >= 2) {
    const [first, ...rest] = outline.points;
    ctx.beginPath();
    // 0.5 ずらしで 1px の線をくっきり (矩形の輪郭で効く)
    ctx.moveTo(first.x + 0.5, first.y + 0.5);
    for (const p of rest) ctx.lineTo(p.x + 0.5, p.y + 0.5);
    if (outline.closed) {
      ctx.closePath();
      ctx.fillStyle = MARQUEE_FILL;
      ctx.fill();
    }
    ctx.strokeStyle = MARQUEE_STROKE;
    ctx.setLineDash(MARQUEE_DASH);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}
