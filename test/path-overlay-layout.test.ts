// core/path/overlay-layout.ts の単体テスト。
//
// PathSnapshot + viewportMatrix から「screen 座標つきアンカー / ハンドル一覧」
// を計算する純粋関数と、その結果へのヒットテストを検証。

import type { PathCommand } from '../src/window/core/path/types';
import type { Mat2x3 } from '../src/window/core/path/coords';
import { Path } from '../src/window/core/path/path';
import type { PathSnapshot } from '../src/window/core/state-interface';
import {
  anchorsInScreenPolygon,
  anchorsInScreenRect,
  computeOverlayLayout,
  hitTestAnchorAt,
  hitTestHandleAt,
} from '../src/window/core/path/overlay-layout';

const IDENT: Mat2x3 = [1, 0, 0, 1, 0, 0];

function snap(commands: PathCommand[]): PathSnapshot {
  return { path: new Path(commands), pathMatrix: IDENT, pathOffset: { x: 0, y: 0 } };
}

describe('computeOverlayLayout', () => {
  test('L のみの三角形からアンカーの screen 座標を抽出できる', () => {
    const cmds: PathCommand[] = [
      { type: 'M', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 50, y: 10 } },
      { type: 'L', to: { x: 30, y: 40 } },
      { type: 'Z' },
    ];
    const layout = computeOverlayLayout(snap(cmds), IDENT);
    expect(layout.anchors).toEqual([
      { anchorIndex: 0, sx: 10, sy: 10 },
      { anchorIndex: 1, sx: 50, sy: 10 },
      { anchorIndex: 2, sx: 30, sy: 40 },
    ]);
    expect(layout.handles).toEqual([]);
  });

  test('C セグメントからハンドルの screen 座標を抽出できる', () => {
    const cmds: PathCommand[] = [
      { type: 'M', to: { x: 0, y: 0 } },
      { type: 'C', c1: { x: 10, y: 0 }, c2: { x: 100, y: 50 }, to: { x: 100, y: 100 } },
    ];
    const layout = computeOverlayLayout(snap(cmds), IDENT);
    expect(layout.anchors).toHaveLength(2);
    // anchor 0 の outgoing = c1 (cmdIndex 1)、anchor 1 の incoming = c2 (cmdIndex 1)
    const out = layout.handles.find((h) => h.anchorIndex === 0 && h.which === 'out');
    const inc = layout.handles.find((h) => h.anchorIndex === 1 && h.which === 'in');
    expect(out).toBeDefined();
    expect(inc).toBeDefined();
    expect(out!.sx).toBe(10);
    expect(out!.sy).toBe(0);
    expect(inc!.sx).toBe(100);
    expect(inc!.sy).toBe(50);
  });

  test('viewport zoom が screen 座標をスケールする', () => {
    const cmds: PathCommand[] = [
      { type: 'M', to: { x: 10, y: 20 } },
      { type: 'L', to: { x: 30, y: 40 } },
    ];
    const layout = computeOverlayLayout(snap(cmds), [2, 0, 0, 2, 0, 0]);
    expect(layout.anchors[0]).toEqual({ anchorIndex: 0, sx: 20, sy: 40 });
    expect(layout.anchors[1]).toEqual({ anchorIndex: 1, sx: 60, sy: 80 });
  });

  test('pathOffset が screen 座標を平行移動する', () => {
    const cmds: PathCommand[] = [
      { type: 'M', to: { x: 100, y: 100 } },
      { type: 'L', to: { x: 200, y: 200 } },
    ];
    const snapshot: PathSnapshot = {
      path: new Path(cmds),
      pathMatrix: IDENT,
      pathOffset: { x: 50, y: 50 },
    };
    const layout = computeOverlayLayout(snapshot, IDENT);
    expect(layout.anchors[0]).toEqual({ anchorIndex: 0, sx: 50, sy: 50 });
    expect(layout.anchors[1]).toEqual({ anchorIndex: 1, sx: 150, sy: 150 });
  });
});

describe('hitTestAnchorAt', () => {
  const cmds: PathCommand[] = [
    { type: 'M', to: { x: 100, y: 100 } },
    { type: 'L', to: { x: 200, y: 100 } },
  ];
  const layout = computeOverlayLayout(snap(cmds), IDENT);

  test('アンカー直撃でヒットする', () => {
    expect(hitTestAnchorAt(layout, 100, 100)).toBe(0);
  });

  test('半径内でもヒットする', () => {
    expect(hitTestAnchorAt(layout, 103, 102)).toBe(0); // dist ~ 3.6 < 6
  });

  test('半径外なら -1 を返す', () => {
    expect(hitTestAnchorAt(layout, 150, 150)).toBe(-1);
  });

  test('空 layout では -1 を返す', () => {
    expect(hitTestAnchorAt({ anchors: [], handles: [] }, 0, 0)).toBe(-1);
  });

  test('範囲内に複数あれば最近のアンカーを選ぶ', () => {
    expect(hitTestAnchorAt(layout, 105, 100)).toBe(0);
    expect(hitTestAnchorAt(layout, 195, 100)).toBe(1);
  });
});

