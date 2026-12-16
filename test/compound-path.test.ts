// usecases/menu/compound-path.ts (複合パスを解除 / 作成) の test。real State + fabric stub。
//
// stub は変換行列が identity 固定・bbox 再計算が no-op なので、ここで確かめるのは
// 「どの object がどのコマンド列 / オブジェクトグループ / 履歴になるか」まで。回転・拡大した
// パスで世界座標が保たれるかは実機で確認する (fabric の座標計算そのものなので)。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import {
  releaseCompoundPath,
  makeCompoundPath,
  canReleaseCompoundPath,
  canMakeCompoundPath,
} from '../src/window/usecases/menu/compound-path';
import { toFabricPath } from '../src/window/presenter/path-adapter';
import type { PathCommand, Point } from '../src/window/core/path/types';
import type { UIPort } from '../src/window/usecases/ui-port-interface';
import { NullFontProvider } from './fakes';
import { SelectObjectGroupTool } from '../src/window/usecases/tools/select-object-group-tool';
import { makeObjectGroup, canMakeObjectGroup } from '../src/window/usecases/menu/object-group';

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

const KA = rect(0, 0, 100, 100);
const DOT1 = rect(110, 0, 120, 10);
const DOT2 = rect(125, 0, 135, 10);
const O_OUTER = rect(200, 0, 300, 100, true);
const O_HOLE = rect(225, 25, 275, 75, false);

const pathObj = (id: string, commands: PathCommand[], data: Record<string, unknown> = {}) => ({
  type: 'path',
  path: toFabricPath(commands),
  left: 0,
  top: 0,
  scaleX: 1,
  scaleY: 1,
  angle: 0,
  fill: '#123456',
  pathOffset: { x: 0, y: 0 },
  data: { objectId: id, type: 'path', outlined: true, ...data },
});

function fakeUi(): UIPort & { toasts: string[] } {
  const toasts: string[] = [];
  return {
    toasts,
    showToast: (m: string) => void toasts.push(m),
    confirmDiscard: async () => 'cancel',
    confirmYesNo: async () => false,
    setNativeDirty: () => {},
    copyImageToClipboard: async () => {},
  };
}

async function setup(objects: unknown[]) {
  const state = new State(new FakeFabricCanvas() as never, new NullFontProvider());
  await state.applySnapshot({ format: 'mojiplay', version: 1, canvas: { objects } as unknown });
  return { state, ui: fakeUi() };
}

type Obj = { type: string; path?: unknown; fill?: string; data: Record<string, any> };
const objects = (state: State) => (state.toSnapshot().canvas as { objects: Obj[] }).objects;
const commandsOf = (o: Obj) => o.path;
const selectedIds = (state: State) => state.getSelectedSnapshots().map((s) => s.data.objectId);

describe('複合パスを解除', () => {
  test('「ガ」を カ + 濁点の点 2 つに分ける: 位置順に並び、色・オブジェクトグループ・data を引き継ぎ、全部選択', async () => {
    const { state, ui } = await setup([
      pathObj('ga', [...KA, ...DOT1, ...DOT2], { groups: ['grp_W'], charIndex: 3 }),
    ]);
    state.selectObjectsById(['ga' as never]);
    expect(canReleaseCompoundPath(state)).toBe(true);

    releaseCompoundPath(state, ui);

    const objs = objects(state);
    expect(objs.map(commandsOf)).toEqual([KA, DOT1, DOT2].map(toFabricPath));
    expect(objs[0].data.objectId).toBe('ga'); // 1 個目は元の ID を保つ
    expect(new Set(objs.map((o) => o.data.objectId)).size).toBe(3);
    for (const o of objs) {
      expect(o.fill).toBe('#123456');
      expect(o.data).toMatchObject({ groups: ['grp_W'], charIndex: 3, outlined: true });
    }
    expect(selectedIds(state)).toEqual(objs.map((o) => o.data.objectId));
    expect(ui.toasts).toEqual([]);

    // 1 回の取り消しで元の 1 本に戻る
    expect(state.linearizeHistory()).toHaveLength(1);
    state.undo();
    expect(objects(state).map(commandsOf)).toEqual([toFabricPath([...KA, ...DOT1, ...DOT2])]);
    state.redo();
    expect(objects(state)).toHaveLength(3);
  });

  test('穴のある文字 (「o」) は分けられない: 無効表示 / トーストのみで履歴は積まない', async () => {
    const { state, ui } = await setup([pathObj('o', [...O_OUTER, ...O_HOLE])]);
    state.selectObjectsById(['o' as never]);
    expect(canReleaseCompoundPath(state)).toBe(false);

    releaseCompoundPath(state, ui);

    expect(objects(state)).toHaveLength(1);
    expect(ui.toasts).toHaveLength(1);
    expect(state.linearizeHistory()).toHaveLength(0);
  });

  test('分けた部品は元の重なり位置に入る (手前の別オブジェクトより奥のまま)', async () => {
    const { state, ui } = await setup([
      pathObj('ga', [...KA, ...DOT1]),
      pathObj('front', rect(500, 0, 510, 10)),
    ]);
    state.selectObjectsById(['ga' as never]);
    releaseCompoundPath(state, ui);
    expect(
      objects(state)
        .map((o) => o.data.objectId)
        .slice(-1),
    ).toEqual(['front']);
  });
});

