// SidebarController の public 契約。
//
// Sidebar = 右パネル (フォント / 変形 / スナップ / アクション / エクスポート)。
// 画面下中央のツール選択は ToolbarController の担当。
//
// Impl は ./sidebar.ts の SidebarControllerImpl。

import type { State } from '../core/state-interface';
import type { FontCatalog } from '../core/font-catalog';
import type { GridSnap } from '../usecases/tools/grid-snap';
import type { MenuActions } from '../menu-action-registry';
import type { SidebarElements } from '../presenter/sidebar-elements-interface';

export interface SidebarControllerDeps {
  state: State;
  /** スナップ設定の流し込み先 (白矢印 / 黒矢印が共有)。 */
  gridSnap: GridSnap;
  menuActions: MenuActions;
  /** mount 時に querySidebarElements で 1 回だけ引いた DOM 要素束。 */
  els: SidebarElements;
  /** font-style select の再構築に使う (family change 時)。 */
  catalog: FontCatalog;
}

export interface SidebarController {
  onFontFamilyChange(): void;
  /** family をコードから選ぶ (フォントビューワーの選択)。select に反映して
   *  onFontFamilyChange と同じ経路 (style 一覧の作り直し + 選択中 object への適用) を通す。
   *  style を渡すと、その family の書体のうち一番近いものをスタイル select に選ぶ。 */
  selectFontFamily(family: string, style?: { weight: number; italic: boolean }): void;
  onFontStyleChange(): void;
  onFontSizeChange(): void;
  onFontColorChange(): void;
  onApplyRotation(): void;
  onSelectAllClick(): void;
  onClearClick(): void;
  onExportClick(): void;
  onOutlineClick(): void;
  onSnapConfigChange(): void;
  attach(): void;
  detach(): void;
}
