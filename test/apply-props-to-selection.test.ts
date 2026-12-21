// usecases/apply-props-to-selection.ts (サイドバーからのプロパティ一括適用) の test。
// real State + fabric stub (旧 State.applyPropsToSelection の test を移設)。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import { applyPropsToSelection } from '../src/window/usecases/apply-props-to-selection';
import { NullFontProvider } from './fakes';

function setupWithText(): { state: State; canvas: FakeFabricCanvas } {
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  return { state, canvas };
}

async function loadFixture(state: State, objects: Record<string, unknown>[]): Promise<void> {
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects } as unknown,
  });
}

describe('applyPropsToSelection', () => {
  test('選択中 object に property を適用し、history に push する', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      {
        type: 'text',
        text: 'A',
        left: 0,
        top: 0,
        fontSize: 72,
        fill: '#000',
        data: { objectId: 'id1', type: 'text' },
      },
    ]);
    const obj = (canvas.getObjects() as any)[0];
    canvas.setActiveObject(obj);

    const tokenBefore = state.getHistoryToken();
    applyPropsToSelection(state, { fontSize: 100, fill: '#ff0000' });

    expect(state.getHistoryToken()).toBeGreaterThan(tokenBefore);
    expect(obj.fontSize).toBe(100);
    expect(obj.fill).toBe('#ff0000');

    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'objectChanged' });
  });

  test('選択無しなら no-op (history も無変化)', async () => {
    const { state } = setupWithText();
    const tokenBefore = state.getHistoryToken();
    applyPropsToSelection(state, { fontSize: 100 });
    expect(state.getHistoryToken()).toBe(tokenBefore);
  });

  test('差分ゼロなら history に push しない (no-op skip)', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      { type: 'text', text: 'A', fontSize: 72, data: { objectId: 'id1', type: 'text' } },
    ]);
    const obj = (canvas.getObjects() as any)[0];
    canvas.setActiveObject(obj);

    const tokenBefore = state.getHistoryToken();
    applyPropsToSelection(state, { fontSize: 72 });
    expect(state.getHistoryToken()).toBe(tokenBefore);
    expect(state.linearizeHistory()).toHaveLength(0);
  });

  test('複数選択 → compound として 1 push', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      { type: 'text', text: 'A', fontSize: 72, data: { objectId: 'id1', type: 'text' } },
      { type: 'text', text: 'B', fontSize: 72, data: { objectId: 'id2', type: 'text' } },
    ]);
    const objs = canvas.getObjects() as any[];
    const fabricNS = (globalThis as any).fabric;
    const sel = new fabricNS.ActiveSelection(objs, { canvas });
    canvas.setActiveObject(sel);

    applyPropsToSelection(state, { fontSize: 100 });

    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'compound' });
    expect((cmds[0] as any).commands).toHaveLength(2);
  });
});

