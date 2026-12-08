// nudge-by-arrow use case (矢印キー → 現在のツールの nudge) の test。
//
//   - arrowKeyToDirection / arrowStepMagnitude は pure なので単体 test
//   - nudgeByArrow は fake Tool (nudge の呼び出しを記録する箱) で delta と戻り値を観測
//   - 「どのツールが矢印キーで何を動かすか」は各ツールの nudge の test で見る

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import {
  arrowKeyToDirection,
  arrowStepMagnitude,
  nudgeByArrow,
  type ArrowDirection,
} from '../src/window/usecases/menu/nudge-by-arrow';
import { State } from '../src/window/presenter/state';
import type { Tool } from '../src/window/usecases/tools/tool-interface';
import { NullFontProvider } from './fakes';

describe('arrowKeyToDirection (pure)', () => {
  test.each<[string, ArrowDirection | null]>([
    ['ArrowLeft', 'left'],
    ['ArrowRight', 'right'],
    ['ArrowUp', 'up'],
    ['ArrowDown', 'down'],
    ['Enter', null],
    ['a', null],
    ['', null],
  ])('%s → %s', (key, expected) => {
    expect(arrowKeyToDirection(key)).toBe(expected);
  });
});

describe('arrowStepMagnitude (pure)', () => {
  test('shift なしで 1 (Photoshop 標準ステップ)', () => {
    expect(arrowStepMagnitude(false)).toBe(1);
  });
  test('shift ありで 10 (Photoshop 大ステップ)', () => {
    expect(arrowStepMagnitude(true)).toBe(10);
  });
});

describe('nudgeByArrow (orchestration)', () => {
  function setup(acts: boolean): {
    state: State;
    tool: Tool;
    calls: Array<{ dx: number; dy: number }>;
  } {
    const canvas = new FakeFabricCanvas();
    const state = new State(canvas as never, new NullFontProvider());
    const calls: Array<{ dx: number; dy: number }> = [];
    const tool = {
      nudge: (dx: number, dy: number) => {
        calls.push({ dx, dy });
        return acts;
      },
    } as unknown as Tool;
    return { state, tool, calls };
  }

  test.each<[ArrowDirection, number, { dx: number; dy: number }]>([
    ['left', 1, { dx: -1, dy: 0 }],
    ['right', 1, { dx: 1, dy: 0 }],
    ['up', 1, { dx: 0, dy: -1 }],
    ['down', 1, { dx: 0, dy: 1 }],
    ['right', 10, { dx: 10, dy: 0 }],
  ])('%s × %d → tool.nudge(%o)', (dir, magnitude, expected) => {
    const { state, tool, calls } = setup(true);
    expect(nudgeByArrow(state, tool, dir, magnitude)).toBe(true);
    expect(calls).toEqual([expected]);
  });

  test('ツールが動かさなければ false (controller は preventDefault しない)', () => {
    const { state, tool } = setup(false);
    expect(nudgeByArrow(state, tool, 'left', 1)).toBe(false);
  });
});
