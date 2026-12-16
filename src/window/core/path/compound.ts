// 複合パスの解除 (部品への分割) / 作成 (結合) の規則 (pure、fabric / DOM 非依存)。
//
// 用語 (CLAUDE.md「用語」):
//   - 複合パス = 輪郭をまとめた 1 つのオブジェクト (アウトライン化した文字 1 つ、輪郭 1 本でも)。
//                ここではその形 (PathCommand 列) だけを扱う
//   - 輪郭 (contour) = M で始まるサブパス 1 本
//   - 部品 (region)  = 外側の輪郭 1 本 + その内側の穴。塗りとして独立した 1 つの形。
//                      複合パスを解除したときの最小単位 (「あ」「B」は穴ごと 1 部品、
//                      「ガ」は「カ」の部分と濁点の点に分かれる)
//
// 穴の判定は塗りの規則 (nonzero、fabric / フォントの既定) に従う。輪郭の向きの決まりは
// フォント形式 (TrueType / CFF) で逆なので、向きの絶対値ではなく
// 「包含関係 (どの輪郭がどの輪郭の内側か) + 内側に入るたびの巻き数の変化」で判定する:
//   - 巻き数 w(c) = w(親) + 向き(c)   (親 = c を完全に含む輪郭のうち最小のもの)
//   - w(親) = 0 かつ w(c) ≠ 0 → c は外側の輪郭 (= 新しい部品の始まり)
//   - それ以外 (穴 / 塗りの中の重ね塗り) → 親と同じ部品
// 重なっているだけの輪郭 (完全には含まれない) は別の部品になる。
//
// 結合 (複合パスを作成) は輪郭の向きを入れ子の深さでそろえる: 深さ偶数 = 基準の向き、
// 奇数 = 逆向き。nonzero で「内側の輪郭は穴、穴の中の輪郭は塗り、重なりは合体」になる
// (Illustrator の複合パスと同じ見え方)。

import type { Point, PathCommand } from './types';
import { evalCubicAt, evalQuadAt } from './bezier';

/** コマンド列を輪郭 (M で始まるサブパス) ごとに分ける。M より前のコマンドは捨てる。 */
export function splitContours(cmds: ReadonlyArray<PathCommand>): PathCommand[][] {
  const out: PathCommand[][] = [];
  for (const c of cmds) {
    if (c.type === 'M') out.push([c]);
    else if (out.length > 0) out[out.length - 1].push(c);
  }
  return out;
}

// ── 幾何 (輪郭の折れ線近似) ───────────────────────────────────────────────

const CURVE_SAMPLES = 8;

/** 輪郭を折れ線で近似した頂点列 (閉じている前提で扱う)。 */
function flatten(contour: ReadonlyArray<PathCommand>): Point[] {
  const pts: Point[] = [];
  let cur: Point | null = null;
  for (const c of contour) {
    switch (c.type) {
      case 'M':
      case 'L':
        pts.push(c.to);
        cur = c.to;
        break;
      case 'C': {
        const p0 = cur ?? c.to;
        for (let i = 1; i <= CURVE_SAMPLES; i++)
          pts.push(evalCubicAt(p0, c.c1, c.c2, c.to, i / CURVE_SAMPLES));
        cur = c.to;
        break;
      }
      case 'Q': {
        const p0 = cur ?? c.to;
        for (let i = 1; i <= CURVE_SAMPLES; i++)
          pts.push(evalQuadAt(p0, c.c, c.to, i / CURVE_SAMPLES));
        cur = c.to;
        break;
      }
      case 'Z':
        break;
      default:
        c satisfies never;
    }
  }
  return pts;
}

