// core/path/compound.ts (複合パスの分割 / 結合の規則) の pure test。

import {
  splitContours,
  splitIntoRegions,
  reverseContour,
  composeCompound,
  mapCommandPoints,
} from '../src/window/core/path/compound';
import type { PathCommand, Point } from '../src/window/core/path/types';

/** 軸平行の四角形の輪郭。cw = 画面座標 (y 下向き) で時計回り。 */
function rect(x0: number, y0: number, x1: number, y1: number, cw = true): PathCommand[] {
  const pts: Point[] = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const seq = cw ? pts : [pts[0], ...pts.slice(1).reverse()];
  return [
    { type: 'M', to: seq[0] },
    ...seq.slice(1).map((to): PathCommand => ({ type: 'L', to })),
    { type: 'Z' },
  ];
}

/** 輪郭の符号付き面積 (M / L のみ対応のテスト用)。 */
function area(contour: ReadonlyArray<PathCommand>): number {
  const pts = contour.flatMap((c) => (c.type === 'M' || c.type === 'L' ? [c.to] : []));
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

describe('splitIntoRegions (複合パスを解除)', () => {
  test('離れた輪郭は別の部品 (「ガ」= カ + 濁点の点 2 つ)', () => {
    const ka = rect(0, 0, 100, 100);
    const dot1 = rect(110, 0, 120, 10);
    const dot2 = rect(125, 0, 135, 10);
    expect(splitIntoRegions([...ka, ...dot1, ...dot2])).toEqual([ka, dot1, dot2]);
  });

  test('穴は外側の輪郭と同じ部品 (「o」はこれ以上分かれない)', () => {
    const outer = rect(0, 0, 100, 100, true);
    const hole = rect(25, 25, 75, 75, false);
    expect(splitIntoRegions([...outer, ...hole])).toEqual([[...outer, ...hole]]);
  });

  test('輪郭の向きの決まりが逆のフォント (CFF) でも同じ結果', () => {
    const outer = rect(0, 0, 100, 100, false);
    const hole = rect(25, 25, 75, 75, true);
    expect(splitIntoRegions([...outer, ...hole])).toEqual([[...outer, ...hole]]);
  });

  test('穴の中の島は別の部品 (「回」= 外枠 + 穴 / 中の四角)', () => {
    const outer = rect(0, 0, 100, 100, true);
    const hole = rect(20, 20, 80, 80, false);
    const island = rect(40, 40, 60, 60, true);
    expect(splitIntoRegions([...outer, ...hole, ...island])).toEqual([[...outer, ...hole], island]);
  });

  test('重なっているだけの輪郭 (含まれない) は別の部品', () => {
    const a = rect(0, 0, 60, 20);
    const b = rect(40, 0, 50, 80);
    expect(splitIntoRegions([...a, ...b])).toEqual([a, b]);
  });

  test('塗りの中に同じ向きで重ね塗りした輪郭は外側と同じ部品 (塗りの見た目を変えない)', () => {
    const outer = rect(0, 0, 100, 100, true);
    const inner = rect(25, 25, 75, 75, true);
    expect(splitIntoRegions([...outer, ...inner])).toEqual([[...outer, ...inner]]);
  });

  test('輪郭 1 本なら長さ 1、空なら空', () => {
    const a = rect(0, 0, 10, 10);
    expect(splitIntoRegions(a)).toEqual([a]);
    expect(splitIntoRegions([])).toEqual([]);
  });

  test('曲線の輪郭でも包含を判定できる', () => {
    // 円に近い 4 本の C の外側 + 中の四角の穴
    const k = 0.5523 * 50;
    const circle: PathCommand[] = [
      { type: 'M', to: { x: 50, y: 0 } },
      { type: 'C', c1: { x: 50 + k, y: 0 }, c2: { x: 100, y: 50 - k }, to: { x: 100, y: 50 } },
      { type: 'C', c1: { x: 100, y: 50 + k }, c2: { x: 50 + k, y: 100 }, to: { x: 50, y: 100 } },
      { type: 'C', c1: { x: 50 - k, y: 100 }, c2: { x: 0, y: 50 + k }, to: { x: 0, y: 50 } },
      { type: 'C', c1: { x: 0, y: 50 - k }, c2: { x: 50 - k, y: 0 }, to: { x: 50, y: 0 } },
      { type: 'Z' },
    ];
    const hole = rect(40, 40, 60, 60, false);
    const far = rect(200, 0, 210, 10);
    expect(splitIntoRegions([...circle, ...hole, ...far])).toEqual([[...circle, ...hole], far]);
  });
});

describe('reverseContour', () => {
  test('直線の閉じた輪郭: 向きが逆になり、頂点集合と閉じ方は保つ', () => {
    const r = rect(0, 0, 10, 20);
    const rev = reverseContour(r);
    expect(Math.sign(area(rev))).toBe(-Math.sign(area(r)));
    expect(rev[0]).toEqual({ type: 'M', to: { x: 0, y: 0 } });
    expect(rev[rev.length - 1]).toEqual({ type: 'Z' });
    expect(rev).toHaveLength(r.length); // 閉じ線が重複して増えない
    expect(reverseContour(rev)).toEqual(r);
  });

  test('曲線は制御点を入れ替えて逆にたどる', () => {
    const c: PathCommand[] = [
      { type: 'M', to: { x: 0, y: 0 } },
      { type: 'C', c1: { x: 1, y: 2 }, c2: { x: 3, y: 4 }, to: { x: 5, y: 0 } },
      { type: 'C', c1: { x: 4, y: -2 }, c2: { x: 1, y: -2 }, to: { x: 0, y: 0 } },
      { type: 'Z' },
    ];
    expect(reverseContour(c)).toEqual([
      { type: 'M', to: { x: 0, y: 0 } },
      { type: 'C', c1: { x: 1, y: -2 }, c2: { x: 4, y: -2 }, to: { x: 5, y: 0 } },
      { type: 'C', c1: { x: 3, y: 4 }, c2: { x: 1, y: 2 }, to: { x: 0, y: 0 } },
      { type: 'Z' },
    ]);
  });
});

describe('composeCompound (複合パスを作成)', () => {
  const signs = (cmds: PathCommand[]) => splitContours(cmds).map((c) => Math.sign(area(c)));

  test('内側の輪郭は外側と逆向きにそろえる (= 穴になる)、島は外側と同じ向き', () => {
    const outer = rect(0, 0, 100, 100, true);
    const inner = rect(20, 20, 80, 80, true); // 分割で塗りになっていた同じ向きの輪郭
    const island = rect(40, 40, 60, 60, false);
    const out = composeCompound([...outer, ...inner, ...island]);
    const s = signs(out);
    expect(s[1]).toBe(-s[0]);
    expect(s[2]).toBe(s[0]);
    // 結合後は「回」と同じ構造として分割できる
    expect(splitIntoRegions(out)).toHaveLength(2);
  });

  test('離れた / 重なっているだけの輪郭は同じ向き (= 合体)', () => {
    const out = composeCompound([...rect(0, 0, 60, 20), ...rect(40, 0, 50, 80, false)]);
    const s = signs(out);
    expect(s[1]).toBe(s[0]);
  });

  test('すでにそろっている輪郭 (元の文字) は変えない', () => {
    const glyph = [...rect(0, 0, 100, 100, true), ...rect(25, 25, 75, 75, false)];
    expect(composeCompound(glyph)).toEqual(glyph);
  });
});

describe('mapCommandPoints', () => {
  test('アンカーと制御点を全部写し、Z はそのまま', () => {
    const shift = (p: Point) => ({ x: p.x + 1, y: p.y * 2 });
    expect(
      mapCommandPoints(
        [
          { type: 'M', to: { x: 0, y: 1 } },
          { type: 'Q', c: { x: 1, y: 1 }, to: { x: 2, y: 2 } },
          { type: 'Z' },
        ],
        shift,
      ),
    ).toEqual([
      { type: 'M', to: { x: 1, y: 2 } },
      { type: 'Q', c: { x: 2, y: 2 }, to: { x: 3, y: 4 } },
      { type: 'Z' },
    ]);
  });
});
