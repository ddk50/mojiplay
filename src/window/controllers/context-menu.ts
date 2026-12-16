// ContextMenuController: キャンバスの右クリック → メニュー表示 → 選んだ項目を MenuAction に
// dispatch する Input Adapter。
//
// 右クリックした所に未選択の object があれば先にそれを選ぶ (Illustrator 同様、
// 黒矢印なら最外のオブジェクトグループ単位に展開される)。項目の有効 / 無効は MenuAvailability で開く瞬間に判定。
// IText 編集中は Chromium 標準の右クリック (コピー / 貼り付け等) を妨げない。

import { isMenuActionId } from '../menu-action-registry';
import type { ContextMenuController, ContextMenuControllerDeps } from './context-menu-interface';

export class ContextMenuControllerImpl implements ContextMenuController {
  constructor(private readonly deps: ContextMenuControllerDeps) {}

  readonly onContextMenu = (e: MouseEvent): void => {
    const { state, menuActions, availability, view, toWorld } = this.deps;
    if (state.isEditingText()) return;
    e.preventDefault();

    const w = toWorld(e);
    state.selectObjectAtIfUnselected(w.x, w.y);

    view.open(e.clientX, e.clientY, (id) => {
      if (!isMenuActionId(id, menuActions)) return false;
      return availability[id]?.() ?? true;
    });
  };

  private readonly onPick = (id: string): void => {
    const { menuActions } = this.deps;
    if (!isMenuActionId(id, menuActions)) return;
    void menuActions[id]();
  };

  attach(): void {
    this.deps.view.setOnPick(this.onPick);
    this.deps.view.attach();
    this.deps.target.addEventListener('contextmenu', this.onContextMenu);
  }

  detach(): void {
    this.deps.target.removeEventListener('contextmenu', this.onContextMenu);
    this.deps.view.detach();
  }
}
