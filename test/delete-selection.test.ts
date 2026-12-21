// usecases/menu/delete-selection.ts の test。real State + fabric stub。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import { deleteSelection } from '../src/window/usecases/menu/delete-selection';
import { NullFontProvider } from './fakes';

const text = (id: string, left: number, top: number) => ({
  type: 'text',
  text: 'A',
  left,
  top,
  width: 20,
  height: 20,
  data: { objectId: id, type: 'text' },
});

async function setup() {
  const state = new State(new FakeFabricCanvas() as never, new NullFontProvider());
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects: [text('a', 0, 0), text('b', 100, 50), text('c', 300, 300)] } as unknown,
  });
  return state;
}

type Obj = { left: number; top: number; data: { objectId: string } };
const positions = (state: State) =>
  Object.fromEntries(
    (state.toSnapshot().canvas as { objects: Obj[] }).objects.map((o) => [
      o.data.objectId,
      [o.left, o.top],
    ]),
  );

describe('deleteSelection', () => {
  test('選択を削除して選択を外す。1 回の取り消しで戻り、やり直しで再び消える', async () => {
    const state = await setup();
    state.selectObjectsById(['a', 'b'] as never);

    deleteSelection(state);

    expect(Object.keys(positions(state))).toEqual(['c']);
    expect(state.getActiveObjects()).toHaveLength(0);
    expect(state.linearizeHistory()).toHaveLength(1);

    state.undo();
    expect(Object.keys(positions(state)).sort()).toEqual(['a', 'b', 'c']);
    state.redo();
    expect(Object.keys(positions(state))).toEqual(['c']);
  });

  test('回帰: 複数選択を削除して取り消すと、元の位置 (世界座標) に戻る', async () => {
    // 複数選択中の object は left/top が選択範囲の中心からの相対値になる (fabric の仕様)。
    // 旧 State.removeActiveObjects はその値で記録していたため、取り消すと別の位置に戻った。
    const state = await setup();
    const before = positions(state);
    state.selectObjectsById(['a', 'b'] as never);

    deleteSelection(state);
    state.undo();

    expect(positions(state)).toEqual(before);
  });

  test('単体選択の削除も同じ経路', async () => {
    const state = await setup();
    state.selectObjectsById(['c'] as never);
    deleteSelection(state);
    expect(Object.keys(positions(state))).toEqual(['a', 'b']);
    state.undo();
    expect(positions(state).c).toEqual([300, 300]);
  });

  test('選択無しなら何もしない (履歴も積まない)', async () => {
    const state = await setup();
    const token = state.getHistoryToken();
    deleteSelection(state);
    expect(Object.keys(positions(state))).toHaveLength(3);
    expect(state.getHistoryToken()).toBe(token);
  });
});
