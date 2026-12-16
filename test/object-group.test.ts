// usecases/menu/object-group.ts の test。real State + fabric stub。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import {
  makeObjectGroup,
  releaseObjectGroup,
  canMakeObjectGroup,
  canReleaseObjectGroup,
} from '../src/window/usecases/menu/object-group';
import { SelectObjectGroupTool } from '../src/window/usecases/tools/select-object-group-tool';
import type { UIPort } from '../src/window/usecases/ui-port-interface';
import { NullFontProvider } from './fakes';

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

const obj = (id: string, left: number, data: Record<string, unknown> = {}) => ({
  type: 'text',
  text: 'A',
  left,
  top: 0,
  fontSize: 72,
  fill: '#000',
  data: { objectId: id, type: 'text', ...data },
});

async function setup(objects: ReturnType<typeof obj>[]) {
  const state = new State(new FakeFabricCanvas() as never, new NullFontProvider());
  await state.applySnapshot({ format: 'mojiplay', version: 1, canvas: { objects } as unknown });
  return { state, ui: fakeUi() };
}

/** objectId → data.groups (無ければ []) */
function groupsById(state: State): Record<string, string[]> {
  const all = state.toSnapshot().canvas as { objects: Array<{ data: Record<string, any> }> };
  return Object.fromEntries(all.objects.map((o) => [o.data.objectId, o.data.groups ?? []]));
}

function select(state: State, ids: string[]): void {
  state.selectObjectsById(ids as never);
}

