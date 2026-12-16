// fabric の undocumented internal フィールド / メソッドへのアクセスを集約する単一窓口。
//
// ── なぜ存在するか (= 設計思想ミスマッチ) ────────────────────────────────
//
// fabric は「raster ライクな object editor」として設計されている: object を 1 個ずつ
// 配置 / 移動 / 回転 / スケールし、内部状態 (path commands, text の文字配列, etc) は
// constructor で固める = post-construction に変えない、という前提に立っている。
//
// 一方 mojiplay は fabric を「vector editor + per-char text editor」として使う。これは
// 以下 3 点で fabric の前提から外れており、その都度 fabric の internal に依存する形で
// しか実装できない (= 公式 API には穴が無い):
//
//   1. per-char text manipulation
//      fabric は IText を 1 単位として扱う (= 1 個の object に 1 文字列)。mojiplay は
//      IText 編集後に 1 文字 = 1 fabric.Text に分解して個別に移動 / 回転 / 削除する。
//      この per-char 座標を得るのに fabric 内部の `__charBounds` / `_textLines` を
//      借用する (公式には「IText 内部の文字列レイアウト」を取り出す API は無い)。
//
//   2. fabric.Path の commands post-mutation
//      fabric.Path は「constructor で commands を固めて以後 render するだけ」が想定。
//      mojiplay はアンカー編集で commands を mutate し、bbox を再算出させる。fabric の
//      「正しい」やり方は `new fabric.Path(commands)` で作り直すことだが、これだと
//      object identity が変わる (= ObjectId キャッシュ / canonical handle が壊れる)。
//      identity を保ったまま再算出するため `_setPositionDimensions` / `pathOffset` /
//      `dirty` flag を借用する。
//
//   3. DOM event の capture phase 横取り
//      fabric は `upperCanvasEl` で DOM event を受け、内部処理してから object に
//      bubble する。mojiplay はアンカー hit test を fabric より先にやりたい (= fabric
//      の通常の object dragging を抑止して、白矢印モードでアンカーだけ拾う)。capture
//      phase で event を listen するため `upperCanvasEl` を直接掴む必要がある。
//
// 同様に overlay 描画 (`contextTop`) も「fabric の上に自前の ephemeral 描画を重ねる」
// 用途で、fabric の selection bracket と同じレイヤを再利用しているだけ (代替は自前
// canvas overlay の transform / DPI / event passthrough 同期、コスト大)。
//
// ── これは「直す」べきか? ────────────────────────────────────────────────
//
// 構造的なものなので、wrapper 整理の refactor では消えない。本当に消すには:
//   - fabric を捨てて自前 canvas system を書く (= 数千行)、または
//   - vector 編集部分を SVG + DOM に分離 (fabric は文字 / bitmap 表示だけに使う)
// のどちらかが必要。現状はそれを取らず、internal access を **この 1 ファイルに集約** で
// 妥協している。fabric が internal を rename / 削除したら修正範囲はここで完結する。
//
// ── 方針 ─────────────────────────────────────────────────────────────────
//
//   - 各 internal の型は **このファイル内でだけ** local 宣言する (global merging しない)。
//   - cast (`as unknown as ...`) は helper 内部に閉じ込め、call site は typed wrapper
//     しか触らない。
//   - fabric が docs で記載してる public API (Object.data / IText.isEditing /
//     Canvas.getRetinaScaling) は src/globals/fabric-augment.d.ts に書く (= 嘘ではない拡張)。
//   - per-instance override されない fabric source の literal 定数 (Text の
//     _fontSizeMult / _fontSizeFraction = 1.13 / 0.222) は src/core/outline-position.ts
//     に hardcode してある (= internal access せず literal で持つ。回帰は test で守る)。

interface CanvasInternal {
  readonly contextTop?: CanvasRenderingContext2D;
  readonly upperCanvasEl: HTMLCanvasElement;
}

