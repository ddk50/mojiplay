// KeyboardController の public 契約。
//
// Impl は ./keyboard-controller.ts の KeyboardControllerImpl。test double は本
// interface を object literal で満たせばよい。

import type { State, Mode } from '../core/state-interface';
import type { Tool } from '../usecases/tools/tool-interface';
import type { MenuActions } from '../menu-action-registry';

export interface KeyboardControllerDeps {
  state: State;
  /** 矢印キーを現在のツールの nudge に渡すため。 */
  tools: Record<Mode, Tool>;
  menuActions: MenuActions;
}

export interface KeyboardController {
  onKeyDownCapture(e: KeyboardEvent): void;
  onKeyDownBubble(e: KeyboardEvent): void;
  attach(): void;
  detach(): void;
}