describe('hitTestHandleAt', () => {
  const cmds: PathCommand[] = [
    { type: 'M', to: { x: 0, y: 0 } },
    { type: 'C', c1: { x: 10, y: 0 }, c2: { x: 100, y: 50 }, to: { x: 100, y: 100 } },
  ];
  const layout = computeOverlayLayout(snap(cmds), IDENT);

  test('c1 ハンドルにヒットできる', () => {
    const h = hitTestHandleAt(layout, 10, 0);
    expect(h).not.toBeNull();
    expect(h!.handle).toEqual({ kind: 'C-c1', cmdIndex: 1 });
  });

  test('c2 ハンドルにヒットできる', () => {
    const h = hitTestHandleAt(layout, 100, 50);
    expect(h).not.toBeNull();
    expect(h!.handle).toEqual({ kind: 'C-c2', cmdIndex: 1 });
  });

  test('ミスは null を返す', () => {
    expect(hitTestHandleAt(layout, 500, 500)).toBeNull();
  });
});

describe('anchorsInScreenRect', () => {
  const layout = computeOverlayLayout(
    snap([
      { type: 'M', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 50, y: 10 } },
      { type: 'L', to: { x: 30, y: 40 } },
      { type: 'Z' },
    ]),
    IDENT,
  );

  test('矩形内のアンカーを返す', () => {
    expect(anchorsInScreenRect(layout, { x0: 0, y0: 0, x1: 60, y1: 20 })).toEqual([0, 1]);
  });

  test('どちら向きの矩形でも同じ (正規化)', () => {
    expect(anchorsInScreenRect(layout, { x0: 60, y0: 20, x1: 0, y1: 0 })).toEqual([0, 1]);
  });

  test('境界上も含む', () => {
    expect(anchorsInScreenRect(layout, { x0: 30, y0: 40, x1: 30, y1: 40 })).toEqual([2]);
  });

  test('何も入らなければ空', () => {
    expect(anchorsInScreenRect(layout, { x0: 100, y0: 100, x1: 200, y1: 200 })).toEqual([]);
  });

  test('viewport でズームしていても screen 座標で判定する', () => {
    const zoomed = computeOverlayLayout(
      snap([
        { type: 'M', to: { x: 10, y: 10 } },
        { type: 'L', to: { x: 50, y: 10 } },
      ]),
      [2, 0, 0, 2, 0, 0],
    );
    // world (10,10) / (50,10) → screen (20,20) / (100,20)
    expect(anchorsInScreenRect(zoomed, { x0: 0, y0: 0, x1: 60, y1: 30 })).toEqual([0]);
  });
});

describe('anchorsInScreenPolygon', () => {
  // anchor 0 (10,10) / 1 (50,10) / 2 (30,40)
  const layout = computeOverlayLayout(
    snap([
      { type: 'M', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 50, y: 10 } },
      { type: 'L', to: { x: 30, y: 40 } },
      { type: 'Z' },
    ]),
    IDENT,
  );

  test('囲んだアンカーだけを返す (閉じていない点列も始点と終点を結んで閉じる)', () => {
    // 左上 2 点だけを囲む三角形 (最後の辺は暗黙)
    const poly = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 0, y: 20 },
    ];
    expect(anchorsInScreenPolygon(layout, poly)).toEqual([0, 1]);
  });

  test('凹んだ形 (矩形では取れない選び方) で 0 と 2 だけを囲める', () => {
    // anchor 1 (50,10) を避けて回り込む L 字
    const poly = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 30 },
      { x: 40, y: 30 },
      { x: 40, y: 50 },
      { x: 0, y: 50 },
    ];
    expect(anchorsInScreenPolygon(layout, poly)).toEqual([0, 2]);
  });

  test('3 点未満は面積が無いので空', () => {
    expect(
      anchorsInScreenPolygon(layout, [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ]),
    ).toEqual([]);
  });

  test('自己交差 (8 の字) でも各ループの内側は内側 (even-odd)', () => {
    // 左ループが anchor 0 (10,10)、右ループが anchor 1 (50,10) を囲む 8 の字
    const poly = [
      { x: 0, y: 0 },
      { x: 60, y: 20 },
      { x: 60, y: 0 },
      { x: 0, y: 20 },
    ];
    expect(anchorsInScreenPolygon(layout, poly)).toEqual([0, 1]);
  });
});