interface ITextInternal {
  hiddenTextarea?: HTMLTextAreaElement;
  _textLines?: ReadonlyArray<ReadonlyArray<string>>;
  __charBounds?: ReadonlyArray<ReadonlyArray<{ left: number; width: number }>>;
  initDimensions(): void;
  calcTextWidth?(): number;
}

// Textbox の折り返し / 1 文字描画 (縦書き編集用の per-instance override 対象)
type WrapText = (lines: ReadonlyArray<string>, desiredWidth: number) => string[][];
type RenderChar = (
  method: string,
  ctx: CanvasRenderingContext2D,
  lineIndex: number,
  charIndex: number,
  ch: string,
  left: number,
  top: number,
) => void;
interface TextboxInternal {
  _wrapText: WrapText;
  _renderChar: RenderChar;
  __charBounds?: ReadonlyArray<ReadonlyArray<{ left: number; width: number }>>;
}

interface PathInternal {
  pathOffset: { x: number; y: number };
  dirty?: boolean;
}

interface PolylinePrototypeInternal {
  _setPositionDimensions(this: fabric.Path, opts: { left?: number; top?: number }): void;
}

// ── Canvas ────────────────────────────────────────────────────────────────

/** fabric 内部の上層 canvas 要素 (DOM event の真の target / pointer hit-test 用)。 */
export function getUpperCanvasEl(c: fabric.Canvas): HTMLCanvasElement {
  return (c as unknown as CanvasInternal).upperCanvasEl;
}

/** overlay 描画用の上層 2D context (アンカー / ハンドル / marquee 等)。
 *  fabric が proactive に clearContext するため未取得のことがある。 */
export function getContextTop(c: fabric.Canvas): CanvasRenderingContext2D | undefined {
  return (c as unknown as CanvasInternal).contextTop;
}

// ── IText ─────────────────────────────────────────────────────────────────

/** 編集モード時の hidden <textarea> にフォーカス。enterEditing 直後に呼ぶ。 */
export function focusITextTextarea(it: fabric.IText): void {
  (it as unknown as ITextInternal).hiddenTextarea?.focus();
}

/** IText の width/height/__charBounds を再算出させる。
 *  Textbox の initDimensions は (Text と違い) calcTextWidth を呼ばず __charBounds が
 *  描画時まで空のままなので、全行を明示的に measure させる (IText では冪等)。 */
export function initITextDimensions(it: fabric.IText): void {
  const t = it as unknown as ITextInternal;
  t.initDimensions();
  t.calcTextWidth?.();
}

/** IText の行分割済み文字列を取得。initDimensions 後に呼ぶこと。 */
export function getITextLines(it: fabric.IText): ReadonlyArray<ReadonlyArray<string>> {
  return (it as unknown as ITextInternal)._textLines ?? [];
}

/** ペアワイズカーニング込みの文字ごとの bbox。initDimensions 後に呼ぶこと。 */
export function getITextCharBounds(
  it: fabric.IText,
): ReadonlyArray<ReadonlyArray<{ left: number; width: number }>> {
  return (it as unknown as ITextInternal).__charBounds ?? [];
}

// ── Textbox (縦書き編集) ──────────────────────────────────────────────

/**
 * Textbox を「1 grapheme = 1 行」に強制折り返しする (= 縦 1 列表示)。
 *
 * splitByGrapheme + 小さい width だけだと、fabric は width を最大 grapheme 幅
 * (dynamicMinWidth) まで広げた上で再折り返しするため、半角 2 文字が全角 1 文字幅に
 * 収まって 1 行に並んでしまう。desiredWidth を常に 0 にすると _wrapLine は
 * 先頭以外の全 grapheme で改行するので 1 行 1 grapheme になる (width は
 * dynamicMinWidth = 最大字幅に自動で広がる)。splitByGrapheme: true 前提。
 */
