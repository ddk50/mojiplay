// 各 Tool が presenter / controller に答える契約の test。
//   - getAnchorOverlay(): AnchorOverlayPresenter に渡す ViewModel
//   - nudge(): KeyboardController の矢印キー
// presenter / controller はモードを見ずにツールに聞くだけなので、「どのツールで何が起きるか」は
// ここで固定する。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import type { PathCommand } from '../src/window/core/path/types';
import { State } from '../src/window/presenter/state';
import { SelectObjectGroupTool } from '../src/window/usecases/tools/select-object-group-tool';
import { SelectCharTool } from '../src/window/usecases/tools/select-char-tool';
import { LassoTool } from '../src/window/usecases/tools/lasso-tool';
import { TextTool } from '../src/window/usecases/tools/text-tool';
import { PenAddTool } from '../src/window/usecases/tools/pen-add-tool';
import { PenRemoveTool } from '../src/window/usecases/tools/pen-remove-tool';
import { HandTool } from '../src/window/usecases/tools/hand-tool';
import { AnchorSelection } from '../src/window/usecases/tools/anchor-selection';
import { toFabricPath } from '../src/window/presenter/path-adapter';
import { pointer, NullFontProvider } from './fakes';

const TRIANGLE: PathCommand[] = [
  { type: 'M', to: { x: 0, y: 0 } },
  { type: 'L', to: { x: 100, y: 0 } },
  { type: 'L', to: { x: 50, y: 100 } },
  { type: 'Z' },
];

async function setupWithPath(): Promise<State> {
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: {
      objects: [
        {
          type: 'path',
          path: toFabricPath(TRIANGLE),
          data: { objectId: 'p1', type: 'path', outlined: true },
          left: 0,
          top: 0,
          scaleX: 1,
          scaleY: 1,
          angle: 0,
          pathOffset: { x: 0, y: 0 },
          width: 100,
          height: 100,
        },
      ],
    },
  });
  state.setActiveSelection(state.getAllObjects());
  return state;
}

describe('getAnchorOverlay', () => {
  test('アンカーを扱わないツール (黒矢印 / 文字 / 手のひら) は null = 重ね描きしない', () => {
    expect(new SelectObjectGroupTool().getAnchorOverlay()).toBeNull();
    expect(new TextTool(() => ({}) as never).getAnchorOverlay()).toBeNull();
    expect(new HandTool().getAnchorOverlay()).toBeNull();
  });

  test('アンカー選択を持たないツールは矢印キー (nudge) で何もしない (false)', async () => {
    const state = await setupWithPath();
    for (const tool of [
      new SelectObjectGroupTool(),
      new TextTool(() => ({}) as never),
      new HandTool(),
      new PenAddTool(),
      new PenRemoveTool(),
    ]) {
      expect(tool.nudge(1, 0, state)).toBe(false);
    }
    expect(state.linearizeHistory()).toHaveLength(0);
  });

  test('ペン + / − はアンカーを見せるが、選択も輪郭も無い', () => {
    for (const tool of [new PenAddTool(), new PenRemoveTool()]) {
      const view = tool.getAnchorOverlay();
      expect(view.selectedAnchors.size).toBe(0);
      expect(view.selectionOutline).toBeNull();
    }
  });

  test('白矢印: 共有の選択を出し、範囲選択中は矩形の 4 隅を閉じた輪郭として返す', async () => {
    const state = await setupWithPath();
    const sel = new AnchorSelection();
    sel.add(2);
    const tool = new SelectCharTool(undefined, sel);
    expect(tool.getAnchorOverlay()).toEqual({
      selectedAnchors: new Set([2]),
      selectionOutline: null,
    });

    tool.onPointerDown(pointer(-20, -20), state);
    tool.onPointerMove(pointer(120, 20), state);
    // 矩形は閉じた輪郭 (塗り + 閉じる線あり)
    expect(tool.getAnchorOverlay().selectionOutline).toEqual({
      points: [
        { x: -20, y: -20 },
        { x: 120, y: -20 },
        { x: 120, y: 20 },
        { x: -20, y: 20 },
      ],
      closed: true,
    });
    expect(tool.getAnchorOverlay().selectedAnchors).toEqual(new Set([0, 1]));
  });

  test('投げ縄: 共有の選択を出し、ドラッグ中は軌跡を開いた輪郭として返す', async () => {
    const state = await setupWithPath();
    const sel = new AnchorSelection();
    const tool = new LassoTool(sel);
    tool.onPointerDown(pointer(-10, -10), state);
    tool.onPointerMove(pointer(20, -10), state);
    tool.onPointerMove(pointer(20, 20), state);

    const view = tool.getAnchorOverlay();
    // 投げ縄は開いた輪郭 = なぞった軌跡だけ (始点と今の位置を結ぶ線は描かない)
    expect(view.selectionOutline).toEqual({
      points: [
        { x: -10, y: -10 },
        { x: 20, y: -10 },
        { x: 20, y: 20 },
      ],
      closed: false,
    });
    expect(view.selectedAnchors).toEqual(new Set([0]));

    tool.onPointerUp(pointer(20, 20), state);
    expect(tool.getAnchorOverlay().selectionOutline).toBeNull();
  });
});