describe('makeObjectGroup / releaseObjectGroup', () => {
  test('作成: 選択に新しいオブジェクトグループを付け、選択と世界座標は保たれ、1 履歴で undo できる', async () => {
    const { state, ui } = await setup([obj('a', 0), obj('b', 50), obj('c', 100)]);
    select(state, ['a', 'b']);

    makeObjectGroup(state, ui);

    const g = groupsById(state);
    expect(g.a).toHaveLength(1);
    expect(g.a).toEqual(g.b);
    expect(g.c).toEqual([]);
    expect(state.getSelectedSnapshots().map((s) => [s.data.objectId, s.left])).toEqual([
      ['a', 0],
      ['b', 50],
    ]);
    expect(state.linearizeHistory()).toHaveLength(1);

    state.undo();
    expect(groupsById(state)).toEqual({ a: [], b: [], c: [] });
    state.redo();
    expect(groupsById(state).a).toEqual(g.a);
  });

  test('作成後は黒矢印で 1 個クリックするとオブジェクトグループ全体が選ばれる', async () => {
    const { state, ui } = await setup([obj('a', 0), obj('b', 50), obj('c', 100)]);
    select(state, ['a', 'b']);
    makeObjectGroup(state, ui);

    select(state, ['a']);
    new SelectObjectGroupTool().onSelectionChanged(state);

    expect(state.getSelectedSnapshots().map((s) => s.data.objectId)).toEqual(['a', 'b']);
  });

  test('解除: 1 段ずつ。旧形式 groupId の単語も解除でき、最後はアトムになる', async () => {
    const { state, ui } = await setup([
      obj('a', 0, { groupId: 'W1' }),
      obj('b', 50, { groupId: 'W1' }),
      obj('c', 100, { groups: ['W2'] }),
    ]);
    select(state, ['a', 'b', 'c']);
    makeObjectGroup(state, ui);
    const outer = groupsById(state).a[0];
    expect(groupsById(state)).toEqual({ a: [outer, 'W1'], b: [outer, 'W1'], c: [outer, 'W2'] });

    releaseObjectGroup(state, ui);
    expect(groupsById(state)).toEqual({ a: ['W1'], b: ['W1'], c: ['W2'] });

    releaseObjectGroup(state, ui);
    expect(groupsById(state)).toEqual({ a: [], b: [], c: [] });

    releaseObjectGroup(state, ui);
    expect(ui.toasts).toEqual(['解除できるオブジェクトグループが選択されていません']);
    expect(state.linearizeHistory()).toHaveLength(3);
  });

  test('1 個だけ / 既に 1 つのオブジェクトグループならトーストのみで履歴は積まない', async () => {
    const { state, ui } = await setup([
      obj('a', 0, { groups: ['W'] }),
      obj('b', 50, { groups: ['W'] }),
    ]);
    select(state, ['a']);
    makeObjectGroup(state, ui);
    select(state, ['a', 'b']);
    makeObjectGroup(state, ui);

    expect(ui.toasts).toEqual([
      'オブジェクトグループにまとめるオブジェクトを 2 つ以上選択してください',
      '選択はすでに 1 つのオブジェクトグループです',
    ]);
    expect(state.linearizeHistory()).toHaveLength(0);
  });

  test('入れ子 (((A, B), C), D): 解除するたびに外側から 1 段ずつ分かれる', async () => {
    const { state, ui } = await setup([obj('A', 0), obj('B', 50), obj('C', 100), obj('D', 150)]);
    const tool = new SelectObjectGroupTool();
    /** 黒矢印で id をクリックしたときに選ばれる集合 */
    const clickWithBlackArrow = (id: string): string[] => {
      select(state, [id]);
      tool.onSelectionChanged(state);
      return state.getSelectedSnapshots().map((s) => s.data.objectId);
    };

    // 組み立て: (A, B) → ((A, B), C) → (((A, B), C), D)
    select(state, ['A', 'B']);
    makeObjectGroup(state, ui);
    select(state, ['A', 'B', 'C']);
    makeObjectGroup(state, ui);
    select(state, ['A', 'B', 'C', 'D']);
    makeObjectGroup(state, ui);
    expect(ui.toasts).toEqual([]);

    // はじめは全体が 1 単位
    for (const id of ['A', 'B', 'C', 'D']) {
      expect(clickWithBlackArrow(id)).toEqual(['A', 'B', 'C', 'D']);
    }

    // 全体を解除 → ((A, B), C) と D
    clickWithBlackArrow('A');
    releaseObjectGroup(state, ui);
    expect(clickWithBlackArrow('A')).toEqual(['A', 'B', 'C']);
    expect(clickWithBlackArrow('C')).toEqual(['A', 'B', 'C']);
    expect(clickWithBlackArrow('D')).toEqual(['D']);

    // ((A, B), C) を解除 → (A, B) と C と D
    clickWithBlackArrow('A');
    releaseObjectGroup(state, ui);
    expect(clickWithBlackArrow('A')).toEqual(['A', 'B']);
    expect(clickWithBlackArrow('C')).toEqual(['C']);
    expect(clickWithBlackArrow('D')).toEqual(['D']);

    // (A, B) を解除 → 全部アトム
    clickWithBlackArrow('A');
    releaseObjectGroup(state, ui);
    for (const id of ['A', 'B', 'C', 'D']) expect(clickWithBlackArrow(id)).toEqual([id]);
    expect(ui.toasts).toEqual([]);
  });

  test('canGroup / canUngroup: 右クリックメニューの有効 / 無効判定', async () => {
    const { state, ui } = await setup([obj('a', 0), obj('b', 50), obj('c', 100)]);
    const can = () => [canMakeObjectGroup(state), canReleaseObjectGroup(state)];

    expect(can()).toEqual([false, false]); // 選択無し
    select(state, ['a']);
    expect(can()).toEqual([false, false]); // 単体
    select(state, ['a', 'b']);
    expect(can()).toEqual([true, false]); // オブジェクトグループに属さない 2 個
    makeObjectGroup(state, ui);
    expect(can()).toEqual([false, true]); // ちょうど 1 つのオブジェクトグループ
    select(state, ['a', 'b', 'c']);
    expect(can()).toEqual([true, true]); // オブジェクトグループ + 単体
    select(state, ['a']);
    expect(can()).toEqual([false, false]); // オブジェクトグループの一部だけ
    expect(state.linearizeHistory()).toHaveLength(1); // 判定は履歴を変えない
  });
});

describe('State.selectObjectAtIfUnselected (右クリック時の選択)', () => {
  // selectable / evented は production fabric の default (true)。stub には default が無いので明示
  const box = (id: string, left: number) => ({
    ...obj(id, left),
    width: 40,
    height: 40,
    selectable: true,
    evented: true,
  });
  const selectedIds = (state: State) => state.getSelectedSnapshots().map((s) => s.data.objectId);

  test('未選択の object 上ならそれだけを選ぶ / 選択中の object 上や空き領域なら選択を変えない', async () => {
    const { state } = await setup([box('a', 0), box('b', 100)] as never);

    state.selectObjectAtIfUnselected(10, 10);
    expect(selectedIds(state)).toEqual(['a']);

    select(state, ['a', 'b']);
    state.selectObjectAtIfUnselected(110, 10);
    expect(selectedIds(state)).toEqual(['a', 'b']);

    state.selectObjectAtIfUnselected(500, 500);
    expect(selectedIds(state)).toEqual(['a', 'b']);

    select(state, ['a']);
    state.selectObjectAtIfUnselected(110, 10);
    expect(selectedIds(state)).toEqual(['b']);
  });
});
