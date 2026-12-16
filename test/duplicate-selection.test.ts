// usecases/menu/duplicate-selection.ts の test。real State + fabric stub。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import { duplicateSelection } from '../src/window/usecases/menu/duplicate-selection';
import { NullFontProvider } from './fakes';

function setup(): { state: State; canvas: FakeFabricCanvas } {
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  return { state, canvas };
}

const textFixture = (id: string, groupId: string, left: number): Record<string, unknown> => ({
  type: 'text',
  text: 'A',
  left,
  top: 0,
  fontSize: 72,
  fill: '#000',
  data: { objectId: id, type: 'text', groupId },
});

async function loadTwoCharWord(state: State): Promise<void> {
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects: [textFixture('a', 'g1', 0), textFixture('b', 'g1', 50)] } as unknown,
  });
}

describe('duplicateSelection', () => {
  test('選択無しなら no-op (history も無変化)', async () => {
    const { state, canvas } = setup();
    await loadTwoCharWord(state);
    const token = state.getHistoryToken();
    duplicateSelection(state);
    expect(canvas.getObjects()).toHaveLength(2);
    expect(state.getHistoryToken()).toBe(token);
  });

  test('複数選択を複製: 新 id / 共通の新 groupId / offset / 選択の付け替え / compound 1 個', async () => {
    const { state } = setup();
    await loadTwoCharWord(state);
    state.setActiveSelection(state.getAllObjects());

    duplicateSelection(state);

    const all = state.toSnapshot().canvas as { objects: Array<Record<string, any>> };
    expect(all.objects).toHaveLength(4);
    const [, , c1, c2] = all.objects;
    expect(c1.data.objectId).not.toMatch(/^(a|b)$/);
    expect(c1.data.objectId).not.toBe(c2.data.objectId);
    expect(c1.data.groups).toHaveLength(1);
    expect(c1.data.groups).toEqual(c2.data.groups);
    expect(c1.data.groups).not.toEqual(['g1']);
    expect(c1.left).toBe(10);
    expect(c2.left).toBe(60);

    const selectedIds = state.getSelectedSnapshots().map((s) => s.data.objectId);
    expect(selectedIds).toEqual([c1.data.objectId, c2.data.objectId]);

    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'compound' });
  });

  test('undo で複製が消え、redo で戻る', async () => {
    const { state, canvas } = setup();
    await loadTwoCharWord(state);
    state.setActiveSelection(state.getAllObjects());

    duplicateSelection(state);
    expect(canvas.getObjects()).toHaveLength(4);
    state.undo();
    expect(canvas.getObjects()).toHaveLength(2);
    state.redo();
    expect(canvas.getObjects()).toHaveLength(4);
  });

  test('zoom 2 倍なら offset は canvas 座標で半分 (画面上 10px)', async () => {
    const { state } = setup();
    await loadTwoCharWord(state);
    state.zoomToPoint(2, { x: 0, y: 0 });
    state.setActiveSelection([state.getAllObjects()[0]]);

    duplicateSelection(state);

    const all = state.toSnapshot().canvas as { objects: Array<Record<string, any>> };
    expect(all.objects[2].left).toBe(5);
  });
});
