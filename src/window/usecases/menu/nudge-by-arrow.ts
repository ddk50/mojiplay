// 矢印キーで現在のツールに微小移動 (nudge) を頼む use case。
//
// 旧 KeyboardController.onKeyDownBubble に inline で書かれていた arrow → direction →
// step → tool 呼び出しを分解:
//   - arrowKeyToDirection / arrowStepMagnitude: pure function。test 容易。
//   - nudgeByArrow: direction × magnitude を world delta にして tool.nudge へ。
//     何を動かすか (選択中アンカー等) はツールが決める。モード分岐はここにも controller にも無い。
//     act したかを bool で返す (controller 側で preventDefault するか判定するため)。
//
// 修飾子チェック (no ctrl/meta/alt)、入力欄 focus チェックは controller 側 (event filter) に残す。

import type { State } from '../../core/state-interface';
import type { Tool } from '../tools/tool-interface';

export type ArrowDirection = 'left' | 'right' | 'up' | 'down';

/** KeyboardEvent.key を arrow direction に変換。非 arrow キーなら null。 */
export function arrowKeyToDirection(key: string): ArrowDirection | null {
  switch (key) {
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    default:
      return null;
  }
}

/** Photoshop 流のステップ幅 (Shift で 10 倍。アンカー移動は 1px / 10px の 2 段階)。 */
export function arrowStepMagnitude(shift: boolean): number {
  return shift ? 10 : 1;
}

function directionToDelta(d: ArrowDirection): { dx: number; dy: number } {
  switch (d) {
    case 'left':
      return { dx: -1, dy: 0 };
    case 'right':
      return { dx: 1, dy: 0 };
    case 'up':
      return { dx: 0, dy: -1 };
    case 'down':
      return { dx: 0, dy: 1 };
  }
}

/**
 * 現在のツールに direction × magnitude の world delta で nudge を頼む。
 * @returns true ならツールが act した (controller 側で preventDefault 推奨)、false なら no-op。
 */
export function nudgeByArrow(
  state: State,
  tool: Tool,
  direction: ArrowDirection,
  magnitude: number,
): boolean {
  const { dx, dy } = directionToDelta(direction);
  return tool.nudge(dx * magnitude, dy * magnitude, state);
}
