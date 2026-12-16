// 複数選択をドラッグしたときの履歴 (State の fabric イベント受け: mouse:down → object:modified)。
//
// 複数選択中の object は left/top が選択 (群) の中心からの相対値になり、群ごと動かしても
// 相対値は変わらない (fabric の仕様、stub も同じ振る舞い)。snapshot を相対値で撮っていた頃は
// 前後が同じに見えて移動が履歴に残らず、取り消せなかった。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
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
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects: [text('a', 0, 0), text('b', 100, 50)] } as unknown,
  });
  return { state, canvas };
}

const positions = (state: State) =>
  (state.toSnapshot().canvas as { objects: Array<{ left: number; top: number }> }).objects.map(
    (o) => [o.left, o.top],
  );

/** fabric で複数選択をドラッグしたときのイベント列を再現する。 */
function dragSelection(canvas: FakeFabricCanvas, dx: number, dy: number): void {
  const sel = canvas.getActiveObject() as unknown as { _moveBy(dx: number, dy: number): void };
  canvas.fire('mouse:down', { target: sel });
  sel._moveBy(dx, dy);
  canvas.fire('object:modified', { target: sel, action: 'drag' });
}

describe('複数選択のドラッグ', () => {
  test('移動が 1 回の履歴として残り、取り消すと元の位置に戻る', async () => {
    const { state, canvas } = await setup();
    const before = positions(state);
    state.selectObjectsById(['a', 'b'] as never);

    dragSelection(canvas, 30, 10);

    expect(positions(state)).toEqual([
      [30, 10],
      [130, 60],
    ]);
    expect(state.linearizeHistory()).toHaveLength(1);

    state.undo();
    expect(positions(state)).toEqual(before);
    state.redo();
    expect(positions(state)).toEqual([
      [30, 10],
      [130, 60],
    ]);
  });

  test('選択したまま取り消しても位置がずれない (書き戻す前に複数選択を外す)', async () => {
    const { state, canvas } = await setup();
    const before = positions(state);
    state.selectObjectsById(['a', 'b'] as never);
    dragSelection(canvas, 30, 10);

    state.undo(); // 選択はまだ残っている
    state.selectObjectsById([]);

    expect(positions(state)).toEqual(before);
  });
});