describe('applyPropsToSelection — 複数選択の一括回転', () => {
  // stub の text は width=height=0 なので中心 = (left, top)
  async function setupTwoTexts(): Promise<{ state: State; canvas: FakeFabricCanvas; objs: any[] }> {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      { type: 'text', text: 'A', left: 0, top: 0, data: { objectId: 'id1', type: 'text' } },
      { type: 'text', text: 'B', left: 100, top: 0, data: { objectId: 'id2', type: 'text' } },
    ]);
    const objs = canvas.getObjects() as any[];
    const fabricNS = (globalThis as any).fabric;
    canvas.setActiveObject(new fabricNS.ActiveSelection(objs, { canvas }));
    return { state, canvas, objs };
  }

  /** 世界座標の位置 (複数選択中の stub object の left/top は選択中心からの相対値なので
   *  直接読まない。production fabric と同じ)。 */
  const pos = (state: State, i: number): { left: number; top: number } =>
    (state.toSnapshot().canvas as { objects: Array<{ left: number; top: number }> }).objects[i];

  test('選択 bbox 中心周りの一括回転 (個別スピンではない)', async () => {
    const { state, objs } = await setupTwoTexts();

    applyPropsToSelection(state, { angle: 90 });

    // pivot = (50, 0)。(0,0)→(50,-50)、(100,0)→(50,50)、角度は両方 90
    expect(pos(state, 0).left).toBeCloseTo(50);
    expect(pos(state, 0).top).toBeCloseTo(-50);
    expect(pos(state, 1).left).toBeCloseTo(50);
    expect(pos(state, 1).top).toBeCloseTo(50);
    expect(objs[0].angle).toBe(90);
    expect(objs[1].angle).toBe(90);

    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'compound' });
    expect((cmds[0] as any).commands).toHaveLength(2);
    // snapshot は世界座標 (undo で正しく戻せる)
    expect((cmds[0] as any).commands[0].before).toMatchObject({ left: 0, top: 0, angle: 0 });
  });

  test('適用後も複数選択が維持される (連続適用可能)', async () => {
    const { state } = await setupTwoTexts();
    applyPropsToSelection(state, { angle: 90 });
    expect(state.getActiveObjects()).toHaveLength(2);
  });

  test('同角度の再適用でさらに回る (相対回転仕様)', async () => {
    const { state, objs } = await setupTwoTexts();
    applyPropsToSelection(state, { angle: 90 });
    applyPropsToSelection(state, { angle: 90 });

    // 90°×2 = 180°: (0,0)→(100,0)、(100,0)→(0,0)
    expect(pos(state, 0).left).toBeCloseTo(100);
    expect(pos(state, 0).top).toBeCloseTo(0);
    expect(pos(state, 1).left).toBeCloseTo(0);
    expect(pos(state, 1).top).toBeCloseTo(0);
    expect(objs[0].angle).toBe(180);
    expect(state.linearizeHistory()).toHaveLength(2);
  });

  test('混在 props (angle + fill) は 1 個の compound に収まる', async () => {
    const { state, objs } = await setupTwoTexts();
    applyPropsToSelection(state, { angle: 90, fill: '#ff0000' });

    expect(objs[0].fill).toBe('#ff0000');
    expect(objs[1].fill).toBe('#ff0000');
    expect(objs[0].angle).toBe(90);

    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'compound' });
  });

  test('angle: 0 の複数選択は幾何を触らず push もしない', async () => {
    const { state } = await setupTwoTexts();
    const tokenBefore = state.getHistoryToken();
    applyPropsToSelection(state, { angle: 0 });

    expect(pos(state, 0).left).toBe(0);
    expect(pos(state, 1).left).toBe(100);
    expect(state.getHistoryToken()).toBe(tokenBefore);
    expect(state.linearizeHistory()).toHaveLength(0);
  });

  test('回帰: 単一選択の angle は絶対セットのまま (+= ではない)', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      {
        type: 'text',
        text: 'A',
        left: 10,
        top: 20,
        angle: 30,
        data: { objectId: 'id1', type: 'text' },
      },
    ]);
    const obj = (canvas.getObjects() as any)[0];
    canvas.setActiveObject(obj);

    applyPropsToSelection(state, { angle: 45 });
    applyPropsToSelection(state, { angle: 45 });

    expect(obj.angle).toBe(45); // 絶対セット + idempotent
    expect(obj.left).toBe(10); // 位置は不変
    expect(obj.top).toBe(20);
    expect(state.linearizeHistory()).toHaveLength(1); // 2 回目は no-op skip
  });
});

describe('回帰: 複数選択に当てて取り消しても位置がずれない (snapshot は世界座標)', () => {
  // 複数選択中の object は left/top が選択範囲の中心からの相対値になる (fabric の仕様)。
  // 旧 State.applyPropsToSelection はその値で記録していたため、色を変えて取り消すだけで
  // 別の位置に戻っていた。
  async function setupTwo(): Promise<State> {
    const { state } = setupWithText();
    await loadFixture(state, [
      {
        type: 'text',
        text: 'A',
        left: 0,
        top: 0,
        width: 20,
        height: 20,
        data: { objectId: 'a', type: 'text' },
      },
      {
        type: 'text',
        text: 'B',
        left: 100,
        top: 50,
        width: 20,
        height: 20,
        data: { objectId: 'b', type: 'text' },
      },
    ]);
    state.selectObjectsById(['a', 'b'] as never);
    return state;
  }
  const positions = (state: State) =>
    (state.toSnapshot().canvas as { objects: Array<{ left: number; top: number }> }).objects.map(
      (o) => [o.left, o.top],
    );

  test.each([
    ['色', { fill: '#ff0000' }],
    ['一括回転', { angle: 90 }],
  ])('%s', async (_name, props) => {
    const state = await setupTwo();
    const before = positions(state);

    applyPropsToSelection(state, props);
    state.selectObjectsById([]);
    state.undo();

    expect(positions(state)).toEqual(before);
  });
});
