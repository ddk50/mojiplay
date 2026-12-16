// fabric.js の minimal stub。real `class State` (renderer/state.ts) を unit test する
// ために fabric.Canvas / fabric.ActiveSelection / fabric.Path / fabric.Text /
// fabric.IText / fabric.Polyline.prototype._setPositionDimensions の最小 surface だけ
// 模擬する。
//
// 設計方針:
//   - ここで mock するのは外部依存 (fabric) のみ。State 本体は real を使う。
//     FakeState を作って State の振る舞いを別実装してしまうと、real State の
//     canonicalization (WeakMap) や setActiveSelection / applySnapshot / pushCommand
//     の経路が一切検証されない tautology になる。
//   - test 側からはこの stub を「fabric の代用」として扱い、振る舞いの assert は
//     必ず real State の API (state.getActiveObjects() / state.toSnapshot() /
//     state.canUndo() 等) を経由する。stub の internal counter / 内部 field を peek
//     することは原則しない。例外は 2 つ:
//       1. cursor (= 実 DOM の側面なので fake DOM stand-in 経由で観測する:
//          `fabricCanvas.upperCanvasEl.style.cursor`)
//       2. 選択枠 affordance (hasControls / hasBorders / borderColor /
//          lockScalingFlip)。fabric が描画・操作可否に使う observable surface で
//          あり State API には露出しないため、canvas.getObjects() 等で取った
//          オブジェクトのプロパティを直接 assert してよい。
//   - 必要最小の surface だけ実装。state が新しい fabric API を呼ぶようになったら
//     ここに足す。production の fabric を完全模写するつもりはない。
//   - install は import の副作用にせず明示的な関数にする。test 側で「fabric stub を
//     使う」が読み取りやすい。
//
// 使い方:
//   installFabricStub();                       // ← test 冒頭で 1 回
//   const fabricCanvas = new FakeFabricCanvas();
//   const state = new State(fabricCanvas as never);
//   await state.applySnapshot({ format: 'mojiplay', version: 1, canvas: { objects: [...] } });
//   ...

// ── Path ──────────────────────────────────────────────────────────────────
//
// fabric.Path の最小 surface。state が触る field/method:
//   - .path        — 生タプル列 (['M', x, y] 等)。直接代入される
//   - .left / .top / .scaleX / .scaleY / .angle / .fill / .pathOffset / .data
//   - .dirty       — 直接代入される
//   - .set({...})
//   - .setCoords()
//   - .calcTransformMatrix()  — Mat2x3 を返す
//   - .toObject(['data'])     — snapshot を返す
//
// test では transform 無し (left=0, top=0, scaleX=1, scaleY=1, angle=0) の path を
// 扱うので calcTransformMatrix は identity 固定。pathOffset 補正経路は通るが
// _setPositionDimensions が no-op なので新旧 pathOffset が一致 → 補正 0 → 結果として
// commands 更新だけが反映される。
class FakeFabricPath {
  readonly type = 'path';
  path: ReadonlyArray<ReadonlyArray<unknown>>;
  left = 0;
  top = 0;
  scaleX = 1;
  scaleY = 1;
  angle = 0;
  fill: string | undefined;
  pathOffset: { x: number; y: number } = { x: 0, y: 0 };
  width = 0;
  height = 0;
  dirty = false;
  data: { [k: string]: unknown } = {};
  // 選択枠 affordance (default は production fabric と同値)
  hasControls = true;
  hasBorders = true;
  borderColor: string | undefined;
  lockScalingFlip = false;

  constructor(
    rawPath: ReadonlyArray<ReadonlyArray<unknown>> | string,
    opts: Record<string, unknown> = {},
  ) {
    // production fabric は文字列 (SVG d) も配列 (toObject の path) も受ける。
    // State.constructFabricPathFromSpec は fontkit 由来の文字列を渡すので、
    // 絶対座標 M/L/Q/C/Z だけの最小 parser で同等の tuple 列にする。
    this.path =
      typeof rawPath === 'string'
        ? parseAbsoluteSvgPath(rawPath)
        : Array.isArray(rawPath)
          ? rawPath.slice()
          : [];
    Object.assign(this, opts);
  }
  set(props: Record<string, unknown>): this {
    Object.assign(this, props);
    return this;
  }
  setCoords(): void {
    /* no-op */
  }
  calcTransformMatrix(): readonly number[] {
    return [1, 0, 0, 1, 0, 0];
  }
  // constructFabricPathFromSpec の debug dump が呼ぶ。test では値を検証しない。
  getBoundingRect(
    _absolute?: boolean,
    _calculate?: boolean,
  ): { left: number; top: number; width: number; height: number } {
    return { left: this.left, top: this.top, width: this.width, height: this.height };
  }
  // angle=0 前提の最小実装 (回転を考慮した bbox/中心計算は core/rotate-selection の
  // 純粋テスト側で担保する方針)。
  getCenterPoint(): { x: number; y: number } {
    return { x: this.left + this.width / 2, y: this.top + this.height / 2 };
  }
  setPositionByOrigin(pt: { x: number; y: number }, _ox: string, _oy: string): void {
    this.left = pt.x - this.width / 2;
    this.top = pt.y - this.height / 2;
  }
  toObject(_keys: ReadonlyArray<string> = []): Record<string, unknown> {
    return {
      type: this.type,
      path: deepCopyRawPath(this.path),
      left: this.left,
      top: this.top,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      angle: this.angle,
      fill: this.fill,
      data: { ...this.data },
    };
  }
}

