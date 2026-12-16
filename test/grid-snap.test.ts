// GridSnap (白矢印 / 黒矢印共有のグリッドスナップ) と、両ツールへの配線の test。
//
// 黒矢印のスナップは v0.5.0 まで存在しなかった (SelectObjectGroupTool.onObjectMoving が no-op)。
// 「黒矢印でもスナップする」こと自体をここで固定する。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import { NullFontProvider } from './fakes';
import { DEFAULT_SNAP_CONFIG, GridSnap } from '../src/window/usecases/tools/grid-snap';
import { SelectObjectGroupTool } from '../src/window/usecases/tools/select-object-group-tool';
import { SelectCharTool } from '../src/window/usecases/tools/select-char-tool';

function targetAt(left: number, top: number) {
  let l = left;
  let t = top;
  return {
    getLeft: () => l,
    getTop: () => t,
    setLeft: (v: number) => {
      l = v;
    },
    setTop: (v: number) => {
      t = v;
    },
    pos: () => [l, t],
  };
}

const state = () => new State(new FakeFabricCanvas() as never, new NullFontProvider());

describe('GridSnap.apply', () => {
  test('既定設定 (サイドバー初期値: 有効 / 8px / 閾値 5) で吸着する', () => {
    expect(DEFAULT_SNAP_CONFIG).toEqual({ enabled: true, pitch: 8, threshold: 5 });
    const t = targetAt(34, 50);
    new GridSnap().apply(t, { altKey: false });
    expect(t.pos()).toEqual([32, 48]);
  });

  test('閾値以上離れている軸は吸着しない (軸ごとに判定)', () => {
    const g = new GridSnap();
    g.setConfig({ enabled: true, pitch: 10, threshold: 2 });
    const t = targetAt(11, 15); // x: 1 < 2 で吸着 / y: 5 >= 2 で吸着しない
    g.apply(t, { altKey: false });
    expect(t.pos()).toEqual([10, 15]);
  });

  test('Alt 押下中 / 無効時は何もしない', () => {
    const g = new GridSnap();
    const t = targetAt(33, 49);
    g.apply(t, { altKey: true });
    expect(t.pos()).toEqual([33, 49]);
    g.setConfig({ enabled: false, pitch: 8, threshold: 5 });
    g.apply(t, { altKey: false });
    expect(t.pos()).toEqual([33, 49]);
  });

  test('負の座標でも最寄りのグリッドに吸着する', () => {
    const t = targetAt(-9, -15);
    new GridSnap().apply(t, { altKey: false });
    expect(t.pos()).toEqual([-8, -16]);
  });
});

describe('黒矢印 (SelectObjectGroupTool) のスナップ', () => {
  test('ドラッグ移動 (object:moving) でグリッドに吸着する', () => {
    const tool = new SelectObjectGroupTool();
    const t = targetAt(34, 50);
    tool.onObjectMoving(t, { altKey: false }, state());
    expect(t.pos()).toEqual([32, 48]);
  });

  test('Alt 押下中は吸着しない', () => {
    const tool = new SelectObjectGroupTool();
    const t = targetAt(34, 50);
    tool.onObjectMoving(t, { altKey: true }, state());
    expect(t.pos()).toEqual([34, 50]);
  });
});

describe('白矢印 / 黒矢印で GridSnap を共有', () => {
  test('1 つの GridSnap への設定変更が両方のツールに効く', () => {
    const shared = new GridSnap();
    const group = new SelectObjectGroupTool(shared);
    const char = new SelectCharTool(shared);
    shared.setConfig({ enabled: true, pitch: 20, threshold: 8 });

    const a = targetAt(26, 45);
    group.onObjectMoving(a, { altKey: false }, state());
    expect(a.pos()).toEqual([20, 40]);

    const b = targetAt(26, 45);
    char.onObjectMoving(b, { altKey: false }, state());
    expect(b.pos()).toEqual([20, 40]);

    shared.setConfig({ enabled: false, pitch: 20, threshold: 8 });
    const c = targetAt(26, 45);
    group.onObjectMoving(c, { altKey: false }, state());
    expect(c.pos()).toEqual([26, 45]);
  });
});
