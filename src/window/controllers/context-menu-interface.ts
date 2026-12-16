// ContextMenuController の interface。実装は ./context-menu.ts。

import type { State } from '../core/state-interface';
import type { MenuActions, MenuAvailability } from '../menu-action-registry';
import type { ContextMenuView } from '../presenter/context-menu';

export interface ContextMenuControllerDeps {
  state: State;
  menuActions: MenuActions;
  availability: MenuAvailability;
  view: ContextMenuView;
  /** 右クリックを受ける要素 (= fabric の upperCanvas)。 */
  target: HTMLElement;
  /** client 座標の MouseEvent → world 座標 (fabric に触らずに済むよう注入)。 */
  toWorld: (e: MouseEvent) => { x: number; y: number };
}

export interface ContextMenuController {
  onContextMenu(e: MouseEvent): void;
  attach(): void;
  detach(): void;
}