/** 符号付き面積 (向きの判定用。符号の意味は座標系依存なので比較にだけ使う)。 */
function signedArea(poly: ReadonlyArray<Point>): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** 点が多角形の内側か (ray casting)。境界上はどちらにもなりうる。 */
function pointInPolygon(pt: Point, poly: ReadonlyArray<Point>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** inner が outer に (ほぼ) 完全に含まれるか。境界で接する頂点の揺れを許すため 9 割で判定。 */
const CONTAIN_RATIO = 0.9;
function contains(outer: ReadonlyArray<Point>, inner: ReadonlyArray<Point>): boolean {
  if (inner.length === 0) return false;
  let n = 0;
  for (const p of inner) if (pointInPolygon(p, outer)) n++;
  return n >= inner.length * CONTAIN_RATIO;
}

interface ContourInfo {
  readonly poly: Point[];
  readonly area: number; // 符号付き
  /** 自分を含む輪郭のうち最小のもの (無ければ -1)。 */
  parent: number;
}

function analyze(contours: ReadonlyArray<ReadonlyArray<PathCommand>>): ContourInfo[] {
  const infos: ContourInfo[] = contours.map((c) => {
    const poly = flatten(c);
    return { poly, area: signedArea(poly), parent: -1 };
  });
  infos.forEach((me, i) => {
    let best = -1;
    infos.forEach((other, j) => {
      if (i === j || Math.abs(other.area) <= Math.abs(me.area)) return;
      if (!contains(other.poly, me.poly)) return;
      if (best < 0 || Math.abs(other.area) < Math.abs(infos[best].area)) best = j;
    });
    me.parent = best;
  });
  return infos;
}

/** 親を先に並べた処理順 (親の値を使って子を計算するため)。 */
function topoOrder(infos: ReadonlyArray<ContourInfo>): number[] {
  const depth = (i: number): number => (infos[i].parent < 0 ? 0 : depth(infos[i].parent) + 1);
  return infos.map((_, i) => i).sort((a, b) => depth(a) - depth(b));
}

// ── 分割 (複合パスを解除) ─────────────────────────────────────────────────

/**
 * 複合パスの形を部品 (外側の輪郭 + その穴) ごとのコマンド列に分ける。
 * 各部品内の輪郭は元の順序を保つ。部品の順序は「外側の輪郭の元の順序」。
 * 部品が 1 個 (= これ以上分けられない) なら長さ 1 の配列を返す。
 */
export function splitIntoRegions(cmds: ReadonlyArray<PathCommand>): PathCommand[][] {
  const contours = splitContours(cmds);
  if (contours.length <= 1) return contours.length === 1 ? [contours[0]] : [];
  const infos = analyze(contours);

  const winding = new Array<number>(contours.length).fill(0);
  const owner = new Array<number>(contours.length).fill(-1);
  for (const i of topoOrder(infos)) {
    const p = infos[i].parent;
    const parentW = p < 0 ? 0 : winding[p];
    winding[i] = parentW + Math.sign(infos[i].area);
    const isOuter = p < 0 || (parentW === 0 && winding[i] !== 0);
    owner[i] = isOuter ? i : owner[p];
  }

  // 部品の順序 = 外側の輪郭の元の順序 / 部品内は元の順序
  const ordered = [...new Set(owner)].sort((a, b) => a - b);
  const out = new Map<number, PathCommand[]>(ordered.map((k) => [k, []]));
  contours.forEach((c, i) => out.get(owner[i])!.push(...c));
  return ordered.map((k) => out.get(k)!);
}

// ── 結合 (複合パスを作成) ─────────────────────────────────────────────────

/** 輪郭 1 本の向きを反転する (形は同じ、アンカーを逆順にたどる)。 */
export function reverseContour(contour: ReadonlyArray<PathCommand>): PathCommand[] {
  const first = contour[0];
  if (!first || first.type !== 'M') return [...contour];
  const closed = contour[contour.length - 1]?.type === 'Z';

  // 区間 (始点 → 終点) の列に直す
  type Seg = { from: Point; cmd: Exclude<PathCommand, { type: 'M' } | { type: 'Z' }> };
  const segs: Seg[] = [];
  let cur = first.to;
  for (const c of contour) {
    if (c.type === 'M' || c.type === 'Z') continue;
    segs.push({ from: cur, cmd: c });
    cur = c.to;
  }
  const end = cur;
  const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  // 閉じた輪郭で終点が始点と違えば、Z の暗黙の閉じ線を明示の区間にしておく
  if (closed && !samePoint(end, first.to)) {
    segs.push({ from: end, cmd: { type: 'L', to: first.to } });
  }

  const start = closed ? first.to : end;
  const out: PathCommand[] = [{ type: 'M', to: start }];
  for (let i = segs.length - 1; i >= 0; i--) {
    const { from, cmd } = segs[i];
    switch (cmd.type) {
      case 'L':
        out.push({ type: 'L', to: from });
        break;
      case 'C':
        out.push({ type: 'C', c1: cmd.c2, c2: cmd.c1, to: from });
        break;
      case 'Q':
        out.push({ type: 'Q', c: cmd.c, to: from });
        break;
      default:
        cmd satisfies never;
    }
  }
  if (closed) {
    // 始点へ戻る直線は Z の暗黙の閉じ線と重複するので落とす (曲線は残す = 既存の閉じ方)
    const last = out[out.length - 1];
    if (out.length > 1 && last.type === 'L' && samePoint(last.to, start)) out.pop();
    out.push({ type: 'Z' });
  }
  return out;
}

/**
 * 複数の輪郭を 1 本の複合パスにまとめる。入れ子の深さで向きをそろえるので、
 * nonzero の塗りで「内側は穴 / 穴の中は塗り / 重なりは合体」になる。
 * 基準の向きは最初の最外輪郭の向き (元の文字の向きをなるべく保つ)。
 */
export function composeCompound(cmds: ReadonlyArray<PathCommand>): PathCommand[] {
  const contours = splitContours(cmds);
  const infos = analyze(contours);
  const depth = (i: number): number => (infos[i].parent < 0 ? 0 : depth(infos[i].parent) + 1);
  const base = Math.sign(infos.find((c) => c.parent < 0 && c.area !== 0)?.area ?? 1);

  const out: PathCommand[] = [];
  contours.forEach((c, i) => {
    const want = depth(i) % 2 === 0 ? base : -base;
    const has = Math.sign(infos[i].area);
    out.push(...(has !== 0 && has !== want ? reverseContour(c) : c));
  });
  return out;
}

/** コマンド列の全座標 (アンカー + 制御点) を f で写す。 */
export function mapCommandPoints(
  cmds: ReadonlyArray<PathCommand>,
  f: (p: Point) => Point,
): PathCommand[] {
  return cmds.map((c): PathCommand => {
    switch (c.type) {
      case 'M':
      case 'L':
        return { type: c.type, to: f(c.to) };
      case 'C':
        return { type: 'C', c1: f(c.c1), c2: f(c.c2), to: f(c.to) };
      case 'Q':
        return { type: 'Q', c: f(c.c), to: f(c.to) };
      case 'Z':
        return c;
      default:
        return c satisfies never;
    }
  });
}