function deepCopyRawPath(p: ReadonlyArray<ReadonlyArray<unknown>>): unknown[][] {
  return p.map((c) => (Array.isArray(c) ? c.slice() : [c]));
}

// fontkit の Path.toSVG() が出す形 ('M0 0 Q50 -50 100 0 Z' / 'M0 0L10 10' 等、
// 絶対座標コマンドのみ) を fabric.util.parsePath + makePathSimpler 相当の
// tuple 列にする。相対コマンド / H / V / S / T / A は非対応 (fontkit は出さない)。
const SVG_ARG_COUNT: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };

function parseAbsoluteSvgPath(d: string): unknown[][] {
  const tokens = d.match(/[MLQCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const out: unknown[][] = [];
  let i = 0;
  while (i < tokens.length) {
    const letter = tokens[i++].toUpperCase();
    const n = SVG_ARG_COUNT[letter];
    if (n === undefined) throw new Error(`fabric stub: unsupported SVG path command '${letter}'`);
    // 同じコマンド文字の後に引数が繰り返される形 (M x y x y ...) も production 同様に許容
    do {
      const args = tokens.slice(i, i + n).map(Number);
      if (args.length !== n) throw new Error(`fabric stub: malformed SVG path near '${letter}'`);
      out.push([letter, ...args]);
      i += n;
    } while (n > 0 && i < tokens.length && /^[-.\d]/.test(tokens[i]));
  }
  return out;
}

// ── Text ──────────────────────────────────────────────────────────────────
class FakeFabricText {
  readonly type: 'text' | 'i-text' | 'textbox' = 'text';
  text: string;
  left = 0;
  top = 0;
  width = 0;
  height = 0;
  scaleX = 1;
  scaleY = 1;
  angle = 0;
  fill: string | undefined;
  fontFamily: string | undefined;
  fontSize: number | undefined;
  fontWeight: number | string | undefined;
  fontStyle: string | undefined;
  data: { [k: string]: unknown } = {};
  // 選択枠 affordance (default は production fabric と同値)
  hasControls = true;
  hasBorders = true;
  borderColor: string | undefined;
  lockScalingFlip = false;

  constructor(text: string, opts: Record<string, unknown> = {}) {
    this.text = text;
    Object.assign(this, opts);
  }
  set(props: Record<string, unknown>): this {
    Object.assign(this, props);
    return this;
  }
  setCoords(): void {
    /* no-op */
  }
  getBoundingRect(
    _absolute?: boolean,
    _calculate?: boolean,
  ): { left: number; top: number; width: number; height: number } {
    return { left: this.left, top: this.top, width: this.width, height: this.height };
  }
  // angle=0 前提の最小実装 (FakeFabricPath 側と同じ方針)。
  getCenterPoint(): { x: number; y: number } {
    return { x: this.left + this.width / 2, y: this.top + this.height / 2 };
  }
  setPositionByOrigin(pt: { x: number; y: number }, _ox: string, _oy: string): void {
    this.left = pt.x - this.width / 2;
    this.top = pt.y - this.height / 2;
  }
  toObject(_keys: ReadonlyArray<string> = []): Record<string, unknown> {
    return {
      type: this.type,
      text: this.text,
      left: this.left,
      top: this.top,
      scaleX: this.scaleX,
      scaleY: this.scaleY,
      angle: this.angle,
      fill: this.fill,
      fontFamily: this.fontFamily,
      fontSize: this.fontSize,
      fontWeight: this.fontWeight,
      fontStyle: this.fontStyle,
      data: { ...this.data },
    };
  }
}

class FakeFabricIText extends FakeFabricText {
  override readonly type: 'i-text' | 'textbox' = 'i-text';
  isEditing = false;
  // State.handleTextEditingExited は __charBounds / _textLines / lineHeight を読む。
  // production fabric は initDimensions() で populate するが、stub では test 側が
  // 直接セットすることもできる (= 編集後の commit splitting を simulate)。
  __charBounds: Array<Array<{ left: number; width: number }>> = [];
  _textLines: string[][] = [];
  lineHeight = 1.16;
  enterEditing(): void {
    this.isEditing = true;
  }
  exitEditing(): void {
    this.isEditing = false;
  }
  initDimensions(): void {
    /* no-op (test 側で事前 populate) */
  }
}

// 縦書き編集用 (State.createVerticalDraft)。production では 1 grapheme = 1 行に
// 折り返すが、stub では test 側が _textLines / __charBounds を直接セットする。
class FakeFabricTextbox extends FakeFabricIText {
  override readonly type = 'textbox' as const;
  splitByGrapheme = false;
  textAlign = 'left';
}

// ── ActiveSelection ──────────────────────────────────────────────────────
//
// production fabric と同じく、選択中の子の left/top は「選択範囲 (子の bbox の和) の中心からの
// 相対値」になる (= toObject もその値を返す)。選択が外れると世界座標に戻る。
// これを再現しないと「複数選択のまま snapshot を撮ると取り消しで別の位置に戻る」類の
// 不具合を test で検出できない。
class FakeActiveSelection {
  readonly type = 'activeSelection';
  data?: { [k: string]: unknown };
  private readonly _objects: FabricObjectLike[];
  private readonly _center: { x: number; y: number };
  constructor(objs: ReadonlyArray<FabricObjectLike>, _opts: { canvas: FakeFabricCanvas }) {
    this._objects = objs.slice();
    const boxes = this._objects.map((o) => o as unknown as Box);
    const x0 = Math.min(...boxes.map((b) => b.left));
    const y0 = Math.min(...boxes.map((b) => b.top));
    const x1 = Math.max(...boxes.map((b) => b.left + (b.width ?? 0)));
    const y1 = Math.max(...boxes.map((b) => b.top + (b.height ?? 0)));
    this._center = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    for (const b of boxes) {
      b.left -= this._center.x;
      b.top -= this._center.y;
    }
  }
  getObjects(): FabricObjectLike[] {
    return this._objects.slice();
  }
  /** 選択 (群) の中心 = 子の相対座標の原点。群ごと動かす (ドラッグ) と変わる。 */
  _centerPoint(): { x: number; y: number } {
    return { ...this._center };
  }
  /** test 用: 群ごと動かす (fabric で選択をドラッグした時と同じく、子の相対座標は変わらない)。 */
  _moveBy(dx: number, dy: number): void {
    this._center.x += dx;
    this._center.y += dy;
  }
  /** 選択が外れた時に canvas が呼ぶ: 子の座標を世界座標に戻す。 */
  _restoreObjectsState(): void {
    this._shift(+1);
  }
  /** toJSON 用: 一時的に世界座標に戻した後、選択中の相対座標に戻す。 */
  _reapplyObjectsState(): void {
    this._shift(-1);
  }
  private _shift(sign: 1 | -1): void {
    for (const b of this._objects as unknown as Box[]) {
      b.left += sign * this._center.x;
      b.top += sign * this._center.y;
    }
  }
}
type Box = { left: number; top: number; width?: number; height?: number };

// ── Polyline.prototype._setPositionDimensions ────────────────────────────
//
// state.finalizeDrag / writeSnapshotToCanvas が `(fabric.Polyline.prototype as any)
// ._setPositionDimensions.call(p, {left, top})` で呼ぶ。production 実装は path から
// bbox を計算して width/height/pathOffset を更新するが、test では識別変換 (transform 無し)
// の path しか扱わないので no-op で十分。pathOffset を変えなければ補正 delta が 0 で
// commands 更新だけが path に反映される。
const fakePolylinePrototype = {
  _setPositionDimensions(this: FakeFabricPath, _opts: { left: number; top: number }): void {
    /* no-op */
  },
};

// ── Canvas ────────────────────────────────────────────────────────────────

type FabricObjectLike =
  | FakeFabricPath
  | FakeFabricText
  | FakeFabricIText
  | FakeFabricTextbox
  | { type: string; data?: { [k: string]: unknown }; [k: string]: unknown };

type CanvasActive = FabricObjectLike | FakeActiveSelection | null;

export class FakeFabricCanvas {
  private _objects: FabricObjectLike[] = [];
  private _active: CanvasActive = null;
  private readonly _listeners = new Map<string, Array<(e: unknown) => void>>();

  // State constructor / setCursor が触る (実 DOM 側面)
  upperCanvasEl: { style: { cursor: string } } = { style: { cursor: '' } };
  viewportTransform: number[] = [1, 0, 0, 1, 0, 0];

  // State.setMode が assign する canvas-level fields
  selection = true;
  defaultCursor = 'default';
  hoverCursor = 'move';
  backgroundColor: string | undefined = undefined;

  add(o: FabricObjectLike): void {
    this._objects.push(o);
    // production fabric は canvas.add / loadFromJSON の両方で _onObjectAdded を通り
    // 'object:added' を fire する。State の導出スタイル適用フックがこれに依存。
    this._fire('object:added', { target: o });
  }
  remove(o: FabricObjectLike): void {
    this._objects = this._objects.filter((x) => x !== o);
    if (this._active === o) this._active = null;
  }
  /** 重なり順の位置を変える (production fabric の canvas.moveTo と同じ: 0 = 最背面)。 */
  moveTo(o: FabricObjectLike, index: number): void {
    const rest = this._objects.filter((x) => x !== o);
    rest.splice(Math.max(0, Math.min(index, rest.length)), 0, o);
    this._objects = rest;
  }
  getObjects(): FabricObjectLike[] {
    return this._objects.slice();
  }
  forEachObject(cb: (o: FabricObjectLike) => void): void {
    this._objects.forEach(cb);
  }
  contains(o: FabricObjectLike): boolean {
    return this._objects.indexOf(o) >= 0;
  }

  getActiveObject(): CanvasActive {
    return this._active;
  }
  getActiveObjects(): FabricObjectLike[] {
    if (this._active === null) return [];
    if (this._active instanceof FakeActiveSelection) return this._active.getObjects();
    return [this._active];
  }

  // production fabric の canvas internal (toJSON が使う): 複数選択中の子を一時的に世界座標にする。
  _realizeGroupTransformOnObject(o: FabricObjectLike): { left: number; top: number } | null {
    const sel = this._active;
    if (!(sel instanceof FakeActiveSelection) || !sel.getObjects().includes(o)) return null;
    const b = o as unknown as Box;
    const original = { left: b.left, top: b.top };
    const c = sel._centerPoint();
    b.left += c.x;
    b.top += c.y;
    return original;
  }
  _unwindGroupTransformOnObject(
    o: FabricObjectLike,
    original: { left: number; top: number } | null,
  ): void {
    if (original) Object.assign(o, original);
  }

  /** 複数選択が外れる / 置き換わる時に子を世界座標に戻す (production fabric と同じ)。 */
  private _releaseActive(next: CanvasActive): void {
    if (this._active instanceof FakeActiveSelection && this._active !== next) {
      this._active._restoreObjectsState();
    }
  }

  setActiveObject(o: FabricObjectLike | FakeActiveSelection): void {
    const wasNull = this._active === null;
    this._releaseActive(o);
    this._active = o;
    this._fire(wasNull ? 'selection:created' : 'selection:updated', {
      selected: this.getActiveObjects(),
    });
  }

  discardActiveObject(): void {
    if (this._active === null) return;
    this._releaseActive(null);
    this._active = null;
    this._fire('selection:cleared', {});
  }

  // State.applySnapshot 経由の fixture 投入。production fabric の canvas.clear() /
  // loadFromJSON(json, cb) と同じ shape (cb は同期 invoke で OK、State 側で Promise wrap)。
  // type に応じて適切な constructor (Path / Text / IText) で wrap し、production と
  // 同じ method 表面 (.set / .toObject / .calcTransformMatrix 等) を持つ instance を
  // canvas に積む。fabric.util.enlivenObjects 相当。
  clear(): void {
    this._objects = [];
    this._releaseActive(null);
    this._active = null;
  }
  loadFromJSON(
    json: { objects?: ReadonlyArray<{ type: string; [k: string]: unknown }> },
    cb?: () => void,
  ): void {
    for (const o of json?.objects ?? []) {
      this.add(reviveObject(o));
    }
    cb?.();
  }

  // state.toSnapshot 経由で readback するため。
  // production fabric の canvas.toJSON は複数選択中の子も世界座標で書き出す
  // (_realizeGroupTransformOnObject)。ここでは一時的に選択の相対座標を外して同じ結果にする。
  toJSON(_keys?: ReadonlyArray<string>): { objects: unknown[] } {
    const sel = this._active instanceof FakeActiveSelection ? this._active : null;
    sel?._restoreObjectsState();
    const objects = this._objects.map((o) =>
      typeof (o as { toObject?: () => unknown }).toObject === 'function'
        ? (o as { toObject: () => unknown }).toObject()
        : { ...o },
    );
    sel?._reapplyObjectsState();
    return { objects };
  }

  on(event: string, cb: (e: unknown) => void): void {
    let arr = this._listeners.get(event);
    if (!arr) {
      arr = [];
      this._listeners.set(event, arr);
    }
    arr.push(cb);
  }

  // state.finalizeDrag が canvas.fire('object:modified', { target: p }) を呼ぶ。
  fire(event: string, e: unknown): void {
    this._fire(event, e);
  }

  // 設計バグ (= tool / state event hook が無限再帰する) を test で観測しやすく
  // するため、event 発火が一定深さを超えたら例外を投げる。production fabric にこの
  // guard は無いが、暴走時に fabric の drag state が破壊される症状を unit test 層で
  // 先に検出するため。
  private _fireDepth = 0;
  private readonly _maxFireDepth = 50;
  private _fire(event: string, e: unknown): void {
    if (++this._fireDepth > this._maxFireDepth) {
      this._fireDepth = 0;
      throw new Error(
        `fabric stub: '${event}' event dispatch depth exceeded ${this._maxFireDepth}` +
          ` (likely infinite recursion in handler chain)`,
      );
    }
    try {
      this._listeners
        .get(event)
        ?.slice()
        .forEach((cb) => cb(e));
    } finally {
      this._fireDepth--;
    }
  }

  // State 経路で呼ばれるが test 結果に直接影響しない no-op 群
  requestRenderAll(): void {
    /* no-op */
  }
  renderAll(): void {
    /* no-op */
  }
  getZoom(): number {
    return this._zoom;
  }
  zoomToPoint(focal: { x: number; y: number }, zoom: number): void {
    this._zoom = zoom;
    this._lastZoomFocal = focal;
  }
  relativePan(point: { x: number; y: number }): void {
    this.viewportTransform[4] += point.x;
    this.viewportTransform[5] += point.y;
  }
  // test 側で readback するための field
  private _zoom = 1;
  private _lastZoomFocal: { x: number; y: number } | null = null;
  /** test 専用: 直近の zoomToPoint focal を peek。 */
  getLastZoomFocal(): { x: number; y: number } | null {
    return this._lastZoomFocal;
  }

  // State.exportCanvasAsPngDataUrl 経路で呼ばれる。test では中身を検証しないので
  // 固定の dataURL を返す (= 「呼ばれたかどうか」だけ test 側で観測可能にする)。
  toDataURL(_opts: {
    format?: string;
    multiplier?: number;
    enableRetinaScaling?: boolean;
  }): string {
    return 'data:image/png;base64,STUB';
  }
}

function reviveObject(o: { type: string; [k: string]: unknown }): FabricObjectLike {
  if (o.type === 'path') {
    const {
      type: _t,
      path,
      ...opts
    } = o as { type: string; path?: unknown[][]; [k: string]: unknown };
    return new FakeFabricPath((path ?? []) as unknown[][], opts as Record<string, unknown>);
  }
  if (o.type === 'i-text') {
    const { type: _t, text, ...opts } = o as { type: string; text?: string; [k: string]: unknown };
    return new FakeFabricIText((text ?? '') as string, opts as Record<string, unknown>);
  }
  if (o.type === 'text') {
    const { type: _t, text, ...opts } = o as { type: string; text?: string; [k: string]: unknown };
    return new FakeFabricText((text ?? '') as string, opts as Record<string, unknown>);
  }
  // 未知 type は plain copy で通す (ある程度の forward compat)
  return { ...o };
}

/**
 * `globalThis.fabric` に最小 constructor 群を install する。State の method を
 * 呼ぶ前に 1 回呼んでおく必要がある。
 *
 * 同時に `globalThis.window` の最小 stub を入れる: state.ts → logger.ts は
 * `window.electronAPI?.log?.debug(msg)` を呼ぶが、testEnvironment: 'node' では
 * `window` 自体が未定義で ReferenceError になるため。`electronAPI` は undefined で
 * 良い (optional chaining で吸われる)。
 */
/** fabric.Point の最小 stub (State.panBy → canvas.relativePan 経路で使用)。 */
class FakePoint {
  constructor(
    public x: number,
    public y: number,
  ) {}
}

export function installFabricStub(): void {
  (globalThis as { fabric?: unknown }).fabric = {
    ActiveSelection: FakeActiveSelection,
    Path: FakeFabricPath,
    Text: FakeFabricText,
    IText: FakeFabricIText,
    Textbox: FakeFabricTextbox,
    Point: FakePoint,
    Polyline: { prototype: fakePolylinePrototype },
  };
  if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
    (globalThis as { window?: unknown }).window = {};
  }
}
