// LassoTool (投げ縄でアンカー選択) の test。real State + fabric stub。
// fabric stub の path は transform 無し (identity) なので、別の文字は座標をずらした三角形で表す。
// 白矢印とのアンカー選択共有 / ペン +/− に入ったときのクリアもここで見る。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import type { PathCommand } from '../src/window/core/path/types';
import { State } from '../src/window/presenter/state';
import { LassoTool } from '../src/window/usecases/tools/lasso-tool';
import { SelectCharTool } from '../src/window/usecases/tools/select-char-tool';
import { PenAddTool } from '../src/window/usecases/tools/pen-add-tool';
import { PenRemoveTool } from '../src/window/usecases/tools/pen-remove-tool';
import { AnchorSelection } from '../src/window/usecases/tools/anchor-selection';
import { toFabricPath } from '../src/window/presenter/path-adapter';
import { pointer, NullFontProvider } from './fakes';

// anchor 0 (0,0) / 1 (100,0) / 2 (50,100)
const TRIANGLE: PathCommand[] = [
  { type: 'M', to: { x: 0, y: 0 } },
  { type: 'L', to: { x: 100, y: 0 } },
  { type: 'L', to: { x: 50, y: 100 } },
  { type: 'Z' },
];

function pathFixture(id: string, commands: PathCommand[]): Record<string, unknown> {
  return {
    type: 'path',
    path: toFabricPath(commands),
    data: { objectId: id, type: 'path', outlined: true },
    left: 0,
    top: 0,
    scaleX: 1,
    scaleY: 1,
    angle: 0,
    pathOffset: { x: 0, y: 0 },
    width: 100,
    height: 100,
  };
}

/** 文字 (path) を並べる。activeId を渡したらその path を選択状態にする。 */
async function setupPaths(
  paths: ReadonlyArray<[string, PathCommand[]]>,
  activeId: string | null,
): Promise<{ state: State; canvas: FakeFabricCanvas }> {
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects: paths.map(([id, cmds]) => pathFixture(id, cmds)) },
  });
  if (activeId) state.selectObjectsById([activeId as never]);
  return { state, canvas };
}

async function setupWithPath(): Promise<{ state: State; canvas: FakeFabricCanvas }> {
  return setupPaths([['p1', TRIANGLE]], 'p1');
}

/** TRIANGLE を x 方向に dx ずらした三角形 (別の文字の代わり)。 */
function shiftedTriangle(dx: number): PathCommand[] {
  return [
    { type: 'M', to: { x: dx, y: 0 } },
    { type: 'L', to: { x: dx + 100, y: 0 } },
    { type: 'L', to: { x: dx + 50, y: 100 } },
    { type: 'Z' },
  ];
}

/** 点列をなぞる (down → move... → up)。 */
function drawLasso(
  tool: LassoTool,
  state: State,
  pts: ReadonlyArray<[number, number]>,
  shiftKey = false,
): void {
  const [first, ...rest] = pts;
  tool.onPointerDown({ ...pointer(first[0], first[1]), shiftKey }, state);
  for (const [x, y] of rest) tool.onPointerMove({ ...pointer(x, y), shiftKey }, state);
  const last = pts[pts.length - 1];
  tool.onPointerUp({ ...pointer(last[0], last[1]), shiftKey }, state);
}

// anchor 0 と 2 だけを囲む (anchor 1 を避ける) 形
const AROUND_0_AND_2: Array<[number, number]> = [
  [-10, -10],
  [30, -10],
  [30, 60],
  [70, 60],
  [70, 110],
  [-10, 110],
];