describe('複合パスを作成', () => {
  test('分けた部品を作成で 1 本に戻す: 一番奥の ID・色を引き継ぎ、残りは削除、1 回の取り消しで戻る', async () => {
    const { state, ui } = await setup([
      pathObj('ka', KA, { groups: ['grp_W', 'grp_G'] }),
      pathObj('d1', DOT1, { groups: ['grp_W', 'grp_G'] }),
      pathObj('d2', DOT2, { groups: ['grp_W'] }),
    ]);
    state.selectObjectsById(['ka', 'd1', 'd2'] as never);
    expect(canMakeCompoundPath(state)).toBe(true);

    makeCompoundPath(state, ui);

    const objs = objects(state);
    expect(objs).toHaveLength(1);
    expect(objs[0].data.objectId).toBe('ka');
    expect(objs[0].path).toEqual(toFabricPath([...KA, ...DOT1, ...DOT2]));
    // 全員が共有していた外側のオブジェクトグループだけに残る
    expect(objs[0].data.groups).toEqual(['grp_W']);
    expect(selectedIds(state)).toEqual(['ka']);

    expect(state.linearizeHistory()).toHaveLength(1);
    state.undo();
    expect(objects(state).map((o) => o.data.objectId)).toEqual(
      expect.arrayContaining(['ka', 'd1', 'd2']),
    );
    expect(objects(state).find((o) => o.data.objectId === 'ka')!.data.groups).toEqual([
      'grp_W',
      'grp_G',
    ]);
  });

  test('外側と同じ向きの内側の輪郭は、作成すると穴になるよう向きがそろう', async () => {
    const { state, ui } = await setup([
      pathObj('outer', O_OUTER),
      pathObj('inner', rect(225, 25, 275, 75, true)),
    ]);
    state.selectObjectsById(['outer', 'inner'] as never);
    makeCompoundPath(state, ui);

    expect(objects(state)[0].path).toEqual(toFabricPath([...O_OUTER, ...O_HOLE]));
    // 穴になったので、もう分けられない
    expect(canReleaseCompoundPath(state)).toBe(false);
  });

  test('パス以外が混ざる / 1 本だけなら作成できない', async () => {
    const { state, ui } = await setup([
      pathObj('a', KA),
      { type: 'text', text: 'A', left: 0, top: 0, data: { objectId: 't', type: 'text' } },
    ]);
    state.selectObjectsById(['a', 't'] as never);
    expect(canMakeCompoundPath(state)).toBe(false);
    state.selectObjectsById(['a'] as never);
    expect(canMakeCompoundPath(state)).toBe(false);

    makeCompoundPath(state, ui);
    expect(ui.toasts).toHaveLength(1);
    expect(state.linearizeHistory()).toHaveLength(0);
  });
});

describe('報告された手順の回帰: 分けた濁点をオブジェクトグループにした後、カと一緒に選んでオブジェクトグループにできる', () => {
  test('ガ → 複合パスを解除 → 点点をオブジェクトグループに → 黒矢印でカを Shift+クリックで足してオブジェクトグループに', async () => {
    const { state, ui } = await setup([pathObj('ga', [...KA, ...DOT1, ...DOT2])]);
    const blackArrow = new SelectObjectGroupTool();
    const click = (ids: string[]) => {
      state.selectObjectsById(ids as never);
      blackArrow.onSelectionChanged(state);
    };

    click(['ga']);
    releaseCompoundPath(state, ui);
    const [ka, d1, d2] = objects(state).map((o) => o.data.objectId as string);

    click([d1, d2]);
    makeObjectGroup(state, ui);

    click([d1, d2, ka]); // 点点を選んだまま カ を Shift+クリック
    expect(selectedIds(state).sort()).toEqual([ka, d1, d2].sort());
    expect(canMakeObjectGroup(state)).toBe(true);
    makeObjectGroup(state, ui);

    click([ka]); // 以後はどれをクリックしても 3 つ一緒に選ばれる
    expect(selectedIds(state).sort()).toEqual([ka, d1, d2].sort());
    expect(ui.toasts).toEqual([]);
  });
});