export function forceOneGraphemePerLine(tb: fabric.Textbox): void {
  const t = tb as unknown as TextboxInternal;
  const orig = Object.getPrototypeOf(tb)._wrapText as WrapText;
  t._wrapText = function (this: fabric.Textbox, lines) {
    return orig.call(this, lines, 0);
  };
}

/**
 * Textbox の 1 文字描画に字形変形 (回転 / 寄せ) を差し込む。transformFor が null を
 * 返す文字は fabric 既定の描画のまま。
 *
 * fabric の _renderChar に渡る top は baseline (textBaseline='alphabetic')。
 * 回転中心は baseline から pivotAboveBaseline(fontSize) 上 (core/vertical-text の
 * placeVerticalChar と同じ点) にする。
 * forceOneGraphemePerLine 前提 (1 行 1 grapheme なので charIndex 0 の bounds を使う)。
 */
export function installGlyphTransform(
  tb: fabric.Textbox,
  pivotAboveBaseline: (fontSize: number) => number,
  transformFor: (ch: string) => { angle: number; dx: number; dy: number } | null,
): void {
  const t = tb as unknown as TextboxInternal;
  const orig = Object.getPrototypeOf(tb)._renderChar as RenderChar;
  t._renderChar = function (this: fabric.Textbox, method, ctx, li, ci, ch, left, top) {
    const tr = transformFor(ch);
    if (!tr) return orig.call(this, method, ctx, li, ci, ch, left, top);
    const fs = (this.fontSize as number) || 0;
    const w = t.__charBounds?.[li]?.[ci]?.width ?? 0;
    const toBaseline = pivotAboveBaseline(fs);
    ctx.save();
    ctx.translate(left + w / 2 + tr.dx * fs, top - toBaseline + tr.dy * fs);
    ctx.rotate((tr.angle * Math.PI) / 180);
    orig.call(this, method, ctx, li, ci, ch, -w / 2, toBaseline);
    ctx.restore();
  };
}

// ── Path ──────────────────────────────────────────────────────────────────

/** path bbox 中心から (left, top) までのオフセット。 */
export function getPathOffset(p: fabric.Path): { x: number; y: number } {
  return (p as unknown as PathInternal).pathOffset;
}

/** path の path 配列を直接代入した後に呼ぶ再描画フラグ。 */
export function markPathDirty(p: fabric.Path): void {
  (p as unknown as PathInternal).dirty = true;
}

/** commands 変更後に width / height / pathOffset を再算出する。
 *  fabric.Path 自身は public method を持たず、prototype 経由で Polyline の internal を借用する。 */
export function recomputePathDimensions(
  p: fabric.Path,
  opts: { left?: number; top?: number },
): void {
  const proto = fabric.Polyline.prototype as unknown as PolylinePrototypeInternal;
  proto._setPositionDimensions.call(p, opts);
}

// ── 複数選択中の object の世界座標 ───────────────────────────────────────
//
// 複数選択 (ActiveSelection) 中の子は left / top / angle / scale が選択 (群) からの相対値に
// なり、toObject() もその値を返す。fabric 自身は canvas.toJSON でこの 2 つの internal を使って
// 世界座標に直して書き出している (canvas.toObject → _toObject)。
// 履歴の snapshot も世界座標でないと、取り消しで別の位置に戻る / 群ごと動かしても
// 前後の snapshot が同じになり移動が記録されない。

interface GroupTransformInternal {
  _realizeGroupTransformOnObject(o: fabric.Object): Record<string, unknown> | null;
  _unwindGroupTransformOnObject(o: fabric.Object, original: Record<string, unknown> | null): void;
}

/** obj を世界座標に直した状態で fn を実行する (終わったら元の相対値に戻す)。 */
export function withObjectInWorldCoords<T>(
  canvas: fabric.Canvas,
  obj: fabric.Object,
  fn: () => T,
): T {
  const c = canvas as unknown as GroupTransformInternal;
  const original = c._realizeGroupTransformOnObject(obj);
  try {
    return fn();
  } finally {
    c._unwindGroupTransformOnObject(obj, original);
  }
}