describe('LassoTool', () => {
  test('囲んだアンカーだけ選択される (矩形では取れない形も可)', async () => {
    const { state } = await setupWithPath();
    const sel = new AnchorSelection();
    const tool = new LassoTool(sel);

    drawLasso(tool, state, AROUND_0_AND_2);

    expect(sel.values()).toEqual(new Set([0, 2]));
    expect(tool.isDragging()).toBe(false);
    expect(tool.getAnchorOverlay().selectionOutline).toBeNull();
    expect(state.getActivePath()).not.toBeNull();
  });

  test('ドラッグ中から選択が反映され、軌跡が取れる', async () => {
    const { state } = await setupWithPath();
    const sel = new AnchorSelection();
    const tool = new LassoTool(sel);

    expect(tool.onPointerDown(pointer(-10, -10), state)).toBe('consumed');
    tool.onPointerMove(pointer(20, -10), state);
    tool.onPointerMove(pointer(20, 20), state);
    expect(sel.values()).toEqual(new Set([0]));
    expect(tool.getAnchorOverlay().selectionOutline?.points).toHaveLength(3);
  });

  test('Shift なしは既存の選択を置き換え、Shift ありは追加', async () => {
    const { state } = await setupWithPath();
    const sel = new AnchorSelection();
    sel.add(1);
    const tool = new LassoTool(sel);

    drawLasso(tool, state, AROUND_0_AND_2);
    expect(sel.values()).toEqual(new Set([0, 2]));

    sel.replace([1]);
    drawLasso(tool, state, AROUND_0_AND_2, true);
    expect(sel.values()).toEqual(new Set([0, 1, 2]));
  });

  test('ドラッグせずクリックするとアンカー選択を解除 (path の選択は残す)。Shift クリックは保持', async () => {
    const { state } = await setupWithPath();
    const sel = new AnchorSelection();
    const tool = new LassoTool(sel);

    sel.replace([0, 1]);
    drawLasso(tool, state, [[200, 200]], true);
    expect(sel.values()).toEqual(new Set([0, 1]));

    drawLasso(tool, state, [[200, 200]]);
    expect(sel.size).toBe(0);
    expect(state.getActivePath()).not.toBeNull();
  });

  test('選択だけなのでパスは変わらず、履歴にも積まない', async () => {
    const { state } = await setupWithPath();
    const before = state.getActivePath()!.snapshot().path.commands;
    const token = state.getHistoryToken();

    drawLasso(new LassoTool(), state, AROUND_0_AND_2);

    expect(state.getActivePath()!.snapshot().path.commands).toEqual(before);
    expect(state.getHistoryToken()).toBe(token);
  });

  test('deactivate で進行中の投げ縄を破棄する', async () => {
    const { state } = await setupWithPath();
    const tool = new LassoTool();
    tool.onPointerDown(pointer(-10, -10), state);
    tool.onPointerMove(pointer(50, 50), state);
    tool.onDeactivate(state);
    expect(tool.isDragging()).toBe(false);
    expect(tool.getAnchorOverlay().selectionOutline).toBeNull();
  });
});

describe('LassoTool: 事前に文字を選んでいなくても囲める (1 文字分)', () => {
  const activeId = (state: State): string | null => state.getActivePath()?.getId() ?? null;

  test('何も選んでいなくても、囲んだアンカーの文字が選択状態になりアンカーが選ばれる', async () => {
    const { state } = await setupPaths([['p1', TRIANGLE]], null);
    expect(state.getActivePath()).toBeNull();
    const sel = new AnchorSelection();

    drawLasso(new LassoTool(sel), state, AROUND_0_AND_2);

    expect(activeId(state)).toBe('p1');
    expect(sel.values()).toEqual(new Set([0, 2]));
  });

  test('別の文字を選んでいても、そのアンカーを囲まず別の文字だけ囲んだらそちらに移る', async () => {
    const { state } = await setupPaths(
      [
        ['p1', TRIANGLE],
        ['p2', shiftedTriangle(200)],
      ],
      'p1',
    );
    const sel = new AnchorSelection();

    // p2 の anchor 0 (200,0) と 1 (300,0) だけを囲む
    drawLasso(new LassoTool(sel), state, [
      [190, -10],
      [310, -10],
      [310, 20],
      [190, 20],
    ]);

    expect(activeId(state)).toBe('p2');
    expect(sel.values()).toEqual(new Set([0, 1]));
  });

  test('描き始めに選んでいた文字のアンカーを 1 つでも囲んでいれば、他の文字の方が多くてもそのまま (途中で隣に移っても戻る)', async () => {
    const { state } = await setupPaths(
      [
        ['p1', TRIANGLE],
        ['p2', shiftedTriangle(120)],
      ],
      'p1',
    );
    const sel = new AnchorSelection();

    // p1 の anchor 1 (100,0) と、p2 の anchor 0 (120,0) / 1 (220,0) を囲む
    drawLasso(new LassoTool(sel), state, [
      [90, -10],
      [230, -10],
      [230, 20],
      [90, 20],
    ]);

    expect(activeId(state)).toBe('p1');
    expect(sel.values()).toEqual(new Set([1]));
  });

  test('何も選んでいない状態で 2 文字にまたがったら、囲んだアンカーが多い文字だけ選ぶ', async () => {
    const { state } = await setupPaths(
      [
        ['p1', TRIANGLE],
        ['p2', shiftedTriangle(120)],
      ],
      null,
    );
    const sel = new AnchorSelection();

    // p1 は anchor 1 (100,0) の 1 個、p2 は anchor 0 (120,0) / 1 (220,0) の 2 個
    drawLasso(new LassoTool(sel), state, [
      [90, -10],
      [230, -10],
      [230, 20],
      [90, 20],
    ]);

    expect(activeId(state)).toBe('p2');
    expect(sel.values()).toEqual(new Set([0, 1]));
  });

  test('囲んだ数が同じなら手前 (重なり順で後) の文字', async () => {
    const { state } = await setupPaths(
      [
        ['p1', TRIANGLE],
        ['p2', shiftedTriangle(120)],
      ],
      null,
    );
    const sel = new AnchorSelection();

    // p1 の anchor 1 (100,0) と p2 の anchor 0 (120,0) を 1 個ずつ
    drawLasso(new LassoTool(sel), state, [
      [90, -10],
      [130, -10],
      [130, 10],
      [90, 10],
    ]);

    expect(activeId(state)).toBe('p2');
    expect(sel.values()).toEqual(new Set([0]));
  });

  test('Shift で囲んでも、別の文字に移ったら前の文字の選択は持ち越さない', async () => {
    const { state } = await setupPaths(
      [
        ['p1', TRIANGLE],
        ['p2', shiftedTriangle(200)],
      ],
      'p1',
    );
    const sel = new AnchorSelection();
    sel.replace([2]); // p1 の anchor 2

    drawLasso(
      new LassoTool(sel),
      state,
      [
        [190, -10],
        [210, -10],
        [210, 10],
        [190, 10],
      ],
      true,
    );

    expect(activeId(state)).toBe('p2');
    expect(sel.values()).toEqual(new Set([0]));
  });

  test('どの文字のアンカーも囲まなければ、選択状態は変えない', async () => {
    const { state } = await setupPaths([['p1', TRIANGLE]], null);
    const sel = new AnchorSelection();

    drawLasso(new LassoTool(sel), state, [
      [500, 500],
      [600, 500],
      [600, 600],
    ]);

    expect(state.getActivePath()).toBeNull();
    expect(sel.size).toBe(0);
  });
});

describe('アンカー選択の共有 (白矢印 / 投げ縄 / ペン)', () => {
  test('投げ縄で選んだアンカーは白矢印から見え、ドラッグでまとめて動く', async () => {
    const { state } = await setupWithPath();
    const sel = new AnchorSelection();
    const lasso = new LassoTool(sel);
    const whiteArrow = new SelectCharTool(undefined, sel);

    drawLasso(lasso, state, AROUND_0_AND_2);
    lasso.onDeactivate(state);
    whiteArrow.onActivate(state);
    expect(whiteArrow.getSelectedAnchorIndices()).toEqual(new Set([0, 2]));

    // 選択中の anchor 0 を掴んで (+10, +5) 動かす → anchor 2 も一緒に動く
    whiteArrow.onPointerDown(pointer(0, 0), state);
    whiteArrow.onPointerMove(pointer(10, 5), state);
    whiteArrow.onPointerUp(pointer(10, 5), state);

    const cmds = state.getActivePath()!.snapshot().path.commands;
    expect(cmds[0]).toEqual({ type: 'M', to: { x: 10, y: 5 } });
    expect(cmds[1]).toEqual({ type: 'L', to: { x: 100, y: 0 } });
    expect(cmds[2]).toEqual({ type: 'L', to: { x: 60, y: 105 } });
  });

  test('投げ縄のまま矢印キー (nudge) で選択中アンカーが動く', async () => {
    const { state } = await setupWithPath();
    const tool = new LassoTool();
    drawLasso(tool, state, AROUND_0_AND_2);

    expect(tool.nudge(0, 10, state)).toBe(true);

    const cmds = state.getActivePath()!.snapshot().path.commands;
    expect(cmds[0]).toEqual({ type: 'M', to: { x: 0, y: 10 } });
    expect(cmds[1]).toEqual({ type: 'L', to: { x: 100, y: 0 } });
    expect(cmds[2]).toEqual({ type: 'L', to: { x: 50, y: 110 } });
    expect(state.linearizeHistory()).toHaveLength(1);
  });

  test('ペン + / ペン − に入るとアンカー選択はクリアされる (index がずれるため)', () => {
    const canvas = new FakeFabricCanvas();
    const state = new State(canvas as never, new NullFontProvider());
    const sel = new AnchorSelection();

    sel.replace([0, 2]);
    new PenAddTool(sel).onActivate(state);
    expect(sel.size).toBe(0);

    sel.replace([0, 2]);
    new PenRemoveTool(sel).onActivate(state);
    expect(sel.size).toBe(0);
  });
});
